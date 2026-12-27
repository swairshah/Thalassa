import { deepHull, district, shallow, standardFit, type Passage } from './passage';
import type { Cyclades } from './cyclades';
import { aboard, BATCH, dockedAt, magazine, space, supplies, transfer } from './supplies';
import { allowance, battery, forts, improved, models, price as weaponPrice, priority, sizes, townForts, weapon, type Machine } from './artillery';
import { berthsOf, fits, slipway, solidsOf, type Berth, type LaunchSite } from './berths';
import { coast, pickSpot, repeats, ROOM, survey, SHORE } from './plots';
import { GEAR, SETTLE, BUILDABLE, BUILDING_LIST, BUILDINGS, civil, CLASSES, CRAFTS, POWERS, SHIP_NAMES, SHIP_NEEDS } from './defs';
import { GameMap, HALF, type MapDef } from './map';
import { Rng } from './rng';
import {
  angTo, clamp, dist, lerp, wrap,
  type Ammo, type Building, type Gear, type Plot, type Craft, type FactionId, type Good, type Guns, type Power, type Price, type Harbour, type Helm, type Order, type Projectile, type Realm, type Region,
  type Role, type Ship, type ShieldTarget, type Shoal, type SimEvent, type Treasure, type Vec, type WeaponDef,
} from './types';

export const DT = 0.05;
export const VIS = 100;
const VCELL = 10;
/** How near the roads a ship must be to land marines. */
export const DOCK_RANGE = 24;
export const TOWER_DOWN = 0.15;
const cellOf = (v: number) => Math.floor((v + 500) / 10);
// Even with three levels of Long Oars, a sprint cannot outrun a fresh Scout.
const sprintBoost = (role: Role) => role === 'scout' ? 1.6 : Math.min(1.6,16.8 / CLASSES[role].speed);
/** Whether a point lies in a polygon. */
export const inside = (A: Vec[], p: Vec) => { let c = false; for (let i = 0, j = A.length - 1; i < A.length; j = i++) if (A[i].z > p.z !== A[j].z > p.z && p.x < ((A[j].x - A[i].x) * (p.z - A[i].z)) / (A[j].z - A[i].z) + A[i].x) c = !c; return c; };
/** Goods a crew carries ashore each second. */
export const UNLOAD = 7;
export const hold = (r: Role) => (r === 'boat' ? 24 : 60);
const SHOAL = { fish: 600, amber: 500 };

const HOLD: Helm = { k: 'hold' };
const FREE: Guns = { k: 'free' };

/** Amber per missing unit of provisions. */
const PROVISION_PRICE = 2;

export class World {
  passage?: Passage;
  cyclades?: Cyclades;
  rng: Rng;
  private resources: Rng;
  map: GameMap;
  time = 0;
  tick = 0;
  ships: Ship[] = [];
  byId = new Map<number, Ship>();
  projectiles: Projectile[] = [];
  treasures: Treasure[] = [];
  shoals: Shoal[] = [];
  regions: Region[] = [];
  wind = { dir: 0.7, strength: 0.6 };
  realms: Record<FactionId, Realm>;
  events: SimEvent[] = [];
  brain: (() => void) | null = null;
  onTick: (() => void) | null = null;
  /** Sandbox: the player sees the whole map. */
  revealed = false;
  over: { won: boolean; text: string } | null = null;
  private nextId = 1;
  private windGoal = { dir: 0.7, strength: 0.6 };
  private names: Record<number, number> = {};

  constructor(def: MapDef, seed = def.seed) {
    this.rng = new Rng(seed);
    this.resources = new Rng(seed ^ 0x27539);
    this.map = new GameMap(def);
    const realm = (faction: FactionId): Realm => ({
      faction, fish: 0, amber: 0, craft: { armour: 0, speed: 0, ram: 0, power: 0, range: 0, siegecraft: 0 },
      learned: {}, ready: { wrath:0, fury:0, mending:0, wind:0, fire:0, shield:0 }, until: { wrath:0, fury:0, mending:0, wind:0, fire:0, shield:0 },
      explored: new Uint8Array(VIS * VIS), visible: new Uint8Array(VIS * VIS),
      defeated: false, built: 0, lost: 0, sunk: 0, captured: 0, earned: 0,
    });
    this.realms = { 0: realm(0), 1: realm(1), 2: realm(2), 3: realm(3), 4: realm(4) };
    for (const s of def.shoals ?? []) this.addBed('fish', s);
    for (const s of def.amber ?? []) this.addBed('amber', s);
    for (const c of def.chests ?? []) this.dropTreasure(c, 250, Infinity);
    for (const h of this.harbours) for (const b of BUILDING_LIST) for (let i = 0; i < (repeats(b) ? h[b] : Math.min(1, h[b])); i++) { const p = pickSpot(this.map, this.harbours, h, b); if (p) h.plots.push(this.plot(b, p)); }
    for (const h of this.harbours) if (h.tower) {
      townForts(this,h);
      h.shot = magazine(h);
    }
    this.wind.dir = this.windGoal.dir = this.rng.range(-3, 3);
  }

  get harbours() { return this.map.harbours; }

  /** Store one connected graph: a convoy, its fleet entry and its berth must not become copies. */
  snapshot() {
    const { time, tick, nextId, names, ships, projectiles, treasures, shoals, regions, wind, windGoal,
      realms, seen, revealed, over, slips, wharves } = this;
    return {
      state: { time, tick, nextId, names, ships, projectiles, treasures, shoals, regions, wind, windGoal,
        realms, seen, revealed, over, slips, wharves },
      rng: this.rng.s, resources: this.resources.s, harbours: this.harbours, solids: this.map.solids,
      passage: this.passage?.snapshot(), cyclades: this.cyclades?.snapshot(),
    };
  }

  /** Apply to a newly set up mission, leaving its tick hooks and generated terrain intact. */
  restore(save: ReturnType<World['snapshot']>) {
    if (!!this.passage !== !!save.passage || !!this.cyclades !== !!save.cyclades ||
        save.harbours.length < this.harbours.length || save.state.seen.length !== VIS * VIS)
      throw new Error('Incompatible mission state');
    for (const h of save.harbours.slice(this.harbours.length)) this.map.settle(h.x, h.z, h.dir);
    this.map.harbours = save.harbours;
    this.map.setSolids(save.solids);
    Object.assign(this, save.state);
    this.byId = new Map(this.ships.map(s => [s.id, s]));
    this.rng.s = save.rng;
    this.resources.s = save.resources;
    this.events = [];
    if (this.passage) Object.assign(this.passage, save.passage);
    if (this.cyclades) Object.assign(this.cyclades, save.cyclades);
  }

  emit(e: SimEvent) { this.events.push(e); if (this.events.length > 2000) this.events.splice(0, 1000); }
  hostile(a: FactionId, b: FactionId) { return a !== b && a !== 0 && b !== 0; }
  get(id: number) { const s = this.byId.get(id); return s?.alive ? s : undefined; }

  spawn(role: Role, faction: FactionId, p: Vec, h = 0, name?: string): Ship {
    const fit = this.passage ? standardFit(role) : undefined;
    const cls = fit?.cls ?? CLASSES[role];
    const q = this.map.nearestOpen(p);
    const pool = SHIP_NAMES[faction];
    const n = (this.names[faction] = (this.names[faction] ?? this.rng.int(pool.length)) + 1);
    const lap = Math.floor((n - 1) / pool.length);
    const s: Ship = {
      id: this.nextId++, cls, marines: fit?.strength, role, faction, name: name ?? pool[n % pool.length] + (lap > 0 ? ' ' + ['II', 'III', 'IV', 'V', 'VI'][(lap - 1) % 5] : ''),
      x: q.x, z: q.z, h, speed: 0, px: q.x, pz: q.z, ph: h, throttle: 0,
      hull: cls.hull, maxHull: cls.hull, crew: cls.crew, maxCrew: cls.crew, stamina: 1, sprinting: false, burning: 0,
      reload: [...cls.weapons.map((w) => this.rng.range(0, w.reload)), 3], ammo: 'stone', grapple: 0, ramRun: 0, boardProgress: 0, ramCooldown: 0,
      orders: [], helm: null, guns: null, sprint: null, ammoClaim: null, speedCap: Infinity,
      path: [], pathGoal: null, pathAt: -99, stuck: 0, alive: true, sinkAt: 0, lastHitAt: -99, lastHitBy: 0, kills: 0,
      cargo: null, tradeFrom: -1, post: { x: q.x, z: q.z }, say: null, mem: {}, docked: false, gear: null, refit: null, berth: null, luck: 1, way: { x: p.x, z: p.z, t: 0, free: 0 },
    };
    this.ships.push(s); this.byId.set(s.id, s);
    return s;
  }

  addBed(kind: Shoal['kind'], at: Vec, amount = SHOAL[kind]) {
    const p = kind === 'fish' ? this.map.nearestOpen(at) : this.shore(at);
    const bed: Shoal = { id: this.nextId++, kind, ...p, origin:p, r: kind === 'fish' ? 20 : 11, fish: amount, capacity:amount };
    this.shoals.push(bed);
    return bed;
  }
  /** The nearest bit of beach, where amber washes up. */
  private shore(p: Vec): Vec {
    for (let r = 0; r < 220; r += 4) for (let i = 0, n = Math.max(1, (r * 1.6) | 0); i < n; i++) {
      const q = { x: p.x + Math.sin((i / n) * 6.283) * r, z: p.z + Math.cos((i / n) * 6.283) * r }, y = this.map.h(q.x, q.z);
      if (y > 0.5 && y < 1.8 && Math.abs(q.x) < 470 && Math.abs(q.z) < 470 && !this.harbours.some((h) => dist(h, q) < 60) && dist(this.map.nearestOpen(q), q) < 16) return q;
    }
    return this.map.nearestOpen(p);
  }
  private plot(what: Building, p: Omit<Plot, 'id' | 'what'>): Plot { return { id: this.nextId++, what, ...p, ...(SHORE.has(what) ? { dock: this.map.nearestOpen({ x: p.x + Math.sin(p.r) * 13, z: p.z + Math.cos(p.r) * 13 }) } : {}) }; }
  /** The closest place in a harbour to tie up: the main quay, or any moorage. */
  quay(h: Harbour, p: Vec): Vec { let b = h.dock, d = dist(b, p); for (const q of this.berths(h)) if (dist(q.from, p) < d) { d = dist(q.from, p); b = q.from; } return b; }
  private slips = new Map<number, Berth[]>();
  private wharves = '';
  berths(h: Harbour) { let b = this.slips.get(h.id); if (!b) this.slips.set(h.id, b = berthsOf(this.map, h).filter((q) => [-7, 0, 7].every((u) => !this.map.inside(q.x + Math.sin(q.r) * u * (q.small ? 0.4 : 1), q.z + Math.cos(q.r) * u * (q.small ? 0.4 : 1), 1.2)))); return b; }
  /** Where in an area a ship should look next. Ships sharing an area spread out. */
  unseen(f: FactionId, s: Ship, o: { area: Vec[]; since: number }): Vec | null {
    const A = o.area, X = A.map((p) => p.x), Z = A.map((p) => p.z), r = this.realms[f], others = this.ships.filter((q) => q.alive && q !== s && q.faction === f).flatMap((q) => (q.orders[0]?.k === 'scout' && q.orders[0].tx !== undefined ? [{ x: q.orders[0].tx, z: q.orders[0].tz! }] : [])); let best: Vec | null = null, bv = 1e9;
    for (let j = Math.max(1, cellOf(Math.min(...Z))); j <= Math.min(VIS - 2, cellOf(Math.max(...Z))); j++) for (let i = Math.max(1, cellOf(Math.min(...X))); i <= Math.min(VIS - 2, cellOf(Math.max(...X))); i++) {
      const k = j * VIS + i, p = { x: i * 10 - 495, z: j * 10 - 495 }; if (r.explored[k] && (f !== 1 || this.seen[k] >= o.since - 45)) continue;
      if (!inside(A, p) || this.map.isBlocked(p.x, p.z)) continue;
      const v = dist(s, p) + others.reduce((a, q) => a + Math.max(0, 90 - dist(q, p)), 0); if (v < bv && this.map.joined(s, p)) { bv = v; best = p; } }
    return best;
  }
  /** Keeps routes and berths in step with what stands in the water. */
  private wharf() {
    const key = this.harbours.map((h) => h.plots.filter((q) => SHORE.has(q.what)).map((q) => q.id + (h.works?.plot === q ? '-' : '')).join()).join('|'); if (key === this.wharves) return;
    this.wharves = key; this.map.setSolids(this.harbours.flatMap(solidsOf)); this.slips.clear(); for (const h of this.harbours) h.dock = this.map.nearestOpen(h.dock);
    for (const s of this.ships) { s.pathAt = -99; if (s.berth && s.berth.stage === 0) s.berth = null; }
  }
  /** Finds a free berth. When all are taken, a ship with no reason to stay casts off. */
  private claim(s: Ship, h: Harbour) {
    const job = h.queue[0];
    const all = this.berths(h).filter(b => fits(b, s.role) &&
      (!job?.site || !this.blocksLaunch(job.site, job.cls, b, b.r, s.cls.length)));
    const held = new Map(this.ships.filter((q) => q.alive && q.berth).map((q) => [q.berth!.b.key, q]));
    const free = all.filter(b => !this.berthOccupied(s,b) && this.map.joined(s,b.from))
      .sort((a, b) => Number(b.small) - Number(a.small) || dist(a.from, s) - dist(b.from, s))[0];
    if (free) { s.berth = { b: free, stage: 0, t: 0 }; return; }
    for (const b of all) { const q = held.get(b.key); if (q?.berth?.stage === 2 && q.helm?.v.k !== 'dock' && !q.refit) { q.berth.stage = 3; q.post = this.anchor(h, q.id); return; } }
  }
  /** Where marines go over the side, just off the pier heads. */
  landing(h: Harbour, i: number): Vec { const u = ((i % 5) - 2) * 10, v = 39; return this.map.nearestOpen({ x: h.x + Math.cos(h.dir) * u + Math.sin(h.dir) * v, z: h.z - Math.sin(h.dir) * u + Math.cos(h.dir) * v }); }
  /** A place to lie at anchor off the harbour. */
  private anchor(h: Harbour, i: number): Vec { const a = h.dir + ((i % 7) - 3) * 0.32, r = 20 + (i % 3) * 14; return this.map.nearestOpen({ x: h.dock.x + Math.sin(a) * r, z: h.dock.z + Math.cos(a) * r }); }
  private berthOccupied(s: Ship, b: Berth) {
    return this.ships.some(o => {
      const other = o.berth?.b;
      if (!o.alive || o === s || !other || other.harbour !== b.harbour) return false;
      return other.key === b.key || this.hullGap(b,b.r,s.cls.length,other,other.r,o.cls.length).best < 0;
    });
  }
  /** A boat crossing the pier head must not slide through a ship backing out. */
  private laneBusy(s: Ship, b: Berth) {
    return this.ships.some(o => o.alive && o !== s && o.berth && (o.berth.stage === 1 || o.berth.stage === 3) &&
      o.berth.b.harbour === b.harbour && b.small !== o.berth.b.small && dist(b.from,o.berth.b.from) < 23);
  }
  /** Moves a ship that is sliding into a berth, tied to it or backing out. True while the pier has hold of it. */
  private tie(s: Ship): boolean {
    const q = s.berth!, b = q.b, dx = Math.sin(b.r), dz = Math.cos(b.r), helm = s.helm?.v, h = this.harbours[b.harbour], stay = helm?.k === 'dock' ? helm.harbour === b.harbour : !helm || helm.k === 'hold';
    if (q.stage === 0) { if (helm?.k !== 'dock' || !stay || this.hostile(s.faction, h.faction)) s.berth = null; return false; }
    if (q.stage < 3 && (!stay || this.hostile(s.faction, h.faction))) {
      if (q.stage === 2 && !b.small && this.ships.some(o => o.alive && o.berth?.stage === 1 &&
          o.berth.b.small && dist(o.berth.b.from,b.from) < 23)) return true;
      q.stage = 3;
    }
    const left = (b.x - s.x) * dx + (b.z - s.z) * dz, off = (b.x - s.x) * dz - (b.z - s.z) * dx, reach = dist(b, b.from), slide = clamp(off, -2.4 * DT, 2.4 * DT);
    s.sprinting = false; s.stamina = Math.min(1, s.stamina + DT * 0.05);
    if (q.stage === 3) {
      if (b.small) { s.berth = null; return false; }
      s.speed += clamp(-5 - s.speed, -5 * DT, 5 * DT); s.throttle = 0.4; s.x += dx * s.speed * DT; s.z += dz * s.speed * DT; if (left > reach - 2) { s.berth = null; s.pathAt = -99; } return true;
    }
    if (q.stage === 1) {
      const v = clamp(left * 0.55, 0.7, 6); s.speed += clamp(v - s.speed, -6 * DT, 3 * DT); s.h = wrap(s.h + clamp(wrap(b.r - s.h), -0.8 * DT, 0.8 * DT)); s.throttle = left > 5 ? 0.3 : 0;
      s.x += dx * s.speed * DT + dz * slide; s.z += dz * s.speed * DT - dx * slide; if (left < 0.3) { q.stage = 2; q.t = this.time; this.emit({ k: 'moored', ship: s.id, harbour: b.harbour, faction: s.faction, x: s.x, z: s.z }); } return true;
    }
    s.x += (b.x - s.x) * 0.1; s.z += (b.z - s.z) * 0.1; s.h = wrap(s.h + wrap(b.r - s.h) * 0.1); s.speed = 0; s.throttle = 0;
    return true;
  }
  /** The friendly harbour with the closest quay. */
  port(f: FactionId, p: Vec) { let b: Harbour | undefined, d = Infinity; for (const h of this.harbours) if (h.faction === f && !h.outpost) { const q = dist(this.quay(h, p), p); if (q < d) { d = q; b = h; } } return b; }
  canUnloadAt(s: Ship, h: Harbour) {
    if (!s.alive || s.grain || h.faction !== s.faction) return false;
    if (s.cargo?.kind === 'trade' && (!this.harbours[s.tradeFrom] || s.tradeFrom === h.id)) return false;
    if (h.outpost && (!s.freight?.shot || s.cargo || s.freight.amber || s.freight.fish)) return false;
    if (this.passage && deepHull(s) && shallow(h.dock.x,h.dock.z)) return false;
    return dockedAt(this,s) === h || this.berths(h).some(b => fits(b,s.role) && this.map.joined(s,b.from));
  }
  returnPort(s: Ship, at: Vec = s, nearest = false, exclude?: Harbour) {
    const preferred = s.unloadAt !== undefined && this.harbours[s.unloadAt];
    if (!nearest && preferred && preferred !== exclude && this.canUnloadAt(s,preferred)) return preferred;
    const here = dockedAt(this,s);
    if (here && here !== exclude && !here.outpost && this.canUnloadAt(s,here)) return here;
    return this.harbours.filter(h => h !== exclude && !h.outpost && this.canUnloadAt(s,h))
      .sort((a,b) => dist(this.quay(a,at),at) - dist(this.quay(b,at),at))[0];
  }
  unloadPort(s: Ship) {
    if (s.cargo || s.freight) return this.returnPort(s);
  }
  orderUnload(s: Ship, destination?: Harbour, queue = false) {
    const h = destination ?? this.returnPort(s,s,true);
    if (!h || !this.canUnloadAt(s,h)) return false;
    s.unloadAt = destination?.id;
    if (s.cargo || s.freight) this.order([s.id],() => ({ k:'dock',harbour:h.id,unload:true }),queue);
    return true;
  }
  /** How much a ship carries. A Dock gives merchants bigger holds. */
  hold(s: Ship) {
    if (!civil(s.role)) return s.role === 'monster' ? 0 : this.passage ? 100 : 12;
    if (this.passage) return s.grain ? 0 : s.role === 'boat' ? 400 : 1000;
    return hold(s.role) * (s.role === 'trader' && this.has(s.faction, 'yard') > 1 ? 1.5 : 1);
  }
  private armoury = new Map<string, WeaponDef[]>();
  clearArmoury() { this.armoury.clear(); }
  /** Every weapon aboard, with the fleet's upgrades counted in. */
  arms(s: Ship) {
    const realm = this.realms[s.faction], c = realm.craft, key = `${s.faction}:${s.role}:${s.gear}:${c.power}:${c.range}`; let a = this.armoury.get(key);
    if (!a) this.armoury.set(key, a = [...s.cls.weapons, ...(s.gear ? [GEAR[s.gear].weapon] : [])].map(w => {
      const gun = {...w, hull: w.hull * (1 + c.power * 0.14), crew: w.crew * (1 + c.power * 0.14), range: w.range * (1 + c.range * 0.08)};
      if (w.kind === 'arrows') return improved(realm,'marines',gun);
      if (w.kind !== 'stone' && w.kind !== 'bolt') return gun;
      return improved(realm, w.min >= 70 || (!this.passage && w.kind === 'stone') ? 'heavy' : 'light',gun);
    }));
    return a;
  }
  siegeGun(s: Ship) {
    return this.arms(s).filter(w => ['stone','bolt','flame'].includes(w.kind)).sort((a,b) => b.range-a.range)[0];
  }
  private firingPoint(s: Ship, tower: Vec, min: number, max: number) {
    const a = angTo(tower,s), stand = Math.max(min+6,max*.8);
    const usable = (p: Vec) => dist(p,tower) >= min && dist(p,tower) <= max &&
      !(this.passage && deepHull(s) && shallow(p.x,p.z)) && this.map.joined(s,p);
    const near = this.map.nearestOpen({ x:tower.x+Math.sin(a)*stand, z:tower.z+Math.cos(a)*stand });
    if (usable(near)) return near;
    const shore = this.map.nearestOpen(tower);
    if (usable(shore)) return shore;
    for (let i = 1; i <= 32; i++) {
      const angle = a + (i%2 ? 1 : -1)*Math.ceil(i/2)*Math.PI/16;
      const p = { x:tower.x+Math.sin(angle)*(max-1), z:tower.z+Math.cos(angle)*(max-1) };
      if (!this.map.isBlocked(p.x,p.z) && usable(p)) return p;
    }
  }
  canFit(f: FactionId, s: Ship, g: Gear): string | null {
    if (s.faction !== f || civil(s.role) || s.role === 'monster') return 'Only warships carry weapons';
    if (!this.has(f, 'workshop')) return 'Needs a Workshop';
    if (s.gear === g || s.refit?.gear === g) return 'Already fitted';
    return this.afford(f, GEAR[g].cost);
  }
  /** Buys a weapon. It goes aboard once the ship has lain at a quay for a few seconds. */
  fit(f: FactionId, s: Ship, g: Gear) {
    if (this.canFit(f, s, g)) return false;
    if (s.refit) { const c = GEAR[s.refit.gear].cost; this.realms[f].amber += c.amber; }
    this.pay(f, GEAR[g].cost); s.refit = { gear: g, t: 4 }; const h = this.port(f, s); if (h) s.orders = [{ k: 'repair', harbour: h.id }];
    return true;
  }
  private sponsor(f: FactionId, p: Vec) {
    return this.harbours.filter(h => h.faction === f && !h.outpost && allowance(this,h) < 15)
      .sort((a,b) => dist(a,p) - dist(b,p))[0];
  }
  canSettle(f: FactionId, s: Ship, p: Vec, fort = false, convert = false): string | null {
    if (s.grain) return `Grain ships must reach ${this.cyclades?.destination ?? 'Naxos'}`;
    if (!s.alive || s.faction !== f || !civil(s.role)) return 'Send a boat or a merchant ship';
    if (fort && !this.harbours.some(h => h.faction === f && !h.outpost)) return 'Found your first settlement to support a fort';
    if (convert && (fort || s.role !== 'trader')) return 'Only a merchant can become a settlement';
    if (fort && !this.sponsor(f,p)) return 'Settlement fort limit reached';
    if (!fort && (s.cargo || s.freight || (s.machines?.length && convert))) return 'Unload all cargo before founding';
    if (!this.realms[f].explored[this.cell(p)]) return 'Not explored yet';
    const c = coast(this.map, this.harbours, p, fort); if ('no' in c) return c.no;
    if (this.shoals.some(b => dist(b.origin, c) < (fort ? 26 : 38))) return 'Too close to fish or amber';
    return this.map.joined(s, c.dock) ? this.afford(f, this.settleCost(f, fort, convert)) : 'No way there by sea';
  }
  /** Your first settlement is free: the settlers brought what they need. */
  settleCost(f: FactionId, fort = false, convert = false): Price {
    if (this.passage) return { amber: fort ? district.tower! : convert ? 400 : 500 };
    if (fort) return BUILDINGS.tower.cost[0];
    return this.harbours.some(h => h.faction === f && !h.outpost) ? convert ? { amber: SETTLE.cost.amber - 100 } : SETTLE.cost : { amber: 0 };
  }
  settle(f: FactionId, s: Ship, p: Vec, fort = false, convert = false) {
    if (this.canSettle(f, s, p, fort, convert)) return false;
    const c = coast(this.map, this.harbours, p, fort); if ('no' in c) return false;
    const first = !fort && !this.harbours.some(h => h.faction === f && !h.outpost);
    this.pay(f, this.settleCost(f, fort, convert));
    const zero = Object.fromEntries(Object.keys(BUILDINGS).map((b) => [b, 0])) as Record<Building, number>, used = this.harbours.map(h => h.name.replace(/^Fort /, '')), id = this.harbours.length;
    this.harbours.push({ ...zero, id, big: false, name: SETTLE.names.find((n) => !used.includes(n)) ?? `Colony ${id}`, faction: f, hq: first, x: c.x, z: c.z, dir: c.r, dock: c.dock, maxHp: first ? 500 : 250, hp: first ? 500 : 250, maxGarrison: first ? 40 : 20, garrison: first ? 25 : 10, works: null, plots: [], reload: 0, lastHitAt: -99, queue: [], rally: null });
    const made = this.harbours[id];
    if (first && f === 1) this.cyclades?.found(made);
    // Outside the convoy mission the founding fee endows the first local market.
    if (!first) made.stores = { amber: !this.passage && !fort ? BUILDINGS.market.cost[0].amber : 0, fish: 0 };
    if (fort) {
      made.outpost = true;
      made.shot = 0;
      made.name = `Fort ${made.name}`;
      made.tower = 1;
      made.sponsor = this.sponsor(f,p)?.id;
      made.hp = made.maxHp = sizes[0].hp;
      made.plots.push(this.plot('tower', { x: c.x - Math.sin(c.r) * 13, z: c.z - Math.cos(c.r) * 13, r: c.r }));
    }
    this.map.settle(c.x, c.z, c.r); this.wharf();
    // Anything lying where the piers now stand is moved off into open water.
    for (const q of this.ships) if (q !== s && q.alive && dist(q, c) < 42 && this.map.isBlocked(q.x, q.z)) { const o = this.landing(made, q.id); q.x = q.px = o.x; q.z = q.pz = o.z; q.h = q.ph = c.r; q.path = []; q.pathAt = -99; q.post = { ...o }; }
    if (convert) {
      this.retire(s);
    } else {
      const berth = this.berths(made).find(b => fits(b, s.role) && this.ships.every(q => q === s || !q.alive || dist(q,b) > (s.cls.length + q.cls.length) / 2));
      const at = berth ?? this.landing(made, s.id);
      s.x = s.px = at.x; s.z = s.pz = at.z; s.h = s.ph = berth?.r ?? c.r;
      s.berth = berth ? { b: berth, stage: 2, t: this.time } : null;
      s.post = { x: s.x, z: s.z }; s.speed = s.throttle = 0; s.path = []; s.helm = null;
      this.order([s.id], () => ({ k: 'hold' }));
    }
    this.emit({ k: 'founded', harbour: id, faction: f, x: c.x, z: c.z });
    return true;
  }

  fleet(f: FactionId) { return this.ships.filter((s) => s.alive && s.faction === f); }
  fleetCap(f: FactionId) { return this.harbours.reduce((n, h) => n + (h.faction === f && !h.outpost ? 5 + 4 * h.moorage : 0), 10); }
  /** The best level of a building across a faction's harbours. */
  has(f: FactionId, b: Building) { return this.harbours.reduce((n, h) => (h.faction === f ? Math.max(n, h[b]) : n), 0); }
  /** Clears the clouds over a place, as if one of your ships had just been there. */
  unveil(f: FactionId, p: Vec, r: number) {
    const c = (p.x + 500) / 10, d = (p.z + 500) / 10;
    for (let j = 0; j < VIS; j++) for (let i = 0; i < VIS; i++) if (Math.hypot(i + 0.5 - c, j + 0.5 - d) < r / 10) { const k = j * VIS + i; this.realms[f].explored[k] = 1; if (f === 1) this.seen[k] = this.time; }
  }
  explored(f: FactionId, p: Vec) { return this.realms[f].explored[this.cell(p)] === 1; }
  known(f: FactionId, s: Shoal) { return this.explored(f,s.origin); }
  private cell(p: Vec) { return clamp(((p.z + HALF) / VCELL) | 0, 0, VIS - 1) * VIS + clamp(((p.x + HALF) / VCELL) | 0, 0, VIS - 1); }
  private retire(s: Ship) {
    s.alive = false;
    this.ships = this.ships.filter(q => q !== s);
    this.byId.delete(s.id);
  }
  nearMarket(s: Ship, h: Harbour) {
    return dockedAt(this,s) === h || dist(s,h.dock) <= DOCK_RANGE;
  }
  offer(f: FactionId, h: Harbour, asset: number | Machine) {
    if (h.faction !== f || !h.market || h.outpost || this.harbours[h.id] !== h) return 'Needs a local Market';
    const rate = (4 + h.market) / 10;
    if (typeof asset !== 'number') {
      if (!models.includes(asset) || !h.arsenal?.[asset]) return 'Weapon not in stock here';
      return { amber: Math.floor(weaponPrice(asset)*rate), fish: 0 };
    }
    const s = this.get(asset);
    if (!s || s.faction !== f || s.role === 'monster' || s.grain) return 'Cannot sell this ship';
    if (!this.nearMarket(s,h)) return `Bring the ship to ${h.name} first`;
    if (s.cargo || s.machines?.length || supplies.some(k => aboard(s,k))) return 'Unload cargo and weapons first';
    if (s.refit || s.grapple || this.isGrappled(s)) return 'Finish refitting or boarding first';
    const price = this.passage ? standardFit(s.role) ?? s.cls : s.cls;
    const amber = price.amber + (s.gear ? GEAR[s.gear].cost.amber : 0);
    return {amber:Math.floor(amber*rate), fish:Math.floor(price.fish*rate)};
  }
  sell(f: FactionId, h: Harbour, asset: number | Machine) {
    const refund = this.offer(f,h,asset);
    if (typeof refund === 'string') return refund;
    if (typeof asset === 'number') this.retire(this.get(asset)!);
    else h.arsenal![asset]!--;
    const stock = this.stock(h);
    stock.amber += refund.amber;
    stock.fish += refund.fish;
    return refund;
  }

  /** What a ship costs right now. Provisions you lack are bought at the quay, at a premium. */
  stock(h: Harbour): Record<Good, number> { return h.stores ?? this.realms[h.faction]; }
  price(f: FactionId, role: Role, h?: Harbour) {
    const fit = this.passage && standardFit(role);
    if (fit) return { amber: fit.amber, fish: fit.fish };
    const c = CLASSES[role], fish = Math.min(c.fish, Math.floor((h?.stores ?? this.realms[f]).fish));
    return { amber: c.amber + Math.ceil((c.fish - fish) * PROVISION_PRICE), fish };
  }
  canBuild(f: FactionId, h: Harbour, role: Role): string | null {
    if (h.outpost) return 'A fort has no shipyard';
    const c = CLASSES[role], r = this.stock(h);
    if (h.faction !== f) return 'Not your harbour';
    if (this.passage) {
      if (!standardFit(role) || !h.yard) return 'Needs a Shipyard';
      if (!civil(role) && !h.workshop) return 'Needs a Workshop';
      if ((role === 'ram' || role === 'trader') && !h.hall) return 'Needs a town';
      if ((role === 'boarder' || role === 'flagship') && !h.smithy) return 'Needs a Smithy';
      if (role === 'siege' && !h.school) return 'Needs a Naval School';
      const price = this.price(f, role);
      if (price.amber > r.amber) return `Needs ${Math.ceil(price.amber - r.amber)} more amber`;
      if (price.fish > r.fish) return `Needs ${Math.ceil(price.fish - r.fish)} more fish`;
    } else if (!BUILDABLE.includes(role)) return 'Cannot be built';
    if (!this.passage && h.yard < c.yard) return c.yard === 1 ? 'Needs a Shipyard' : 'Needs a Dock';
    if (role === 'fire' && !this.realms[f].learned.fire) return 'Learn Power of Fire at the Temple of War';
    if (role === 'siege' && !this.passage && !this.realms[f].craft.siegecraft) return 'Research Siegecraft at the Workshop';
    const needs = SHIP_NEEDS[role]; if (needs && !this.has(f, needs)) return needs === 'hall' ? 'Needs a town' : `Needs a ${BUILDINGS[needs].name}`;
    if (h.queue.length >= 5) return 'Queue is full';
    if (role === 'flagship' && (this.fleet(f).some((s) => s.role === 'flagship') || this.harbours.some((q) => q.faction === f && q.queue.some((e) => e.cls === 'flagship')))) return 'Only one flagship at a time';
    const queued = this.harbours.reduce((n, q) => n + (q.faction === f ? q.queue.length : 0), 0);
    if (this.fleet(f).length + queued >= this.fleetCap(f)) return 'Fleet limit reached: build a Moorage or take harbours';
    if (r.amber < this.price(f, role, h).amber) return `Needs ${Math.ceil(this.price(f, role, h).amber - r.amber)} more amber`;
    return null;
  }
  build(f: FactionId, h: Harbour, role: Role) {
    if (this.canBuild(f, h, role)) return false;
    const paid = this.price(f, role, h), r = this.stock(h);
    r.amber -= paid.amber; r.fish -= paid.fish;
    h.queue.push({ cls: role, t: CLASSES[role].time, paid });
    return true;
  }
  cancelBuild(h: Harbour, i: number) {
    const [q] = h.queue.splice(i, 1);
    if (q) { const r = this.stock(h); r.amber += q.paid.amber; r.fish += q.paid.fish; }
  }
  private cut(f: FactionId, p: Price): Price { const k = this.has(f, 'school') ? 0.75 : 1; return { amber: Math.round(p.amber * k) }; }
  private afford(f: FactionId, p: Price, h?: Harbour) { const r = h?.stores ?? this.realms[f]; return r.amber < p.amber ? `Needs ${Math.ceil(p.amber - r.amber)} more amber` : null; }
  private pay(f: FactionId, p: Price, h?: Harbour) { const r = h?.stores ?? this.realms[f]; r.amber -= p.amber; }
  /** Provisions a Market sells for amber. */
  static readonly FOOD = { amber: 90, fish: 60 };
  buyFood(f: FactionId, h?: Harbour) { const r = h?.stores ?? this.realms[f], c = World.FOOD; if ((h && h.faction !== f) || !this.has(f, 'market') || r.amber < c.amber) return false; r.amber -= c.amber; r.fish += c.fish; return true; }
  /** Guards hired at a Fortress. */
  static readonly GUARDS = { amber: 60, men: 12 };
  canHire(f: FactionId, h: Harbour) { return h.faction !== f || !h.tower || h.outpost ? 'Needs a town Fortress' : h.garrison > h.maxGarrison * 1.5 - 1 ? 'The walls can hold no more' : this.afford(f, { amber: World.GUARDS.amber }, h); }
  hire(f: FactionId, h: Harbour) { if (this.canHire(f, h)) return false; this.pay(f, { amber: World.GUARDS.amber }, h); h.garrison = Math.min(h.maxGarrison * 1.5, h.garrison + World.GUARDS.men); return true; }
  /** The nearest fish or amber nobody has found yet, which the Sage School can chart. */
  static readonly CHART = { amber: 80 };
  canChart(f: FactionId) { return !this.has(f, 'school') ? 'Needs a Sage School' : !this.shoals.some((q) => !this.known(f, q)) ? 'Every bed is charted' : this.afford(f, World.CHART); }
  chart(f: FactionId): Vec | null {
    if (this.canChart(f)) return null; const home = this.harbours.find((q) => q.faction === f && q.hq) ?? this.harbours.find((q) => q.faction === f)!, b = this.shoals.filter((q) => !this.known(f, q)).sort((p, q) => dist(p, home) - dist(q, home))[0]; this.pay(f, World.CHART);
    this.unveil(f, b, 60); return b;
  }
  upgradeCost(h: Harbour, u: Building): Price | null { if (this.passage) return district[u] && h[u] < BUILDINGS[u].max ? { amber: u === 'yard' && !h.yard ? 400 : district[u]! } : null; return h[u] >= BUILDINGS[u].max ? null : BUILDINGS[u].cost[h[u]]; }
  buildingFunds(h: Harbour) {
    const r = this.realms[h.faction];
    return { amber: r.amber + (h.stores?.amber ?? 0) };
  }
  canRaise(f: FactionId, h: Harbour, u: Building): string | null {
    if (h.outpost) return 'This is a standalone fort';
    if (u === 'tower' && allowance(this,h) >= 15) return 'Settlement fort limit reached';
    const c = this.upgradeCost(h, u), needs = BUILDINGS[u].needs;
    if (h.faction !== f) return 'Not your harbour';
    if (!c) return 'Finished';
    if (this.passage && ((u === 'yard' && h.yard) || u === 'smithy') && !h.hall) return 'Needs a town';
    if (h.works) return `Builders are busy with the ${BUILDINGS[h.works.what].name}`;
    for (const n of needs ?? []) if (!h[n]) return n === 'hall' ? 'Only a town can build this' : `Needs a ${BUILDINGS[n].name} here first`;
    const funds = this.buildingFunds(h);
    return funds.amber < c.amber ? `Needs ${Math.ceil(c.amber - funds.amber)} more amber` : null;
  }
  /** Starts a building, or its next level. It takes time and one harbour works on one at a time. */
  upgrade(f: FactionId, h: Harbour, u: Building, at?: Vec) {
    if (this.canRaise(f, h, u)) return false;
    let plot: Plot | null = null;
    if (u !== 'hall' && (!h[u] || repeats(u))) { const p = at ? survey(this.map, this.harbours, h, u, at) : null, spot = at ? (p && 'r' in p ? { x: at.x, z: at.z, r: p.r } : null) : pickSpot(this.map, this.harbours, h, u); if (!spot) return false; plot = this.plot(u, spot); }
    const cost = this.upgradeCost(h, u)!, total = BUILDINGS[u].time * (1 + h[u] * 0.5);
    const paid = h.stores ? { amber: Math.min(cost.amber, h.stores.amber) } : cost;
    const treasury = { amber: cost.amber - paid.amber };
    this.pay(f, paid, h); this.pay(f, treasury);
    h.works = { what: u, t: total, total, paid, treasury, plot }; if (plot) h.plots.push(plot);
    return true;
  }
  cancelWorks(h: Harbour) {
    if (!h.works) return;
    const { paid, treasury, plot } = h.works, r = this.stock(h);
    r.amber += paid.amber;
    if (treasury) { this.realms[h.faction].amber += treasury.amber; }
    h.plots = h.plots.filter(q => q !== plot); h.works = null;
  }
  private raise(h: Harbour) {
    const u = h.works!.what; h.works = null; h[u]++;
    if (u === 'tower') {
      h.maxHp += sizes[0].hp; h.hp += sizes[0].hp; h.maxGarrison += 10;
      h.shot = Math.min(magazine(h),(h.shot ?? 0) + BATCH);
    }
    if (u === 'hall' || u === 'tower') townForts(this,h);
    this.emit({ k: 'upgraded', harbour: h.id, what: u === 'yard' && h.yard > 1 ? 'Dock' : BUILDINGS[u].name });
  }
  craftCost(f: FactionId, c: Craft) { const n = this.realms[f].craft[c]; return n >= CRAFTS[c].max ? null : this.cut(f, CRAFTS[c].cost[n]); }
  canCraft(f: FactionId, c: Craft): string | null {
    if (this.passage && c === 'siegecraft') return 'Siege Ships need a Naval School in this mission';
    const p = this.craftCost(f, c);
    return !this.has(f, 'workshop') ? 'Needs a Workshop' : !p ? 'Finished' : this.afford(f, p);
  }
  speedFactor(f: FactionId) { return 1 + this.realms[f].craft.speed * .06; }
  craft(f: FactionId, c: Craft) { if (this.canCraft(f, c)) return false; this.pay(f, this.craftCost(f, c)!); this.realms[f].craft[c]++; return true; }
  learnCost(f: FactionId, p: Power) { return this.cut(f,{ amber:POWERS[p].learn }); }
  canLearn(f: FactionId, p: Power) {
    const temple = POWERS[p].temple;
    if (this.realms[f].learned[p]) return 'Already learned';
    if (!this.has(f,temple)) return `Needs a ${BUILDINGS[temple].name}`;
    return this.afford(f,this.learnCost(f,p));
  }
  learn(f: FactionId, p: Power) {
    if (this.canLearn(f,p)) return false;
    this.pay(f,this.learnCost(f,p));
    this.realms[f].learned[p] = true;
    return true;
  }
  canCall(f: FactionId, p: Power): string | null {
    const r = this.realms[f], d = POWERS[p];
    if (!this.has(f,d.temple)) return `Needs a ${BUILDINGS[d.temple].name}`;
    if (!r.learned[p]) return `Learn ${d.name} at the ${BUILDINGS[d.temple].name}`;
    if (r.ready[p] > this.time) return `Ready in ${Math.ceil(r.ready[p] - this.time)} s`;
    return this.afford(f, { amber: POWERS[p].amber });
  }
  private shieldTarget(f: FactionId, target: ShieldTarget) {
    if ('ship' in target) {
      const s = this.get(target.ship);
      return s?.faction === f ? s : undefined;
    }
    const h = this.harbours[target.harbour];
    if (!h || h.faction !== f || h.hp <= h.maxHp * TOWER_DOWN) return;
    if (target.fort === undefined && !h.outpost) return h;
    return forts(h).find(t => (t.id === target.fort || target.fort === undefined) && t.fortHp !== 0);
  }
  call(f: FactionId, p: Power, at: Vec, target?: ShieldTarget) {
    if (this.canCall(f, p)) return false;
    const d = POWERS[p], r = this.realms[f];
    if (p === 'shield') {
      const unit = target && this.shieldTarget(f,target);
      if (!unit || (unit.shieldUntil ?? 0) > this.time) return false;
      unit.shieldUntil = this.time + d.lasts;
      at = unit;
    } else r.until[p] = this.time + d.lasts;
    r.amber -= d.amber;
    r.ready[p] = this.time + d.wait;
    for (const s of this.ships) {
      if (!s.alive || !d.radius || dist(s, at) > d.radius) continue;
      if (p === 'mending' && s.faction === f) { s.hull = Math.min(s.maxHull, s.hull + s.maxHull * 0.4); s.crew = Math.min(s.maxCrew, s.crew + s.maxCrew * 0.25); s.burning = 0; }
      if (p === 'wrath' && this.hostile(f, s.faction)) {
        const k = 1 - 0.5 * (dist(s, at) / d.radius), a = angTo(at, s), q = { x: s.x + Math.sin(a) * 9 * k, z: s.z + Math.cos(a) * 9 * k };
        if (!this.map.isBlocked(q.x, q.z)) { s.x = q.x; s.z = q.z; } s.speed *= 0.2; s.burning = 0; this.damage(s, 110 * k, 6 * k, 0);
      }
    }
    this.emit({ k: 'power', what: p, x: at.x, z: at.z, faction: f });
    return true;
  }

  visible(f: FactionId, x: number, z: number) {
    const i = clamp(((x + HALF) / VCELL) | 0, 0, VIS - 1), j = clamp(((z + HALF) / VCELL) | 0, 0, VIS - 1);
    return this.realms[f].visible[j * VIS + i] === 1;
  }
  sees(f: FactionId, s: Ship) {
    if (s.faction === f) return true;
    if (s.role === 'monster' && this.time - Math.max(s.lastHitAt, (s.mem.struck as number) ?? -99) > 7) return false;
    return this.visible(f, s.x, s.z);
  }

  /** When you last had eyes on each part of the map. */
  seen = new Float32Array(VIS * VIS).fill(-1e9);
  /** How clear of cloud a place is. It stays clear for minutes after you leave, then closes over slowly. */
  clearAt(i: number) { return this.revealed ? 1 : clamp(1 - (this.time - this.seen[i] - 360) / 120, 0, 1); }
  private updateVision() {
    for (const f of [1, 2, 3, 4] as FactionId[]) {
      const r = this.realms[f];
      if (f === 1 && this.revealed) { r.visible.fill(1); r.explored.fill(1); continue; }
      const sage = this.has(f, 'school') > 0, before = this.shoals.filter((s) => this.known(f, s));
      r.visible.fill(0);
      const reveal = (x: number, z: number, rad: number) => {
        const c = (x + HALF) / VCELL, d = (z + HALF) / VCELL, q = rad / VCELL;
        for (let j = Math.max(0, Math.floor(d - q)); j <= Math.min(VIS - 1, d + q); j++)
          for (let i = Math.max(0, Math.floor(c - q)); i <= Math.min(VIS - 1, c + q); i++)
            if ((i + 0.5 - c) ** 2 + (j + 0.5 - d) ** 2 <= q * q) { const k = j * VIS + i; r.visible[k] = 1; r.explored[k] = 1; if (f === 1) this.seen[k] = this.time; }
      };
      for (const s of this.ships) if (s.alive && s.faction === f) reveal(s.x, s.z, s.cls.vision * (sage ? 1.25 : 1));
      for (const h of this.harbours) if (h.faction === f) reveal(h.x, h.z, 125);
      if (this.time > 1) for (const s of this.shoals) if (this.known(f, s) && !before.includes(s)) this.emit({ k: 'found', shoal: s.id, what: s.kind, x: s.x, z: s.z, faction: f });
    }
  }

  step() {
    this.tick++;
    this.time += DT;
    if (this.passage && this.tick === 1) this.windGoal = { ...this.wind };
    if (this.tick % (this.passage ? 3600 : 600) === 0) this.windGoal = { dir: this.wind.dir + this.rng.range(-1, 1), strength: this.rng.range(0.2, 1) };
    this.wind.dir += wrap(this.windGoal.dir - this.wind.dir) * 0.002;
    this.wind.strength += (this.windGoal.strength - this.wind.strength) * 0.002;
    if (this.tick % 10 === 1) this.wharf();
    if (this.tick % 5 === 1) { this.updateVision(); this.brain?.(); }
    for (const s of this.ships) { s.px = s.x; s.pz = s.z; s.ph = s.h; }
    for (const s of this.ships) if (s.alive) this.stepShip(s);
    this.collide();
    this.stepProjectiles();
    for (const h of this.harbours) this.stepHarbour(h);
    this.stepLoot();
    if (this.tick % 20 === 0) this.ships = this.ships.filter((s) => { const keep = s.alive || this.time - s.sinkAt < 14; if (!keep) this.byId.delete(s.id); return keep; });
    this.onTick?.();
  }

  /** Follow a cached path to the goal. Returns the desired heading and the distance left. */
  private nav(s: Ship, goal: Vec) {
    const moved = s.pathGoal ? dist(s.pathGoal, goal) : Infinity;
    if (moved > 8 && this.time - s.pathAt > 0.4 || this.time - s.pathAt > 5) {
      s.path = this.map.path(s, goal, deepHull(s)); s.pathGoal = { x: goal.x, z: goal.z }; s.pathAt = this.time;
    }
    while (s.path.length > 1 && dist(s, s.path[0]) < 10 && this.map.clear(s, s.path[1])) s.path.shift();
    if (s.path.length > 1 && dist(s, s.path[0]) < 2) s.path.shift();
    const wp = s.path[0] ?? goal;
    return { h: angTo(s, wp), d: s.path.length > 1 ? dist(s, wp) + 50 : dist(s, wp) };
  }

  /** Keep a separate approach for each crew working the same beach. */
  private amberLanding(s: Ship, bed: Shoal) {
    if (s.landing?.bed === bed.id && !this.map.isBlocked(s.landing.x,s.landing.z)) return s.landing;
    const centre = this.map.nearestOpen(bed), a = angTo(bed,centre);
    const taken = this.ships.filter(o => o !== s && o.alive && o.landing?.bed === bed.id);
    let best = centre, clearance = -Infinity;
    for (const offset of [0, -9, 9, -15, 15]) {
      const p = this.map.nearestOpen({x:centre.x+offset*Math.cos(a),z:centre.z-offset*Math.sin(a)});
      if (dist(p,centre) > 16 || !this.map.clear(centre,p)) continue;
      const gap = taken.reduce((n,o) => Math.min(n,dist(o.landing!,p)),Infinity);
      if (gap > clearance) { clearance = gap; best = p; }
      if (gap >= 8) break;
    }
    return s.landing = {...best,bed:bed.id};
  }

  /** A stopped pack can form a wall that local steering cannot see around. */
  private detour(s: Ship, heading: number) {
    const near = this.ships.filter(o => o !== s && o.alive && o.faction === s.faction &&
      !o.berth && (!o.helm || o.helm.v.k === 'hold') && Math.abs(o.speed) < .1 && dist(s,o) < s.cls.length+o.cls.length);
    if (!near.length) return;
    let best: Vec | undefined, score = -Infinity;
    for (const offset of [1.4,-1.4,1.9,-1.9,2.4,-2.4]) {
      const dx = Math.sin(heading+offset), dz = Math.cos(heading+offset);
      const p = {x:s.x+dx*32,z:s.z+dz*32};
      if (!this.map.clear(s,p) || (this.passage && deepHull(s) && shallow(p.x,p.z))) continue;
      let room = 20;
      for (const o of near) {
        const along = clamp((o.x-s.x)*dx+(o.z-s.z)*dz,9,32);
        room = Math.min(room,Math.hypot(s.x+along*dx-o.x,s.z+along*dz-o.z) - (s.cls.length+o.cls.length)*.35);
      }
      const value = room - Math.abs(offset)*4;
      if (value > score) { best = p; score = value; }
    }
    return best;
  }

  private stepShip(s: Ship) {
    const c = s.cls;
    const helm = s.helm?.v ?? HOLD;
    if (helm.k !== 'fish') delete s.landing;
    if (s.berth && !s.grapple && this.tie(s)) { s.turnRate = 0; this.after(s); return; }
    let want = s.h, thr = 0, ignore = 0;
    const go = (p: Vec, arrive = 5) => {
      const n = this.nav(s, p);
      if (n.d > arrive) { want = n.h; thr = clamp((n.d - arrive * 0.4) / (c.speed * 0.9), 0.18, 1); }
      return n.d <= arrive;
    };

    if (s.grapple) {
      const t = this.get(s.grapple);
      if (!t || helm.k !== 'board' || helm.target !== s.grapple) this.release(s);
    }
    if (s.grapple) this.melee(s, this.get(s.grapple)!);
    else switch (helm.k) {
      case 'move':
        if (go(helm, helm.arrive) && helm.face !== undefined) { want = helm.face; thr = Math.abs(wrap(want - s.h)) > 0.12 ? 0.1 : 0; }
        break;
      case 'engage': {
        const t = this.get(helm.target);
        if (!t) break;
        const w = this.arms(s)[0], d = dist(s, t);
        const pref = helm.dist ?? (w ? (c.role === 'fire' ? 9 : w.range * 0.8) : 60);
        const near = Math.max((w?.min ?? 0) + 14, pref * 0.55);
        if (c.role === 'fire') { ignore = t.id; if (d > pref) go(this.lead(s, t)); else { want = angTo(s, t); thr = 0.25; } }
        else if (d > pref) go(this.lead(s, t), 4);
        else if (s.faction === 1 && s.orders[0]?.k === 'attack') break;
        else if (d < near) go(this.map.nearestOpen({ x: s.x + (s.x - t.x) / (d || 1) * 40, z: s.z + (s.z - t.z) / (d || 1) * 40 }), 4);
        else if (c.role === 'bomber' || c.role === 'flagship') { want = angTo(s, t) + 1.2; thr = 0.08; }
        else {
          const side = wrap(angTo(s, t) - s.h) > 0 ? 1 : -1;
          const orbit = { x: s.x + Math.sin(angTo(s, t) - side * 1.45) * 26, z: s.z + Math.cos(angTo(s, t) - side * 1.45) * 26 };
          go(this.map.nearestOpen(orbit), 3); thr *= 0.7;
        }
        break;
      }
      case 'keep': {
        const t = this.get(helm.target);
        if (!t) break;
        const d = dist(s, t);
        if (d > helm.dist + 6) go(t, helm.dist);
        else if (t.speed > 2) { want = t.h; thr = clamp((t.speed / c.speed) * (d > helm.dist ? 1.05 : 0.9), 0, 1); }
        break;
      }
      case 'board': {
        const t = this.get(helm.target);
        if (!t || t.faction === s.faction || t.role === 'monster' || !this.strength(s) || civil(s.role)) break;
        ignore = t.id;
        go(this.lead(s, t), 2); thr = Math.max(thr, 0.7);
        const dx = Math.sin(t.h), dz = Math.cos(t.h);
        const along = clamp((s.x - t.x) * dx + (s.z - t.z) * dz, -t.cls.length / 2, t.cls.length / 2);
        if (Math.hypot(s.x - t.x - dx * along, s.z - t.z - dz * along) < c.length * 0.5 + 3) this.grab(s, t);
        break;
      }
      case 'ram': {
        const t = this.get(helm.target);
        if (!t || t.faction === s.faction) break;
        ignore = t.id;
        if (s.orders[0]?.k === 'ram' && dist(s, t) < 32) {
          if (s.sprinting) s.ramRun = t.id;
          if (s.ramRun === t.id && Math.abs(wrap(angTo(s, t) - s.h)) > 1.7) {
            s.orders.shift(); s.helm = null; s.ramRun = 0;
            if (s.faction === 1) this.emit({ k: 'message', text: `${s.name} missed the ram. Line up another pass.`, tone: 'bad' });
            break;
          }
        }
        if (s.ramCooldown > 0) {
          const a = angTo(t, s);
          go(this.map.nearestOpen({ x: t.x + Math.sin(a) * 55, z: t.z + Math.cos(a) * 55 }), 6);
        } else {
          const aim = this.ramIntercept(s,t);
          go(aim, 1); thr = 1;
          if (dist(s, t) < 60 && Math.abs(wrap(angTo(s, aim) - s.h)) < 0.35 && s.stamina > 0.25) s.sprinting = true;
        }
        break;
      }
      case 'flee': {
        const a = angTo(helm, s);
        const p = this.map.nearestOpen({ x: clamp(s.x + Math.sin(a) * 90, -470, 470), z: clamp(s.z + Math.cos(a) * 90, -470, 470) });
        go(p, 3); thr = 1;
        break;
      }
      case 'dock': {
        const h = this.harbours[helm.harbour]; if (this.hostile(s.faction, h.faction)) break;
        if (!s.berth && (this.tick + s.id) % 10 === 0 && dist(s, h.dock) < 170) this.claim(s, h);
        const q = s.berth; if (!q) { go(dist(s, h.dock) < 170 ? this.anchor(h, s.id) : h.dock, 8); break; }
        const p = q.b.from; if (dist(s, p) > (q.t ? 8 : 5)) { q.t = 0; go(p, 3); thr = Math.min(thr, dist(s, p) < 30 ? 0.5 : 1); }
        else {
          q.t = 1; want = q.b.r; thr = 0; s.speed *= 0.9;
          s.h = wrap(s.h + clamp(wrap(want - s.h), -1.1 * DT, 1.1 * DT));
          if (this.berthOccupied(s,q.b)) { s.berth = null; this.claim(s,h); }
          else if (Math.abs(wrap(want - s.h)) < 0.4 && !this.laneBusy(s,q.b)) { q.stage = 1; s.path = []; }
        }
        break;
      }
      case 'assault': {
        const h = this.harbours[helm.harbour];
        if (helm.fort !== undefined) {
          const fort = this.enemyFort(h,helm.fort,s.faction), gun = this.siegeGun(s);
          if (!fort?.hp || !gun) break;
          const distance = dist(s,fort.p), max = gun.range + ROOM.tower;
          if (distance > max || distance < gun.min) {
            const aim = this.firingPoint(s,fort.p,gun.min,max);
            if (!aim) {
              const order = s.orders[0];
              if ((order?.k === 'bombard' || order?.k === 'assault') && order.fort === helm.fort) {
                s.orders.shift();
                if (s.faction === 1) this.emit({k:'message',text:`${s.name}: no firing position. Use a longer-range weapon.`});
              }
              break;
            }
            const radius = dist(aim,fort.p);
            go(aim,Math.min(4,(max-radius)/2,(radius-gun.min)/2));
          } else { want = angTo(s,fort.p); thr = 0; }
          break;
        }
        const w = this.arms(s)[0];
        const stand = h.hp > h.maxHp * TOWER_DOWN && h.faction !== 0 && w && c.role !== 'boarder' ? w.range * 0.75 : 14;
        if (dist(s, h) > stand || stand === 14) go(this.landing(h, s.id), 5); else { want = angTo(s, h) + 1.2; thr = 0.05; }
        break;
      }
      case 'steer': want = helm.heading; thr = helm.throttle; break;
      case 'fish': {
        const f = this.shoals.find((q) => q.id === helm.shoal);
        if (!f || s.grain || !civil(s.role) || space(this, s, f.kind) <= 0) break;
        // Fish are at sea. Amber is on the beach, so the boat lands and its crew digs.
        const spot = f.kind === 'amber' ? this.amberLanding(s,f) : f, near = f.kind === 'amber' ? 7 : f.r * 0.8;
        if (dist(s, spot) > near) go(spot, near * 0.75);
        else {
          if (f.kind === 'amber') { want = angTo(s, f); thr = 0; } else { want = s.h + 0.5; thr = 0.12; }
          if (f.fish > 0 && (!s.cargo || s.cargo.kind === f.kind)) {
            s.cargo ??= { kind: f.kind, amount: 0 };
            const n = Math.min((this.passage ? 25 : f.kind === 'amber' ? 1.3 : 3) * DT, space(this, s, f.kind), f.fish);
            s.cargo.amount += n; f.fish -= n;
          }
        }
        break;
      }
      case 'hold': break;
    }

    if (thr > .05 && !s.grapple) {
      if (dist(s,s.way) > 6) Object.assign(s.way,{x:s.x,z:s.z,t:this.time});
      else if (this.time - s.way.t > 5) {
        s.way = {x:s.x,z:s.z,t:this.time,free:this.time+4,detour:this.detour(s,want)};
        s.pathAt = -99;
      }
    } else s.way.t = this.time;
    const jammed = s.way.free > this.time, berthing = !!s.berth && dist(s, s.berth.b.from) < 60;
    const bypass = jammed && s.way.detour && thr > 0 && dist(s,s.way.detour) > 5;
    if (bypass) want = angTo(s,s.way.detour!);
    if (thr > 0) {
      let ax = 0, az = 0;
      const fx0 = Math.sin(want), fz0 = Math.cos(want), pace = Math.max(s.speed, c.speed * thr * 0.55);
      for (const o of this.ships) {
        if (o === s || !o.alive || o.id === ignore) continue;
        const dx = s.x - o.x, dz = s.z - o.z, d = Math.hypot(dx, dz), R = (c.length + o.cls.length) * 0.72;
        if (d > 3*R) continue;
        const friendly = o.faction === s.faction;
        const docking = berthing && o.berth && o.berth.stage > 0;
        if (jammed && (bypass || !friendly || d > R)) continue;
        // Predict closest approach on the planned course, before the bows meet.
        if (friendly && dx * fx0 + dz * fz0 < 0) {
          const vx = fx0 * pace - Math.sin(o.h) * o.speed, vz = fz0 * pace - Math.cos(o.h) * o.speed;
          const eta = -(dx * vx + dz * vz) / Math.max(1, vx * vx + vz * vz);
          const miss = Math.hypot(dx + vx * eta, dz + vz * eta);
          const clearance = R * (berthing ? .45 : .64);
          const alignment = Math.cos(want-o.h);
          if (eta > 0 && eta < 4 && miss < clearance && o.speed > 1 && Math.abs(alignment) < 0.65 && !docking) {
            if (s.id < o.id) continue;
            thr = Math.min(thr, 0.16);
          }
          if (eta > 0 && eta < 3.6 && miss < clearance) {
            const cross = (dx + vx * eta) * fz0 - (dz + vz * eta) * fx0;
            // Hold a passing side until clear instead of reversing with small changes in bearing.
            const held = s.passing && s.passing.until > this.time ? s.passing : undefined;
            const turn = held?.ship === o.id ? held.side : cross < -1 ? -1 : 1;
            const side = turn * (1 - miss / clearance) * Math.min(alignment < -.7 ? 1 : 1.6, (3.6 - eta) * 1.1);
            if (!this.map.isBlocked(s.x + (fx0 + fz0 * turn) * 9, s.z + (fz0 - fx0 * turn) * 9)) {
              if (!held && !berthing) s.passing = {ship:o.id,side:turn,until:this.time+2};
              ax += fz0 * side; az -= fx0 * side;
            }
            if (eta < 2 && (o.speed < 1 || alignment > 0.7 || s.id > o.id))
              thr = Math.min(thr, 0.35 + 0.5 * miss / clearance);
          }
        }
        if (d < R && d > 0.01) {
          const w = (1 - d / R) ** 1.3 * (docking ? .45 : berthing ? .9 : 2.4);
          ax += (dx / d) * w; az += (dz / d) * w;
          if (friendly && dx * Math.sin(s.h) + dz * Math.cos(s.h) < 0) {
            const gap = this.hullGap(s,s.h,c.length,o,o.h,o.cls.length);
            const closing = gap.ox*Math.sin(s.h) + gap.oz*Math.cos(s.h);
            if (closing > 0 && (s.id > o.id || o.speed < 1 || docking))
              thr = Math.min(thr,clamp((gap.best-.5)/(c.speed*.7),.08,1));
          }
        }
      }
      const look = Math.min(11, dist(s, s.path[0] ?? s) * 0.8), fx = s.x + Math.sin(s.h) * look, fz = s.z + Math.cos(s.h) * look;
      if (!jammed && look > 2 && this.map.isBlocked(fx, fz) && helm.k !== 'steer' && !(s.berth && dist(s, s.berth.b.from) < 30)) {
        const L = this.map.isBlocked(s.x + Math.sin(s.h + 0.8) * look, s.z + Math.cos(s.h + 0.8) * look);
        const a = s.h + (L ? -1.5 : 1.5); ax += Math.sin(a) * 0.8; az += Math.cos(a) * 0.8;
      }
      if (ax || az) {
        want = Math.atan2(Math.sin(want) + ax, Math.cos(want) + az);
      }
    }

    const engagedMelee = s.grapple || this.isGrappled(s);
    const wind = 1 + 0.24 * this.wind.strength * Math.cos(wrap(s.h - this.wind.dir));
    const realm = this.realms[s.faction];
    let max = c.speed * this.speedFactor(s.faction) * (realm.until.wind > this.time ? 1.35 : 1) * wind * (0.55 + 0.45 * (s.hull / s.maxHull)) * (0.65 + 0.35 * Math.min(1, (s.crew / s.maxCrew) * 2.5));
    if (this.passage) max = this.passage.speed(s, s.h);
    if (s.sprint?.v && s.stamina > 0.15) s.sprinting = true;
    if (s.sprinting) { s.stamina -= DT * 0.16; if (s.stamina <= 0 || thr < 0.5) { s.stamina = Math.max(0, s.stamina); s.sprinting = false; } else max *= sprintBoost(s.role); }
    else s.stamina = Math.min(1, s.stamina + DT * 0.05);
    max = Math.min(max, s.speedCap * this.speedFactor(s.faction));
    if (helm.k === 'move' && s.orders.length === 1 && s.orders[0].k === 'move') {
      const room = Math.max(0, dist(s, helm) - helm.arrive);
      max = Math.min(max, Math.sqrt(2 * c.accel * room));
    }
    const err = wrap(want - s.h);
    // Pivot under oars rather than orbit a waypoint or push the bow into a quay.
    const turning = thr > 0 && Math.abs(err) > 0.7 && helm.k !== 'steer';
    if (turning) thr *= clamp((1.42 - Math.abs(err)) / 0.72, 0, 1);
    if (engagedMelee) thr = 0;
    s.throttle = thr;
    const target = max * thr;
    const acceleration = s.sprinting ? Math.min(c.accel*2,CLASSES.scout.accel) : c.accel;
    s.speed += clamp(target - s.speed, -c.accel * 1.3 * DT, acceleration * DT);
    if (engagedMelee) s.speed *= 0.9;
    const rate = turning ? c.turn : c.turn * (0.4 + 0.6 * clamp(s.speed / (c.speed * 0.5), 0, 1)) * (thr > 0 ? 1 : 0.15);
    // Avoidance can switch sides on consecutive ticks in a queue. Ease the helm through neutral.
    const turn = clamp(err * 1.8, -rate, rate);
    if (helm.k === 'fish' || helm.k === 'dock' || helm.k === 'move' || helm.k === 'keep') {
      const previous = s.turnRate ?? 0, change = c.turn * DT * 5;
      s.turnRate = previous + clamp(turn - previous, -change, change);
    } else s.turnRate = undefined;
    if (!s.grapple) s.h = wrap(s.h + (s.turnRate ?? turn) * DT);
    const nx = s.x + Math.sin(s.h) * s.speed * DT, nz = s.z + Math.cos(s.h) * s.speed * DT;
    if (this.passage && deepHull(s) && shallow(nx, nz)) { s.speed = 0; s.pathAt = -99; }
    else if (!this.map.isBlocked(nx, nz)) { s.x = nx; s.z = nz; s.stuck = Math.max(0, s.stuck - DT); }
    else if (!this.map.isBlocked(nx, s.z)) { s.x = nx; s.speed *= 0.97; }
    else if (!this.map.isBlocked(s.x, nz)) { s.z = nz; s.speed *= 0.97; }
    else {
      s.speed *= 0.9; s.stuck += DT;
      const o = this.map.nearestOpen(s), d = dist(s, o) || 1;
      s.x += ((o.x - s.x) / d) * 3 * DT; s.z += ((o.z - s.z) / d) * 3 * DT;
      if (s.stuck > 1.5) { s.pathAt = -99; s.stuck = 0; }
    }

    // Bow and stern both keep clear of stonework.
    for (const u of [0.42, 0, -0.42]) { const o = this.map.inside(s.x + Math.sin(s.h) * c.length * u, s.z + Math.cos(s.h) * c.length * u, 2.6); if (o) { const d = Math.hypot(o.x, o.z), k = Math.min(d, 24 * DT) / d; s.x += o.x * k; s.z += o.z * k; s.speed *= 0.96; } }
    this.after(s);
  }
  private after(s: Ship) {
    if (s.ramCooldown > 0) s.ramCooldown -= DT;
    if (s.burning > 0) {
      s.burning -= DT;
      this.damage(s, 3.4 * DT, 0.12 * DT, s.lastHitBy, true);
      if (s.alive && this.tick % 20 === s.id % 20) for (const o of this.ships)
        if (o.alive && o !== s && o.burning <= 0 && dist(o, s) < 13 && this.rng.next() < 0.13) o.burning = 5;
    }
    if (s.alive) { this.fire(s); this.moor(s); }
  }

  private lead(s: Ship, t: Ship): Vec {
    const d = dist(s, t), k = clamp(d / Math.max(6, s.cls.speed), 0, 3.5);
    const p = { x: t.x + Math.sin(t.h) * t.speed * k, z: t.z + Math.cos(t.h) * t.speed * k };
    return this.map.isBlocked(p.x, p.z) ? t : p;
  }

  /** Aim at the first point on the target's course we can reach, not its wake. */
  private ramIntercept(s: Ship, t: Ship): Vec {
    const dx = t.x-s.x, dz = t.z-s.z, vx = Math.sin(t.h)*t.speed, vz = Math.cos(t.h)*t.speed;
    const speed = s.cls.speed * this.speedFactor(s.faction) * (s.stamina > .25 ? sprintBoost(s.role) : 1);
    const range2 = dx*dx + dz*dz, approach = -(dx*vx + dz*vz);
    const disc = approach*approach + range2*(speed*speed - t.speed*t.speed);
    if (disc < 0 || approach + Math.sqrt(disc) <= 0) return t;
    const seconds = Math.min(3.5,range2 / (approach + Math.sqrt(disc)));
    const p = {x:t.x+vx*seconds,z:t.z+vz*seconds};
    return this.map.isBlocked(p.x,p.z) ? t : p;
  }

  /** How hard each hand fights: training, experience, a sound ship underfoot and any war cry. */
  valour(s: Ship) { return s.cls.boarding * (1 + 0.1 * Math.min(5, s.kills)) * (0.7 + 0.3 * (s.hull / s.maxHull)) * (this.realms[s.faction].until.fury > this.time ? 1.4 : 1); }
  /** The chance of taking a ship by boarding it now. */
  strength(s: Ship) {
    if (s.marines !== undefined) return s.marines * s.crew / s.maxCrew * (1 + 0.1 * Math.min(5, s.kills));
    return this.valour(s) * s.crew;
  }
  boardOdds(s: Ship, t: Ship) {
    const a = this.strength(s), d = this.strength(t);
    return t.role === 'monster' || civil(s.role) || !a ? 0 : clamp((2 * a - d) / (a + d), 0, 1);
  }
  /** Share of the target's full hull that a ram at full sprint would take, from where the ship lies now. */
  ramPower(s: Ship, t: Ship) {
    const flank = Math.abs(Math.sin(wrap(t.h - angTo(s,t))));
    const speed = s.cls.speed * this.speedFactor(s.faction) * sprintBoost(s.role);
    return Math.min(1,speed*s.cls.ram*(.55+.75*flank)*5*(1+this.realms[s.faction].craft.ram*.22)/t.maxHull);
  }

  isGrappled(s: Ship) { return this.ships.some((o) => o.alive && o.grapple === s.id); }
  private grab(s: Ship, t: Ship) {
    s.grapple = t.id; s.luck = this.rng.next();
    this.emit({ k: 'grapple', x: (s.x + t.x) / 2, z: (s.z + t.z) / 2, ship: s.id, target: t.id });
  }
  private release(s: Ship) { s.grapple = 0; s.boardProgress = 0; }

  private melee(s: Ship, t: Ship) {
    const side = (s.x - t.x) * Math.cos(t.h) - (s.z - t.z) * Math.sin(t.h) > 0 ? 1 : -1;
    const gap = 6.2 + (s.cls.length + t.cls.length) * 0.03;
    const gx = t.x + Math.cos(t.h) * gap * side, gz = t.z - Math.sin(t.h) * gap * side;
    if (!this.map.isBlocked(gx, gz)) { s.x = lerp(s.x, gx, 0.06); s.z = lerp(s.z, gz, 0.06); }
    const par = Math.abs(wrap(t.h - s.h)) > Math.PI / 2 ? t.h + Math.PI : t.h;
    s.h = wrap(s.h + wrap(par - s.h) * 0.06);
    s.boardProgress = Math.min(1, s.boardProgress + DT / 4);
    if (s.boardProgress < 1) return;
    if (s.luck < this.boardOdds(s, t)) this.capture(t, s);
    else {
      this.release(s); s.crew = 1; s.marines = 0; s.helm = null; s.orders = [];
      this.damage(s, Math.min(s.hull * 0.65, s.maxHull * 0.4), 0, t.id);
      if (s.faction === 1) this.emit({ k: 'message', text: `${s.name} repelled. Repair at a pier before boarding again.`, tone: 'bad' });
    }
  }

  private capture(t: Ship, by: Ship) {
    const from = t.faction, n = Math.max(3, Math.min(by.crew * 0.4, t.maxCrew * 0.5));
    by.crew = Math.max(2, by.crew - n);
    delete t.shieldUntil;
    delete t.unloadAt;
    t.crew = n; t.faction = by.faction; t.orders = [{ k: 'hold' }]; t.helm = t.guns = null;
    t.speed = 0; t.sprinting = false; t.refit = null; t.aimCrew = false; t.firePolicy = 'silent'; t.marines = 0; t.speedCap = Infinity; t.mem = {};
    t.post = { x: t.x, z: t.z }; t.pathAt = -99; t.path = [];
    for (const s of this.ships) if (s.grapple === t.id || s === t) this.release(s);
    by.kills++;
    this.realms[by.faction].captured++; this.realms[from].lost++;
    this.emit({ k: 'captured', ship: t.id, from, to: t.faction, x: t.x, z: t.z, name: t.name });
  }

  damage(s: Ship, hull: number, crew: number, by: number, quiet = false) {
    if (!s.alive) return;
    hull *= 1 - this.realms[s.faction].craft.armour * 0.11;
    s.hull -= hull; s.crew = Math.max(1, s.crew - crew);
    if (!quiet) { s.lastHitAt = this.time; s.lastHitBy = by; this.emit({ k: 'hit', ship: s.id, by }); }
    if (s.hull > 0) return;
    s.hull = 0; s.alive = false; s.sinkAt = this.time; s.grapple = 0;
    const killer = this.byId.get(by);
    if (killer && killer.faction !== s.faction) { killer.kills++; this.realms[killer.faction].sunk++; }
    this.realms[s.faction].lost++;
    const value = this.passage ? standardFit(s.role)?.amber ?? 0 : s.cls.amber;
    const amount = Math.round(value * 0.25 + (s.cargo?.amount ?? 0) * 0.5);
    if (amount) this.dropTreasure(s, amount, this.time + 90);
    this.emit({ k: 'sunk', ship: s.id, x: s.x, z: s.z, faction: s.faction, name: s.name, by });
  }

  private pickTarget(s: Ship, w: WeaponDef): Ship | undefined {
    let best: Ship | undefined, score = Infinity;
    for (const o of this.ships) {
      if (!o.alive || !this.hostile(s.faction, o.faction)) continue;
      if (s.firePolicy === 'return' && (o.id !== s.lastHitBy || this.time - s.lastHitAt > 10)) continue;
      const d = dist(s, o);
      if (d > w.range || d < w.min || !this.sees(s.faction, o)) continue;
      if (this.ships.some((a) => a.alive && a.grapple === o.id && a.faction === s.faction)) continue;
      const v = d * (0.6 + 0.4 * (o.hull / o.maxHull)) + (civil(o.role) ? 15 : 0);
      if (v < score) { score = v; best = o; }
    }
    return best;
  }

  private fire(s: Ship) {
    const guns = s.guns?.v ?? FREE;
    const special: Ammo = s.ammoClaim?.v ?? 'stone', realm = this.realms[s.faction];
    const unlocked = special === 'fire' ? realm.learned.fire : realm.craft.siegecraft;
    s.ammo = unlocked && realm.until.fire <= this.time ? special : 'stone';
    const vet = 1 + Math.min(5, s.kills) * 0.05;
    let rate = vet * (0.5 + 0.5 * Math.min(1, (s.crew / s.maxCrew) * 1.6));
    if (s.role !== 'flagship' && this.ships.some((o) => o.alive && o.role === 'flagship' && o.faction === s.faction && dist(o, s) < 75)) rate *= 1.18;
    if (this.realms[s.faction].until.fury > this.time) rate *= 1.45;
    this.arms(s).forEach((w, i) => {
      s.reload[i] -= DT * rate;
      if (s.reload[i] > 0 || guns.k === 'ceasefire' || s.grapple) return;
      let t: Ship | undefined;
      if (guns.k === 'free' && (s.firePolicy === 'silent' || s.helm?.v.k === 'board')) return;
      if (guns.k === 'target') { t = this.get(guns.id); if (t && (!this.hostile(s.faction, t.faction) || this.ships.some((a) => a.alive && a.faction === s.faction && a.grapple === t!.id))) return; if (t) { const d = dist(s, t); if (d > w.range || d < w.min || !this.sees(s.faction, t)) t = undefined; } }
      const heavy = w.kind === 'stone' || w.kind === 'bolt' || w.kind === 'flame';
      const h = guns.k === 'harbour' ? this.harbours[guns.id] : null;
      if (h && heavy && guns.k === 'harbour' && guns.fort !== undefined) {
        const fort = this.enemyFort(h,guns.fort,s.faction);
        if (!fort?.hp) return;
        const d = dist(s,fort.p);
        if (d < w.min || d > w.range + ROOM.tower) return;
        // At the limit of range the near wall is reachable before the tower centre.
        const k = d > w.range ? w.range/d : 1;
        this.shoot(s,w,i,{ x:lerp(s.x,fort.p.x,k), z:lerp(s.z,fort.p.z,k) },0,h,fort.p.id);
        return;
      }
      if (h && heavy && dist(s, h) >= w.min && h.faction !== s.faction && h.hp > 0 && dist(s, h) < w.range + 12) return this.shoot(s, w, i, h, 0,h);
      if (!t && guns.k === 'target') return;
      t ??= this.pickTarget(s, w);
      if (t && s.aimCrew && w.kind === 'stone') return;
      if (!t) {
        if (heavy && s.faction !== 1) for (const q of this.harbours) if (this.hostile(s.faction, q.faction) && q.hp > 0 && dist(s, q) < w.range && this.realms[s.faction].explored.length) return this.shoot(s, w, i, q, 0,q);
        return;
      }
      if (w.kind === 'flame') {
        if (Math.abs(wrap(angTo(s, t) - s.h)) > 0.95) return;
        s.reload[i] = w.reload;
        this.damage(t, w.hull, w.crew, s.id);
        t.burning = Math.min(10, Math.max(t.burning, 1.5) + 0.35);
        this.emit({ k: 'shot', x: s.x, z: s.z, kind: 'flame', faction: s.faction, h: s.h, tx: t.x, tz: t.z });
        return;
      }
      if (w.kind === 'slam') {
        s.reload[i] = w.reload; s.mem.struck = this.time;
        this.damage(t, w.hull, w.crew, s.id);
        this.emit({ k: 'shot', x: s.x, z: s.z, kind: 'slam', faction: s.faction, h: s.h, tx: t.x, tz: t.z });
        return;
      }
      const flight = dist(s, t) / w.speed;
      this.shoot(s, s.aimCrew ? { ...w, hull: w.hull * 0.15, crew: w.crew * 2 } : w, i, { x: t.x + Math.sin(t.h) * t.speed * flight, z: t.z + Math.cos(t.h) * t.speed * flight }, t.id);
    });
  }

  private shoot(s: Ship, w: WeaponDef, i: number, at: Vec, target: number, harbour?: Harbour, fort?: number) {
    s.reload[i] = w.reload * this.rng.range(0.9, 1.1);
    const kind = w.kind === 'stone' && s.ammo !== 'stone' ? s.ammo : (w.kind as Projectile['kind']);
    if (w.kind === 'flame' && harbour) { this.damageWalls(harbour,w.hull,0,fort); this.emit({ k: 'shot', x: s.x, z: s.z, kind: 'flame', faction: s.faction, h: s.h, tx: at.x, tz: at.z }); return; }
    const d = dist(s, at), sp = w.spread * d * (1 - Math.min(5, s.kills) * 0.06);
    const x1 = at.x + this.rng.range(-sp, sp), z1 = at.z + this.rng.range(-sp, sp);
    this.launch(s, kind, s.faction, s.id, 3.5, x1, z1, w, target, 1,fort);
  }
  impactMultiplier(f: FactionId, kind: WeaponDef['kind'] | Projectile['kind']) {
    return kind === 'stone' && this.realms[f].until.fire > this.time ? 1.5 : 1;
  }
  private launch(o: Vec, kind: Projectile['kind'], faction: FactionId, from: number, y0: number, x1: number, z1: number, w: WeaponDef, target: number, mul: number, fort?: number) {
    const d = Math.hypot(x1 - o.x, z1 - o.z);
    const boost = this.impactMultiplier(faction,kind);
    this.projectiles.push({
      id: this.nextId++, kind, flaming:boost > 1, faction, from, x0: o.x, y0, z0: o.z, x1, z1, t: 0, dur: Math.max(0.15, d / w.speed),
      apex: kind === 'bolt' ? d * 0.03 : kind === 'arrows' ? d * 0.16 : d * 0.24, hull: w.hull * boost, crew: w.crew, splash: w.splash, volley: w.volley, target, mul, fort,
    });
    this.emit({ k: 'shot', x: o.x, z: o.z, kind, faction, h: angTo(o, { x: x1, z: z1 }), tx: x1, tz: z1 });
  }

  private damageWalls(h: Harbour, damage: number, crew: number, id?: number) {
    const fort = id === undefined ? undefined : this.fortStats(h,id);
    if (id !== undefined && !fort?.hp) return;
    this.hitHarbour(h);
    if (h === this.passage?.fort && this.passage.armed) return this.passage.hit(damage);
    if (fort) {
      damage = Math.min(damage,fort.hp);
      fort.p.fortHp = fort.hp - damage;
    }
    const before = h.hp;
    h.hp = Math.max(0,h.hp-damage);
    h.garrison = Math.max(2,h.garrison-crew*.4);
    if ((h.hp <= h.maxHp*TOWER_DOWN || (fort && forts(h).every(p => p.fortHp === 0))) && before > h.maxHp*TOWER_DOWN) {
      h.hp = 0;
      this.emit({ k:'towerDown', harbour:h.id });
    }
  }

  private stepProjectiles() {
    let n = 0;
    for (const p of this.projectiles) {
      p.t += DT;
      if (p.t < p.dur) { this.projectiles[n++] = p; continue; }
      let hit = false;
      const at = { x: p.x1, z: p.z1 };
      for (const s of this.ships) {
        if (!s.alive || (p.faction ? !this.hostile(p.faction, s.faction) : false)) continue;
        const along = clamp((at.x - s.x) * Math.sin(s.h) + (at.z - s.z) * Math.cos(s.h), -s.cls.length * 0.45, s.cls.length * 0.45);
        const d = Math.hypot(at.x - s.x - Math.sin(s.h) * along, at.z - s.z - Math.cos(s.h) * along);
        if (d > p.splash) continue;
        hit = true;
        if ((s.shieldUntil ?? 0) > this.time) {
          if (p.kind === 'arrows' || p.kind === 'bolt') break;
          continue;
        }
        const k = (1 - 0.6 * (d / p.splash)) * p.mul;
        const fire = p.kind === 'fire';
        this.damage(s, p.hull * k * (fire ? 0.45 : p.kind === 'lime' ? 0.3 : 1), p.crew * k * (p.kind === 'lime' ? 5 : 1), p.from);
        if (fire || p.flaming) s.burning = Math.min(12, s.burning + 5.5 * k);
        if (p.kind === 'arrows' || p.kind === 'bolt') break;
      }
      if (!hit && p.from > 0) for (const h of this.harbours) {
        if (h.faction === p.faction || h.hp <= 0) continue;
        const aim = p.fort === undefined ? h : h.plots.find(q => q.id === p.fort);
        if (!aim || dist(at,aim) >= (p.fort === undefined ? 14 : 9)) continue;
        hit = true;
        if ((aim.shieldUntil ?? 0) > this.time) break;
        // General bombardment hits the wall facing the attacker, not every tower.
        if (p.fort === undefined && h.tower) {
          const origin = { x:p.x0, z:p.z0 };
          const wall = forts(h).filter(t => t.fortHp !== 0).sort((a,b) => dist(a,origin)-dist(b,origin))[0];
          if ((wall?.shieldUntil ?? 0) > this.time) break;
        }
        this.damageWalls(h,p.hull * (p.kind === 'fire' ? .8 : 1),p.crew,p.fort);
        break;
      }
      this.emit({ k: 'impact', x: p.x1, z: p.z1, kind: p.kind, hit, power: p.hull });
    }
    this.projectiles.length = n;
  }

  private hullGap(a: Vec, heading: number, length: number, b: Vec, otherHeading: number, otherLength: number) {
    let best = 99, ox = 0, oz = 0;
    for (const u of [-0.32, 0, 0.32]) for (const v of [-0.32, 0, 0.32]) {
      const qx = b.x + Math.sin(otherHeading) * otherLength * v - a.x - Math.sin(heading) * length * u;
      const qz = b.z + Math.cos(otherHeading) * otherLength * v - a.z - Math.cos(heading) * length * u;
      const d = Math.hypot(qx, qz) - (length + otherLength) * 0.15;
      if (d < best) { best = d; ox = qx; oz = qz; }
    }
    return { best, ox, oz };
  }
  private collide() {
    const S = this.ships;
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
      const a = S[i], b = S[j];
      if (!a.alive || !b.alive || a.grapple === b.id || b.grapple === a.id) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      if (Math.abs(dx) > 26 || Math.abs(dz) > 26) continue;
      const { best, ox, oz } = this.hullGap(a, a.h, a.cls.length, b, b.h, b.cls.length);
      if (a.faction === b.faction) {
        if (best < .9) this.separate(a,b,best,ox,oz);
        continue;
      }
      if (best >= 0) continue;
      if (this.hostile(a.faction, b.faction)) { this.tryRam(a, b); this.tryRam(b, a); }
      const m = Math.hypot(ox, oz) || 1;
      const push = -best * .35;
      const fixed = (s: Ship) => !!s.berth?.stage;
      const ma = fixed(a) && !fixed(b) ? 1 : fixed(b) && !fixed(a) ? 0 : a.maxHull / (a.maxHull + b.maxHull);
      const shove = (s: Ship, x: number, z: number) => { if (!(s.berth && s.berth.stage) && s.way.free <= this.time && !this.map.isBlocked(s.x + x, s.z + z)) { s.x += x; s.z += z; } };
      shove(a, (-ox / m) * push * (1 - ma) * 2, (-oz / m) * push * (1 - ma) * 2);
      shove(b, (ox / m) * push * ma * 2, (oz / m) * push * ma * 2);
      a.speed *= 0.985; b.speed *= 0.985;
    }
  }

  /** Keep the motion along the other hull, removing only motion into it. */
  private separate(a: Ship, b: Ship, gap: number, ox: number, oz: number) {
    const d = Math.hypot(ox,oz);
    const nx = d ? ox/d : Math.cos(a.h), nz = d ? oz/d : -Math.sin(a.h);
    const closing = (s: Ship) => Math.sin(s.h)*nx + Math.cos(s.h)*nz;
    const anchored = (s: Ship) => !!s.berth?.stage || (!s.throttle && Math.abs(s.speed) < .1);
    const share = anchored(a) !== anchored(b) ? (anchored(a) ? 0 : 1) : .5;
    const slide = (s: Ship, fraction: number, sign: number) => {
      if (!fraction || s.berth?.stage) return;
      const step = Math.min((.9-gap)*fraction, Math.max(4,Math.abs(s.speed))*DT);
      const x = s.x + sign*nx*step, z = s.z + sign*nz*step;
      if (!this.map.isBlocked(x,z) && !(this.passage && deepHull(s) && shallow(x,z))) {
        s.x = x; s.z = z;
      }
      const into = Math.max(0,-sign*closing(s));
      s.speed *= 1 - .35*into*into;
    };
    slide(a,share,-1);
    slide(b,1-share,1);
  }

  private tryRam(a: Ship, b: Ship) {
    if (a.helm?.v.k !== 'ram' || a.helm.v.target !== b.id) return;
    if (!a.alive || !b.alive || a.cls.ram <= 0 || a.ramCooldown > 0) return;
    const bow = Math.abs(wrap(angTo(a, b) - a.h));
    if (bow > 0.75) return;
    const closing = a.speed - b.speed * Math.cos(wrap(b.h - a.h));
    if (closing < 6) return;
    const flank = Math.abs(Math.sin(wrap(b.h - a.h)));
    const power = closing * a.cls.ram * (0.55 + 0.75 * flank) * 5 * (1 + this.realms[a.faction].craft.ram * 0.22);
    if (a.orders[0]?.k === 'ram') { a.orders.shift(); a.helm = null; a.ramRun = 0; }
    a.ramCooldown = 5; a.speed = -5; a.sprinting = false;
    b.x += Math.sin(a.h) * 0.8; b.z += Math.cos(a.h) * 0.8;
    this.emit({ k: 'ram', x: (a.x * 0.4 + b.x * 0.6), z: (a.z * 0.4 + b.z * 0.6), power, ship: a.id, target: b.id });
    this.damage(b, power, power * 0.04, a.id);
    this.damage(a, power * 0.1, 0, b.id, true);
  }

  private moor(s: Ship) {
    const q = s.berth; s.docked = !!q && q.stage === 2;
    if (s.docked) {
      const h = this.harbours[q!.b.harbour], calm = this.time - s.lastHitAt > 4 ? 1 : 0.3;
      if (!h.outpost && h.faction === s.faction && !this.hostileNear(h)) {
        s.hull = Math.min(s.maxHull, s.hull + (7 + s.maxHull * 0.026) * (1 + h.yard * 0.2) * DT * calm);
        s.crew = Math.min(s.maxCrew, s.crew + 2.4 * DT * calm);
        s.burning = Math.max(0, s.burning - 3 * DT);
        if (!this.passage && s.marines === 0 && s.crew >= s.maxCrew && !civil(s.role)) delete s.marines;
        if (s.refit && (s.refit.t -= DT) <= 0) { s.gear = s.refit.gear; s.refit = null; this.emit({ k: 'fitted', ship: s.id, what: s.gear, faction: s.faction, x: s.x, z: s.z }); }
      }
      const job = s.orders[0];
      if (job?.k === 'dock' && job.unload && job.harbour === h.id && !s.grain && dockedAt(this,s) === h) {
        if (!this.canUnloadAt(s,h)) return;
        if (s.cargo?.kind === 'trade') this.sellGoods(s,h);
        for (const kind of supplies) {
          const amount = transfer(this,s,h,kind,false,Number.MAX_SAFE_INTEGER);
          if (amount && kind !== 'shot') this.emit({ k:'delivered', ship:s.id, amount, what:kind, faction:s.faction, x:s.x, z:s.z });
        }
        if (s.freight?.shot && s.faction === 1) this.emit({ k:'message', text:`${h.name} magazine full. ${s.freight.shot} shots still aboard.` });
        s.orders.shift();
        if (!s.orders.length) s.orders.push({ k:'hold' });
      } else if (!s.grain && civil(s.role) && this.time - q!.t > 2 && s.helm?.v.k === 'dock' && job?.k !== 'dock') {
        if (this.cyclades?.supplyPort(s)) {
          if (this.cyclades.supplyPort(s) === h && s.cargo?.kind === 'trade' && s.tradeFrom !== h.id) this.sellGoods(s,h);
          this.cyclades.service(s,h);
        } else if (!h.outpost) this.unload(s, h);
      }
    }
    if (s.helm?.v.k === 'assault' && s.helm.v.fort === undefined) { const h = this.harbours[s.helm.v.harbour]; if (h.faction !== s.faction && dist(s, this.landing(h, 2)) <= DOCK_RANGE && h.hp <= h.maxHp * TOWER_DOWN) this.storm(s, h); }
  }
  private hostileNear(h: Harbour) { return this.time - h.lastHitAt < 3; }

  private unload(s: Ship, h: Harbour) {
    const good = s.cargo?.kind;
    if (s.cargo && good !== 'trade' && good && h.faction === s.faction) {
      // The hold empties a basket at a time.
      const r = this.stock(h);
      const n = Math.min(s.cargo.amount, (this.passage ? 40 : UNLOAD) * DT); s.cargo.amount -= n; r[good] += n; s.mem.landed = Number(s.mem.landed ?? 0) + n;
      if (s.cargo.amount > 1) return;
      const total = Number(s.mem.landed) + s.cargo.amount;
      r[good] += s.cargo.amount;
      this.emit({ k: 'delivered', ship: s.id, amount: +total.toFixed(6), what: good, faction: s.faction, x: s.x, z: s.z });
      s.cargo = null; delete s.mem.landed;
    }
    if (s.role === 'boat' || this.passage || s.freight) return;
    if (s.helm?.v.k !== 'dock' || (s.faction === 1 && s.orders[0]?.k !== 'trade' && s.helm.by !== 'Merchant Routine')) return;
    if (s.cargo?.kind === 'trade' && s.tradeFrom !== h.id) this.sellGoods(s,h);
    if (!s.cargo && this.time - s.berth!.t > 5) { s.cargo = { kind: 'trade', amount: 1 }; s.tradeFrom = h.id; }
  }

  private sellGoods(s: Ship, h: Harbour) {
    const r = this.realms[s.faction], from = this.harbours[s.tradeFrom];
    if (!from || from === h) {
      if (s.faction === 1) this.emit({ k:'message', text:'Trade goods still aboard. Sell at a different port to earn amber.' });
      return;
    }
    s.cargo = null;
    const n = Math.round(dist(h, from) * 0.24 * (h.faction === 0 ? 1.3 : 1) * (1 + this.has(s.faction, 'market') * 0.12) + 10);
    (h.stores ?? r).amber += n; r.earned += n;
    this.emit({ k: 'delivered', ship: s.id, amount: n, what: 'amber', faction: s.faction, x: s.x, z: s.z });
  }

  private hitHarbour(h: Harbour) {
    if (h.lastHitAt !== this.time) this.emit({ k: 'harbourHit', harbour: h.id, faction: h.faction });
    h.lastHitAt = this.time;
  }

  private storm(s: Ship, h: Harbour) {
    const k = 0.03 * DT;
    h.garrison -= s.crew * s.cls.boarding * k * this.rng.range(0.5, 1.5);
    s.crew -= Math.max(0, h.garrison) * k * 1.1 * this.rng.range(0.5, 1.5);
    this.hitHarbour(h); s.lastHitAt = this.time;
    if (s.crew < 2) { s.crew = 2; s.helm = null; }
    if (h.garrison > 0) return;
    const from = h.faction;
    delete h.shieldUntil;
    for (const p of forts(h)) { delete p.fortHp; delete p.shieldUntil; }
    h.faction = s.faction; h.garrison = Math.min(15, s.crew * 0.35); s.crew = Math.max(2, s.crew * 0.65); h.hp = h.maxHp * 0.3; h.queue = []; if (h.works) h.plots = h.plots.filter((q) => q !== h.works!.plot); h.works = null; h.rally = null;
    this.realms[s.faction].amber += 120;
    this.emit({ k: 'harbour', harbour: h.id, from, to: h.faction, name: h.name });
  }

  enemyFort(h: Harbour, id: number, attacker: FactionId = 1) {
    if (h.faction !== attacker) return this.fortStats(h,id);
  }
  private fortStats(h: Harbour, id: number) {
    const towers = forts(h), index = towers.findIndex(p => p.id === id);
    if (index < 0) return;
    const p = towers[index], name = `${h.name}${towers.length > 1 ? ` · Fort ${index+1}` : ''}`;
    if (h === this.passage?.fort) {
      const mounts = this.passage.mounts.filter(m => m.hp > 0);
      return { p, name, hp: mounts.reduce((n,m) => n+m.hp,0), max: this.passage.mounts.reduce((n,m) => n+m.maxHp,0),
        power: mounts.reduce((n,m) => n+m.weapon.hull,0), range: Math.max(0,...mounts.map(m => m.weapon.range)) };
    }
    const max = h.maxHp / towers.length;
    const hp = h.hp <= h.maxHp*TOWER_DOWN ? 0 : Math.min(h.hp,p.fortHp ?? max);
    const active = towers.filter(t => t.fortHp !== 0).length;
    return { p, name, hp, max, power: hp && (!(h.outpost || h.faction === 2) || h.shot) ? 20 : 0, range: 84 + active * 8 };
  }

  private defend(h: Harbour, p: Plot) {
    const b = battery(p), preferred = priority(this,h,b);
    if (!preferred) delete b.focus;
    for (const m of b.mounts) {
      if (m.ready > this.time || !h.shot) continue;
      const gun = weapon(this,m.model,h.faction);
      let best: Ship | undefined, nearest = Infinity;
      for (const s of this.ships) {
        if (!s.alive || !this.hostile(h.faction,s.faction) || !this.sees(h.faction,s)) continue;
        const d = dist(s,p);
        if (d < gun.min || d > gun.range || (s !== preferred && d >= nearest)) continue;
        best = s; nearest = d;
        if (s === preferred) break;
      }
      if (!best) continue;
      m.ready = this.time + gun.reload;
      h.reload = gun.reload;
      h.shot--;
      if (!h.shot || h.shot === magazine(h) / 4) this.emit({ k:'alarm',
        text:`${h.name} · ${h.shot ? `${h.shot} shots left` : 'out of ammunition'}. Send supplies.`, x:p.x,z:p.z,fort:p.id });
      const flight = nearest / gun.speed;
      this.launch(p,gun.kind as Projectile['kind'],h.faction,-1-h.id,14,
        best.x + Math.sin(best.h)*best.speed*flight, best.z + Math.cos(best.h)*best.speed*flight,gun,best.id,1);
    }
  }

  private blocksLaunch(site: LaunchSite, role: Role, p: Vec, heading: number, length: number) {
    return dist(site,p) < 26 && this.hullGap(site,site.r,CLASSES[role].length,p,heading,length).best < 1;
  }
  private launchClear(site: LaunchSite, role: Role) {
    return !this.ships.some(s => {
      if (!s.alive) return false;
      const b = s.berth?.b;
      return dist(s,site) < (s.cls.length + CLASSES[role].length) / 2 + 2 ||
        (b && this.blocksLaunch(site,role,b,b.r,s.cls.length));
    });
  }
  private launchSite(h: Harbour, role: Role): LaunchSite | undefined {
    const way = slipway(h, role, CLASSES[role].length), open = { ...this.map.nearestOpen(way), r: way.r };
    if (dist(open, way) < 9 && this.launchClear(open, role)) return open;
    const berth = this.berths(h).find(b => fits(b, role) && this.launchClear(b, role));
    if (berth) return { x: berth.x, z: berth.z, r: berth.r, berth };
  }
  private stepHarbour(h: Harbour) {
    const r = this.realms[h.faction];
    const calm = this.time - h.lastHitAt;
    if (calm > (h.hp <= 0 ? 30 : 12)) {
      if (!h.tower || h.faction !== 1) {
        h.hp = Math.min(h.maxHp, h.hp + 5 * DT);
        const towers = forts(h);
        for (const p of towers) if (p.fortHp !== undefined) p.fortHp = Math.min(h.maxHp/towers.length,p.fortHp+5*DT/towers.length);
      }
      h.garrison = Math.min(h.maxGarrison, h.garrison + 0.5 * DT);
    }
    if (h.works && this.time - h.lastHitAt > 5 && (h.works.t -= DT) <= 0) this.raise(h);
    const q = h.queue[0];
    if (q) {
      const site = q.site;
      if (site && (site.berth ? !this.berths(h).some(b => b.key === site.berth!.key) : this.map.isBlocked(site.x, site.z))) delete q.site;
      q.site ??= this.launchSite(h, q.cls);
    }
    if (q && (q.t -= DT * (h.yard > 1 ? 1.3 : 1)) <= 0) {
      const site = q.site;
      if (!site || this.ships.some(s => s.alive && this.blocksLaunch(site,q.cls,s,s.h,s.cls.length))) {
        if (h.faction === 1 && this.tick % 600 === 0) this.emit({ k: 'message', text: `${h.name}: clear the launch lane or a berth.` });
        q.t = 0;
      }
      else {
        h.queue.shift();
        const s = this.spawn(q.cls, h.faction, site, site.r), slip = site.berth;
        if (slip) { s.x = s.px = slip.x; s.z = s.pz = slip.z; s.berth = { b: slip, stage: 2, t: this.time }; }
        r.built++;
        const out = h.rally ?? this.map.nearestOpen({ x: h.dock.x + Math.sin(h.dir) * 26 + this.rng.range(-22, 22), z: h.dock.z + Math.cos(h.dir) * 26 + this.rng.range(-22, 22) });
        if (h.rally || (h.faction !== 1 && !civil(s.role))) {
          s.post = { ...out };
          s.orders.push({ k: 'move', ...out });
        } else s.post = { x: s.x, z: s.z };
        this.emit({ k: 'built', ship: s.id, harbour: h.id, faction: h.faction });
      }
    }
    if (h === this.passage?.fort && h.faction === 2) {
      for (const mount of this.passage.mounts) {
        const gun = mount.weapon;
        if (mount.hp <= 0 || mount.ready > this.time) continue;
        const target = this.fleet(1).filter(s => this.sees(2, s) && dist(s, h) >= gun.min && dist(s, h) <= gun.range)
          .sort((a,b) => dist(a,h) - dist(b,h))[0];
        if (!target) continue;
        mount.ready = this.time + gun.reload;
        const flight = dist(target, h) / gun.speed;
        this.launch(h, gun.kind as Projectile['kind'], 2, -1-h.id, 14, target.x + Math.sin(target.h) * target.speed * flight,
          target.z + Math.cos(target.h) * target.speed * flight, gun, target.id, 1);
      }
      return;
    }
    h.reload -= DT;
    if (h.tower && h.faction === 1) {
      if (h.hp > h.maxHp * TOWER_DOWN) for (const p of forts(h)) if (p.fortHp !== 0) this.defend(h,p);
      return;
    }
    const limited = h.outpost || (h.tower && h.faction === 2);
    if (limited && !h.shot) return;
    // Even without a fortress, the militia at your main harbour keep a catapult.
    const towers = forts(h).filter(p => p.fortHp !== 0);
    const might = h.tower ? towers.length : h.hq ? .6 : 0; if (h.reload > 0 || !might || h.hp <= h.maxHp * TOWER_DOWN) return;
    let best: Ship | undefined, bd = 84 + might * 8;
    for (const s of this.ships) {
      if (!s.alive) continue;
      const angry = h.faction ? this.hostile(h.faction, s.faction) : (s.helm?.v.k === 'assault' && s.helm.v.harbour === h.id) || (s.guns?.v.k === 'harbour' && s.guns.v.id === h.id);
      if (!angry || (h.faction && !this.sees(h.faction, s))) continue;
      const d = dist(s, h);
      if (d < bd) { bd = d; best = s; }
    }
    if (!best) return;
    if (limited) {
      h.shot = (h.shot ?? 0) - 1;
      if (!h.shot && h.faction === 1) this.emit({ k: 'alarm', text: `${h.name} is out of ammunition. Send supplies.`, x: h.x, z: h.z });
    }
    h.reload = 5.2 / might;
    const w: WeaponDef = { kind: 'stone', range: 90, min: 0, reload: 5, hull: 20, crew: 1, speed: 40, splash: 7, spread: 0.05, volley: 1 };
    const fl = bd / w.speed, sp = bd * 0.05;
    const from = towers.sort((a, b) => dist(a, best!) - dist(b, best!))[0] ?? h;
    this.launch(from, 'stone', h.faction, -1 - h.id, 14, best.x + Math.sin(best.h) * best.speed * fl + this.rng.range(-sp, sp), best.z + Math.cos(best.h) * best.speed * fl + this.rng.range(-sp, sp), w, best.id, 1);
  }

  get treasureResource() { return 'amber' as const; }

  private dropTreasure(at: Vec, amount: number, until: number) {
    const p = this.map.nearestOpen(at);
    this.treasures.push({ id: this.nextId++, ...p, amount, until, chest: until === Infinity });
  }

  private stepBed(b: Shoal) {
    const rng = this.resources;
    if (b.fish <= 0) {
      b.returnsAt ??= this.time + (b.kind === 'fish' ? rng.range(150,240) : rng.range(300,540));
      if (this.time < b.returnsAt) return;
      b.fish = Math.ceil(b.capacity * rng.range(.4,1));
      delete b.returnsAt;
    }
    if (b.kind !== 'fish') return;
    if (!b.destination || dist(b,b.destination) < .25 || !this.map.clear(b,b.destination)) {
      b.destination = undefined;
      for (let i=0; i<12; i++) {
        const angle = rng.range(0,2*Math.PI), radius = rng.range(10,24);
        const p = { x:b.origin.x+Math.cos(angle)*radius, z:b.origin.z+Math.sin(angle)*radius };
        if (dist(b,p) > 8 && this.map.clear(b,p)) { b.destination = p; break; }
      }
    }
    if (!b.destination) return;
    const pace = .85 * DT * 4 / dist(b,b.destination);
    b.x = lerp(b.x,b.destination.x,pace);
    b.z = lerp(b.z,b.destination.z,pace);
  }

  private stepLoot() {
    if (this.tick % 4) return;
    for (const b of this.shoals) this.stepBed(b);
    this.treasures = this.treasures.filter((t) => {
      if (this.time > t.until) return false;
      for (const s of this.ships) if (s.alive && s.role !== 'monster' && dist(s, t) < 15) {
        const resource = this.treasureResource;
        this.realms[s.faction][resource] += t.amount;
        this.emit({ k: 'treasure', x: t.x, z: t.z, amount: t.amount, resource, faction: s.faction, ship: s.id });
        return false;
      }
      return true;
    });
  }

  order(ids: number[], make: (s: Ship, i: number) => Order | null, queue = false) {
    ids.forEach((id, i) => {
      const s = this.get(id);
      const o = s && make(s, i);
      if (!s || !o || (s.grain && (o.k === 'fish' || o.k === 'trade' || o.k === 'settle'))) return;
      if (!queue || s.orders[0]?.k === 'hold') {
        if (o.k !== 'escort') this.passage?.escorts.delete(s.id);
        s.orders = []; s.ramRun = 0; delete s.way.detour;
      }
      s.orders.push(o); s.pathAt = -99;
    });
  }

  /** Slot positions for a group, facing `face`. Heavy ships sit behind the line, fast ships on the wings. */
  formation(ships: Ship[], at: Vec, face: number, shape: Formation = 'line', width?: number): Map<number, Vec> {
    const out = new Map<number, Vec>();
    const rank: Record<Role, number> = { siege: 1, flagship: 1, ram: 0, boarder: 0, fire: 0, scout: 0, bomber: 1, trader: 2, boat: 2, monster: 0 };
    const rows: Ship[][] = [];
    const sorted = [...ships].sort((a, b) => rank[a.role] - rank[b.role]);
    const gap = 21;
    const per = width ? Math.max(1, Math.round(width / gap) + 1) : shape === 'column' ? 2 : shape === 'wedge' ? 99 : Math.max(3, Math.ceil(Math.sqrt(ships.length) * 1.7));
    for (const s of sorted) {
      let row = rows[rows.length - 1];
      if (!row || row.length >= per || (shape === 'line' && !width && rank[row[0].role] !== rank[s.role])) rows.push((row = []));
      row.push(s);
    }
    rows.forEach((row, r) => {
      const right = (s: Ship) => (s.x - at.x) * Math.cos(face) - (s.z - at.z) * Math.sin(face);
      row.sort((a, b) => right(a) - right(b));
      row.forEach((s, i) => {
        const u = (i - (row.length - 1) / 2) * gap;
        const v = -r * 25 - (shape === 'wedge' ? Math.abs(i - (row.length - 1) / 2) * 15 : 0);
        out.set(s.id, this.map.nearestOpen({ x: at.x + Math.cos(face) * u + Math.sin(face) * v, z: at.z - Math.sin(face) * u + Math.cos(face) * v }));
      });
    });
    return out;
  }
}
export type Formation = 'line' | 'wedge' | 'column';
