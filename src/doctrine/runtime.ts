import { coast } from '../sim/plots';
import { space } from '../sim/supplies';
import type { World } from '../sim/world';
import { civil } from '../sim/defs';
import { dist, type FactionId, type Order, type Ship, type SimEvent, type Vec } from '../sim/types';
import { Fleet, HarbourView, RealmView, RegionView, Unit, view, WorldView, type Host } from './api';
import { compile, DoctrineError, locate, resetBudget, type Hooks, type ParamDef } from './compile';

export const DIRECT = 100;

export interface Doctrine {
  id: string;
  name: string;
  source: string;
  builtin: boolean;
  hooks: Hooks | null;
  error: DoctrineError | null;
}
export interface Mark { k: 'circle' | 'line' | 'text'; x: number; z: number; r?: number; x2?: number; z2?: number; text?: string; color: string }
export interface Assignment {
  id: number;
  doctrine: Doctrine;
  faction: FactionId;
  priority: number;
  scope: 'fleet' | 'ships';
  ships: Set<number>;
  params: Record<string, unknown>;
  enabled: boolean;
  system: boolean;
  mem: Record<string, unknown>;
  started: boolean;
  strikes: number;
  error: DoctrineError | null;
  marks: Mark[];
}
export interface LogLine { t: number; from: string; text: string; error?: boolean; line?: number }

const files = import.meta.glob('./library/*.js', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Verbs live on the shared ship prototype, so ownership is tracked once for every runtime. */
const verbs = new Map<string, string>();

export class Runtime {
  library = new Map<string, Doctrine>();
  assignments: Assignment[] = [];
  logs: LogLine[] = [];
  /** Rolling cost of one brain pass, in milliseconds. */
  cost = 0;
  /** Optional command forwarder for multiplayer Guests so realm actions reach the Host. */
  onRemoteCommand: ((cmd: import('../net/protocol').NetCommand) => void) | null = null;
  private world!: World;
  private hosts!: Record<number, { host: Host; world: WorldView; realm: RealmView }>;
  private pending: SimEvent[] = [];
  private nextId = 1;
  private random = () => (this.world ? this.world.rng.next() : 0.5);

  constructor() {
    for (const [path, source] of Object.entries(files)) this.define(path.split('/').pop()!.replace('.js', ''), source, true);
  }

  attach(world: World) {
    this.world = world;
    this.assignments = []; this.logs = []; this.pending = []; this.nextId = 1;
    this.hosts = {};
    for (const f of [1, 2, 3, 4] as FactionId[]) {
      const host: Host = { world, faction: f, by: '', send: (cmd) => this.onRemoteCommand?.(cmd) };
      this.hosts[f] = { host, world: new WorldView(host), realm: new RealmView(host) };
    }
    const emit = world.emit.bind(world);
    world.emit = (e) => { emit(e); this.onEvent(e); };
    world.brain = () => this.think();
  }

  /** Queue combat events for doctrine hooks (also used by multiplayer Guests for host-streamed events). */
  onEvent(e: SimEvent) {
    if (e.k === 'hit' || e.k === 'sunk' || e.k === 'captured') this.pending.push(e);
  }

  /** Add or hot-swap a doctrine. A version that fails to compile leaves the running one in place. */
  define(id: string, source: string, builtin = false, name?: string): Doctrine {
    const d = this.library.get(id) ?? { id, name: name ?? id, source, builtin, hooks: null, error: null };
    d.source = source;
    try {
      const hooks = compile(source, this.random);
      d.hooks = hooks; d.error = null; d.name = hooks.name ?? name ?? d.name;
      for (const [k, fn] of Object.entries(hooks.verbs ?? {})) this.addVerb(k, fn, d.name);
      for (const a of this.assignments) if (a.doctrine === d) {
        a.error = null; a.strikes = 0; a.mem = {}; a.started = false; a.marks = [];
        a.params = this.defaults(d, a.params);
      }
    } catch (e) { d.error = locate(e); }
    this.library.set(id, d);
    return d;
  }
  remove(id: string) { this.library.delete(id); this.assignments = this.assignments.filter((a) => a.doctrine.id !== id); }

  private addVerb(k: string, fn: (...a: any[]) => unknown, owner: string) {
    if (k in Unit.prototype && !verbs.has(k)) throw new DoctrineError(`verbs.${k} would replace a built-in ship command. Pick another name.`);
    verbs.set(k, owner);
    Object.defineProperty(Unit.prototype, k, { configurable: true, writable: true, value: function (this: Unit, ...a: unknown[]) { return fn(this, ...a); } });
  }

  private defaults(d: Doctrine, given: Record<string, unknown> = {}) {
    const out: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(d.hooks?.params ?? {})) {
      if (k in given) out[k] = given[k];
      else if (p.type === 'region') out[k] = this.world?.regions[this.world.regions.length - 1]?.name ?? null;
      else out[k] = p.value ?? null;
    }
    return out;
  }

  assign(id: string, o: { faction?: FactionId; ships?: Iterable<number>; params?: Record<string, unknown>; priority?: number; system?: boolean } = {}): Assignment {
    const d = this.library.get(id);
    if (!d) throw new Error(`No doctrine called ${id}`);
    const a: Assignment = {
      id: this.nextId++, doctrine: d, faction: o.faction ?? this.world?.me ?? 1, priority: o.priority ?? d.hooks?.priority ?? 50,
      scope: o.ships ? 'ships' : 'fleet', ships: new Set(o.ships ?? []), params: this.defaults(d, o.params),
      enabled: true, system: !!o.system, mem: {}, started: false, strikes: 0, error: null, marks: [],
    };
    this.assignments.push(a);
    this.sort();
    return a;
  }
  unassign(a: Assignment) { this.assignments = this.assignments.filter((q) => q !== a); }
  sort() { this.assignments.sort((a, b) => b.priority - a.priority || b.id - a.id); }

  covers(a: Assignment, s: Ship) {
    const roles = a.doctrine.hooks?.roles;
    return s.faction === a.faction && (a.scope === 'fleet' || a.ships.has(s.id)) && (!roles || roles.includes(s.role));
  }
  stackFor(ids: Iterable<number>) {
    const me = this.world.me;
    const ships = [...ids].map((i) => this.world.get(i)).filter((s): s is Ship => !!s && s.faction === me);
    return this.assignments.filter((a) => a.faction === me && ships.some((s) => this.covers(a, s)));
  }

  log(from: string, text: string, error = false, line?: number) {
    const last = this.logs[this.logs.length - 1];
    if (last && last.text === text && last.from === from) { last.t = this.world.time; return; }
    this.logs.push({ t: this.world.time, from, text, error, line });
    if (this.logs.length > 200) this.logs.shift();
  }

  private context(a: Assignment) {
    const h = this.hosts[a.faction];
    const params: Record<string, unknown> = {};
    for (const [k, p] of Object.entries((a.doctrine.hooks?.params ?? {}) as Record<string, ParamDef>)) {
      const v = a.params[k];
      if (p.type === 'region') { const r = this.world.regions.find((q) => q.name === v); params[k] = r ? new RegionView(r) : null; }
      else if (p.type === 'harbour') { const q = this.world.harbours.find((e) => e.name === v); params[k] = q ? new HarbourView(h.host, q) : null; }
      else params[k] = v ?? p.value;
    }
    const mark = (m: Mark) => { if (a.marks.length < 60 && a.faction === 1) a.marks.push(m); };
    return {
      world: h.world, realm: h.realm, mem: a.mem, params,
      log: (...x: unknown[]) => { if (a.faction === 1) this.log(a.doctrine.name, x.map((v) => (typeof v === 'string' ? v : v instanceof Unit ? v.name : JSON.stringify(v))).join(' ')); },
      draw: {
        circle: (p: Vec, r: number, color = '#ffd27a') => mark({ k: 'circle', x: p.x, z: p.z, r, color }),
        line: (p: Vec, q: Vec, color = '#ffd27a') => mark({ k: 'line', x: p.x, z: p.z, x2: q.x, z2: q.z, color }),
        text: (p: Vec, text: string, color = '#ffd27a') => mark({ k: 'text', x: p.x, z: p.z, text: String(text), color }),
      },
    };
  }

  private run(a: Assignment, f: () => void) {
    if (a.strikes >= 3) return;
    resetBudget();
    this.hosts[a.faction].host.by = a.doctrine.name;
    try { f(); }
    catch (e) {
      a.strikes++; a.error = locate(e);
      if (a.faction === this.world.me) this.log(a.doctrine.name, a.error.message + (a.strikes >= 3 ? ' Suspended until edited.' : ''), true, a.error.line);
      else console.warn(a.doctrine.name, a.error.message, a.error.line);
    }
  }

  private think() {
    const t0 = performance.now();
    const w = this.world;
    for (const s of w.ships) { s.helm = s.guns = s.sprint = s.ammoClaim = null; s.speedCap = Infinity; if (s.say && s.say.until < w.time) s.say = null; }
    const events = this.pending; this.pending = [];
    let direct = false;
    for (const a of this.assignments) {
      if (!direct && a.priority < DIRECT) { direct = true; this.directOrders(); }
      const k = a.doctrine.hooks;
      if (!a.enabled || !k || a.strikes >= 3) { a.marks = []; continue; }
      const h = this.hosts[a.faction];
      const members = w.ships.filter((s) => s.alive && this.covers(a, s)).map((s) => view(h.host, s));
      if (!members.length && !k.admiral) continue;
      a.marks = [];
      const ctx = this.context(a), group = Fleet.of2(members);
      if (!a.started) { a.started = true; if (k.start) this.run(a, () => k.start!(group, ctx)); }
      for (const e of events) {
        if (e.k === 'hit' && k.onHit) { const u = members.find((m) => m.id === e.ship), by = w.get(e.by); if (u) this.run(a, () => k.onHit!(u, by ? view(h.host, by) : null, ctx)); }
        if (e.k === 'sunk') {
          const s = w.byId.get(e.ship);
          if (s && k.onLost && this.covers(a, s)) this.run(a, () => k.onLost!(view(h.host, s), ctx));
          const u = k.onKill && members.find((m) => m.id === e.by);
          if (s && u) this.run(a, () => k.onKill!(u, view(h.host, s), ctx));
        }
      }
      if (k.admiral) this.run(a, () => k.admiral!(h.realm, ctx));
      if (k.squad) this.run(a, () => k.squad!(group, ctx));
      if (k.tick) for (const u of members) this.run(a, () => k.tick!(u, ctx));
    }
    if (!direct) this.directOrders();
    for (const [id, rc] of w.remoteClaims) {
      if (rc.until < w.time) { w.remoteClaims.delete(id); continue; }
      const s = w.get(id);
      if (!s || !s.alive || s.faction !== rc.faction) { w.remoteClaims.delete(id); continue; }
      if (rc.helm) s.helm = rc.helm;
      if (rc.guns) s.guns = rc.guns;
      if (rc.sprint) s.sprint = rc.sprint;
      if (rc.ammo) s.ammoClaim = rc.ammo;
    }
    this.cost = this.cost * 0.9 + (performance.now() - t0) * 0.1;
  }

  /** Run local doctrines for one faction (used by multiplayer Guests) and return resulting ship claims. */
  thinkFor(faction: FactionId) {
    const t0 = performance.now();
    const w = this.world;
    const mine = w.ships.filter((s) => s.alive && s.faction === faction);
    for (const s of mine) { s.helm = s.guns = s.sprint = s.ammoClaim = null; s.speedCap = Infinity; }
    const events = this.pending; this.pending = [];
    let direct = false;
    for (const a of this.assignments) {
      if (a.faction !== faction) continue;
      if (!direct && a.priority < DIRECT) {
        direct = true;
        for (const s of mine) if (s.orders.length) this.follow(s, s.orders[0], 'Your orders');
      }
      const k = a.doctrine.hooks;
      if (!a.enabled || !k || a.strikes >= 3) { a.marks = []; continue; }
      const h = this.hosts[a.faction];
      const members = mine.filter((s) => this.covers(a, s)).map((s) => view(h.host, s));
      if (!members.length && !k.admiral) continue;
      a.marks = [];
      const ctx = this.context(a), group = Fleet.of2(members);
      if (!a.started) { a.started = true; if (k.start) this.run(a, () => k.start!(group, ctx)); }
      for (const e of events) {
        if (e.k === 'hit' && k.onHit) { const u = members.find((m) => m.id === e.ship), by = w.get(e.by); if (u) this.run(a, () => k.onHit!(u, by ? view(h.host, by) : null, ctx)); }
        if (e.k === 'sunk') {
          const s = w.byId.get(e.ship);
          if (s && k.onLost && this.covers(a, s)) this.run(a, () => k.onLost!(view(h.host, s), ctx));
          const u = k.onKill && members.find((m) => m.id === e.by);
          if (s && u) this.run(a, () => k.onKill!(u, view(h.host, s), ctx));
        }
      }
      if (k.admiral) this.run(a, () => k.admiral!(h.realm, ctx));
      if (k.squad) this.run(a, () => k.squad!(group, ctx));
      if (k.tick) for (const u of members) this.run(a, () => k.tick!(u, ctx));
    }
    if (!direct) for (const s of mine) if (s.orders.length) this.follow(s, s.orders[0], 'Your orders');
    this.cost = this.cost * 0.9 + (performance.now() - t0) * 0.1;
    const out: { id: number; helm?: NonNullable<Ship['helm']>['v'] | null; guns?: NonNullable<Ship['guns']>['v'] | null; sprint?: boolean | null; ammo?: NonNullable<Ship['ammoClaim']>['v'] | null }[] = [];
    for (const s of mine) {
      const helm = s.helm && s.helm.by !== 'Your orders' ? s.helm.v : undefined;
      const guns = s.guns && s.guns.by !== 'Your orders' ? s.guns.v : undefined;
      const sprint = s.sprint && s.sprint.by !== 'Your orders' ? s.sprint.v : undefined;
      const ammo = s.ammoClaim && s.ammoClaim.by !== 'Your orders' ? s.ammoClaim.v : undefined;
      if (helm !== undefined || guns !== undefined || sprint !== undefined || ammo !== undefined) {
        out.push({ id: s.id, helm, guns, sprint, ammo });
      }
    }
    return out;
  }

  private directOrders() {
    const by = 'Your orders';
    for (const s of this.world.ships) if (s.alive && s.orders.length) this.follow(s, s.orders[0], by);
  }
  private follow(s: Ship, o: Order, by: string) {
    const w = this.world;
    const done = () => { s.orders.shift(); if (s.orders[0]) this.follow(s, s.orders[0], by); };
    const helm = (v: NonNullable<Ship['helm']>['v']) => { s.helm ??= { v, by }; };
    const guns = (v: NonNullable<Ship['guns']>['v']) => { s.guns ??= { v, by }; };
    const foe = (range: number) => { let b: Ship | undefined, d = range; for (const q of w.ships) if (q.alive && w.hostile(q.faction, s.faction) && dist(q, s) < d && w.sees(s.faction, q)) { d = dist(q, s); b = q; } return b; };
    switch (o.k) {
      case 'move': {
        if (o.treasure !== undefined && !w.treasures.some(t => t.id === o.treasure)) return done();
        const near = dist(s, o);
        if (near < 9 && (o.face === undefined || Math.abs(Math.sin((o.face - s.h) / 2)) < 0.1 || s.orders.length > 1)) { s.post = { x: o.x, z: o.z }; return done(); }
        if (o.attack) { const t = foe(Math.max(70, (w.arms(s)[0]?.range ?? 0) * 1.1)); if (t) { helm({ k: 'engage', target: t.id }); return; } }
        if (o.cap && !s.helm) s.speedCap = o.cap;
        return helm({ k: 'move', x: o.x, z: o.z, arrive: 6, face: o.face });
      }
      case 'attack': case 'board': case 'ram': {
        const t = w.get(o.target);
        if (!t || t.faction === s.faction || civil(s.role) || (o.k === 'board' && !w.strength(s))) { s.post = { x: s.x, z: s.z }; return done(); }
        if (o.k === 'attack') { guns({ k: 'target', id: t.id }); return helm({ k: 'engage', target: t.id }); }
        return helm({ k: o.k, target: t.id });
      }
      case 'escort': {
        const t = w.get(o.target);
        if (!t || t.faction !== s.faction) return done();
        s.post = { x: t.x, z: t.z };
        if (w.passage && civil(t.role) && !t.grain) {
          const threat = w.ships.filter(q => q.alive && w.hostile(t.faction,q.faction) && w.sees(t.faction,q) && dist(q,t) < 140)
            .sort((a,b) => dist(a,t) - dist(b,t))[0];
          if (threat) {
            const k = Math.min(0.6, 32 / Math.max(1, dist(t,threat)));
            const screen = w.map.nearestOpen({ x:t.x + k * (threat.x - t.x), z:t.z + k * (threat.z - t.z) });
            return helm({ k:'move', ...screen, arrive:5 });
          }
        }
        return helm({ k: 'keep', target: t.id, dist: 24 });
      }
      case 'dock': {
        const h = w.harbours[o.harbour];
        if (!h || h.faction !== s.faction || (!o.unload && s.docked && s.berth?.b.harbour === h.id && s.orders.length > 1)) return done();
        return helm({ k: 'dock', harbour: h.id });
      }
      case 'repair': {
        const h = w.harbours[o.harbour];
        if (h.outpost) return done();
        if (h.faction !== s.faction || (s.docked && s.berth?.b.harbour === h.id && !s.refit && (!s.cargo || s.cargo.kind === 'trade') && s.hull >= s.maxHull * 0.995 && s.crew >= s.maxCrew * 0.98)) { s.post = { x: s.x, z: s.z }; return done(); }
        return helm({ k: 'dock', harbour: h.id });
      }
      case 'assault': case 'bombard': {
        const h = w.harbours[o.harbour];
        if (civil(s.role) || h.faction === s.faction || (o.k === 'bombard' && h.hp <= 0) || (h === w.passage?.fort && !w.passage.armed)) { s.post = { x: s.x, z: s.z }; return done(); }
        if (o.fort !== undefined && (!w.enemyFort(h, o.fort, s.faction)?.hp || !w.siegeGun(s))) return done();
        guns({ k: 'harbour', id: h.id, fort:o.fort });
        return helm({ k: 'assault', harbour: h.id, fort:o.fort });
      }
      case 'patrol': {
        const p = o.leg ? { x: o.bx, z: o.bz } : { x: o.ax, z: o.az };
        if (dist(s, p) < 14) o.leg = 1 - o.leg;
        return helm({ k: 'move', ...p, arrive: 6 });
      }
      case 'fish': {
        // Gather until full, unload at the nearest dock, go back.
        const bed = w.shoals.find((q) => q.id === o.shoal); if (!bed || s.grain || !civil(s.role)) return done();
        if (bed.fish <= 0 && !s.cargo) {
          if (s.faction === 1) w.emit({ k: 'message', text: `${s.name}: site depleted. Waiting for orders.` });
          return done();
        }
        if (s.cargo?.kind === 'trade' || (!s.cargo && space(w, s, bed.kind) < 0.5)) {
          if (s.faction === 1) w.emit({ k: 'message', text: `${s.name}: unload the hold first.` });
          return done();
        }
        const full = s.cargo && (bed.fish <= 0 || s.cargo.kind !== bed.kind || space(w, s, bed.kind) <= 1e-6 || !!s.mem.landed), home = w.port(s.faction, bed);
        if (full && !home) return helm({ k: 'hold' });
        return helm(full && home ? { k: 'dock', harbour: home.id } : { k: 'fish', shoal: o.shoal });
      }
      case 'scout': {
        const contact = o.home && foe(s.cls.vision);
        const point = o.area.length === 1;
        if (contact || o.tx === undefined || (point ? dist(s, o.area[0]) < 12 : w.visible(s.faction, o.tx, o.tz!)) || w.time > (o.until ?? 0)) {
          const p = contact || point ? null : w.unseen(s.faction, s, o);
          if (!p) {
            if (o.home) s.orders.splice(1, 0, { k: 'move', ...o.home });
            if (contact && s.faction === 1) w.emit({ k: 'alarm', text: `${s.name} spotted ${contact.name} and is returning`, x: contact.x, z: contact.z });
            else w.emit({ k: 'scouted', ship: s.id, faction: s.faction });
            s.post = { x: s.x, z: s.z };
            return done();
          }
          o.tx = p.x; o.tz = p.z; o.until = w.time + 45;
        }
        return helm({ k: 'move', x: o.tx, z: o.tz!, arrive: 8 });
      }
      case 'trade': {
        const to = w.harbours[o.harbour], home = w.port(s.faction, s); if (s.freight || to.outpost || !home || w.hostile(s.faction, to.faction)) return done();
        const here = s.berth?.stage === 2 ? s.berth.b.harbour : dist(s, to) < dist(s, home) ? to.id : home.id;
        return helm({ k: 'dock', harbour: !s.cargo ? here : s.cargo.kind !== 'trade' || s.tradeFrom === to.id ? home.id : to.id });
      }
      case 'settle': {
        const no = w.canSettle(s.faction, s, o, o.fort, o.convert);
        if (no) { if (s.faction === 1) w.emit({ k: 'message', text: no, tone: 'bad' }); return done(); }
        const c = coast(w.map, w.harbours, o, o.fort); if ('no' in c) return done();
        const beach = w.map.nearestOpen(c);
        if (dist(s, beach) < 9) { w.settle(s.faction, s, o, o.fort, o.convert); return; }
        return helm({ k: 'move', ...beach, arrive: 5 });
      }
      case 'hold': s.post = { x: s.x, z: s.z }; return helm({ k: 'hold' });
    }
  }
}
