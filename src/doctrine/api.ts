import { BUILDABLE, BUILDINGS, civil, CLASSES, CRAFTS, GEAR, POWERS, type Upgrade } from '../sim/defs';
import { TOWER_DOWN, type World } from '../sim/world';
import { angTo, clamp, dist, type Craft, type Gear, type FactionId, type Guns, type Power, type Harbour, type Helm, type Region, type Role, type Ship, type Vec } from '../sim/types';

export interface Host {
  world: World;
  faction: FactionId;
  unit: typeof Unit;
  /** Name of the doctrine currently running, used to attribute claims. */
  by: string;
}

const isPoint = (p: any): p is Vec => p && Number.isFinite(p.x) && Number.isFinite(p.z);
const need = (p: any, what: string): Vec => { if (!isPoint(p)) throw new Error(`${what} needs a position, ship, harbour or region, but got ${p === undefined ? 'undefined' : p === null ? 'null' : typeof p}.`); return p; };

/** A list of ships with query helpers. It is still a normal array. */
export class Fleet extends Array<Unit> {
  static of2(a: Unit[]) { const f = new Fleet(); for (const s of a) f.push(s); return f; }
  get first() { return this[0] ?? null; }
  get count() { return this.length; }
  role(...r: string[]) { return this.filter((s) => r.includes(s.role)) as Fleet; }
  get scouts() { return this.role('scout'); }
  get boarders() { return this.role('boarder'); }
  get rams() { return this.role('ram'); }
  get bombers() { return this.role('bomber'); }
  get fireships() { return this.role('fire'); }
  get traders() { return this.role('trader'); }
  get boats() { return this.role('boat'); }
  get flagship() { return this.role('flagship').first; }
  get warships() { return this.filter((s) => !civil(s.role)) as Fleet; }
  within(p: Vec, r: number) { need(p, 'within()'); return this.filter((s) => dist(s, p) <= r) as Fleet; }
  inside(region: { contains(p: Vec): boolean } | null) { return (region ? this.filter((s) => region.contains(s)) : new Fleet()) as Fleet; }
  without(...x: (Unit | Unit[] | null | undefined)[]) { const ids = new Set(x.flat().filter(Boolean).map((s) => (s as Unit).id)); return this.filter((s) => !ids.has(s.id)) as Fleet; }
  below(hull: number) { return this.filter((s) => s.hull < hull) as Fleet; }
  above(hull: number) { return this.filter((s) => s.hull >= hull) as Fleet; }
  by(f: (s: Unit) => number) { return Fleet.of2([...this].sort((a, b) => f(a) - f(b))); }
  min(f: (s: Unit) => number): Unit | null { let b: Unit | null = null, v = Infinity; for (const s of this) { const q = f(s); if (q < v) { v = q; b = s; } } return b; }
  nearest(p: Vec) { need(p, 'nearest()'); return this.min((s) => dist(s, p)); }
  farthest(p: Vec) { need(p, 'farthest()'); return this.min((s) => -dist(s, p)); }
  weakest() { return this.min((s) => s.hullPoints); }
  strongest() { return this.min((s) => -s.hullPoints); }
  get strength() { return this.reduce((n, s) => n + s.strength, 0); }
  get center(): Vec | null { if (!this.length) return null; let x = 0, z = 0; for (const s of this) { x += s.x; z += s.z; } return { x: x / this.length, z: z / this.length }; }
}

export class HarbourView {
  constructor(private h: Host, private q: Harbour) {}
  get id() { return this.q.id; }
  get name() { return this.q.name; }
  get x() { return this.q.x; }
  get z() { return this.q.z; }
  get dock() { return { ...this.q.dock }; }
  get mine() { return this.q.faction === this.h.faction; }
  get hostile() { return this.h.world.hostile(this.q.faction, this.h.faction); }
  get neutral() { return this.q.faction === 0; }
  get capital() { return this.q.hq; }
  get walls() { return this.q.hp / this.q.maxHp; }
  get open() { return this.q.hp <= this.q.maxHp * TOWER_DOWN; }
  get garrison() { return this.q.garrison; }
  get tower() { return this.q.tower; }
  get forts() { return this.mine ? this.q.plots.filter(t => t.what === 'tower' && this.q.works?.plot !== t).map(t => t.id) : []; }
  get yard() { return this.q.yard; }
  get market() { return this.q.market; }
  /** Level of a building here, 0 if it has not been built. */
  has(b: Upgrade) { if (!BUILDINGS[b]) throw new Error(`Unknown building '${b}'. Try one of: ${Object.keys(BUILDINGS).join(', ')}.`); return this.q[b]; }
  get building() { return this.mine ? this.q.works?.what ?? null : null; }
  get queue() { return this.mine ? this.q.queue.map((e) => e.cls) : []; }
  get underAttack() { return this.h.world.time - this.q.lastHitAt < 6; }
}

export class RegionView {
  constructor(private r: Region) {}
  get name() { return this.r.name; }
  get x() { return this.r.x; }
  get z() { return this.r.z; }
  get r_() { return this.r.r; }
  get radius() { return this.r.r; }
  contains(p: Vec) { need(p, 'contains()'); return dist(p, this.r) <= this.r.r; }
  /** A station on the ring: spot 0..n-1 of n, at `f` of the radius. */
  spot(i: number, n: number, f = 0.6): Vec { const a = (i / Math.max(1, n)) * Math.PI * 2; return { x: this.r.x + Math.sin(a) * this.r.r * f, z: this.r.z + Math.cos(a) * this.r.r * f }; }
}

export class Unit {
  #h: Host; #s: Ship;
  constructor(h: Host, s: Ship) { this.#h = h; this.#s = s; }
  static reference(u: Unit) { return { faction: u.#h.faction, id: u.#s.id, ship: u.#s }; }
  get id() { return this.#s.id; }
  get name() { return this.#s.name; }
  get role(): Role { return this.#s.role; }
  get x() { return this.#s.x; }
  get z() { return this.#s.z; }
  get heading() { return this.#s.h; }
  get speed() { return this.#s.speed; }
  get topSpeed() { return this.#s.cls.speed * this.#h.world.speedFactor(this.#s.faction); }
  get alive() { return this.#s.alive; }
  get mine() { return this.#s.faction === this.#h.faction; }
  get hull() { return this.#s.hull / this.#s.maxHull; }
  get hullPoints() { return this.#s.hull; }
  get crew() { return this.#s.crew / this.#s.maxCrew; }
  get marines() { return this.#s.crew * this.#s.cls.boarding; }
  get stamina() { return this.#s.stamina; }
  get burning() { return this.#s.burning > 0; }
  get range() { return this.#h.world.arms(this.#s)[0]?.range ?? 0; }
  get minRange() { return this.#h.world.arms(this.#s)[0]?.min ?? 0; }
  get vision() { return this.#s.cls.vision; }
  get docked() { return this.#s.docked; }
  get kills() { return this.#s.kills; }
  get cargo() { return this.#s.cargo ? { kind: this.#s.cargo.kind, amount: this.#s.cargo.amount } : null; }
  get freight() { return { ...this.#s.freight }; }
  get grain() { return !!this.#s.grain; }
  get unloadPort() {
    const h = this.mine && this.#h.world.unloadPort(this.#s);
    return h ? new HarbourView(this.#h,h) : null;
  }
  get supplyPort() {
    const h = this.mine && this.#h.world.cyclades?.supplyPort(this.#s);
    return h ? new HarbourView(this.#h,h) : null;
  }
  get full() { return this.#s.cargo?.kind === 'trade' || (this.#s.cargo?.amount ?? 0) + Object.values(this.freight).reduce((n, v) => n + v, 0) >= this.#h.world.hold(this.#s) - 1e-6; }
  get capacity() { return this.#h.world.hold(this.#s); }
  /** The extra weapon aboard, or on order. */
  get gear() { return this.#s.gear; }
  /** Buys a weapon from the workshop: 'catapult' or 'scorpion'. The ship sails to a quay to have it fitted. */
  fit(gear: Gear) { if (!GEAR[gear]) throw new Error(`Unknown weapon '${gear}'. Try catapult or scorpion.`); return this.#h.world.fit(this.#h.faction, this.#s, gear); }
  /** Boats and merchants: sails to an empty coast and founds a settlement there. */
  settle(p: Vec) { need(p, 'settle()'); const w = this.#h.world; if (w.canSettle(this.#h.faction, this.#s, p)) return false; this.#s.orders = [{ k: 'settle', x: p.x, z: p.z }]; return true; }
  get lastPort() { return this.#s.tradeFrom; }
  get underAttack() { return this.#h.world.time - this.#s.lastHitAt < 4; }
  get attacker(): Unit | null { const a = this.#h.world.get(this.#s.lastHitBy); return a && this.#h.world.sees(this.#h.faction, a) ? view(this.#h, a) : null; }
  get boarding(): Unit | null { const t = this.#h.world.get(this.#s.grapple); return t ? view(this.#h, t) : null; }
  get beingBoarded() { return this.#h.world.isGrappled(this.#s); }
  get canRam() { return this.#s.cls.ram > 0; }
  get ramReady() { return this.#s.cls.ram > 0 && this.#s.ramCooldown <= 0; }
  get strength() { return (this.#s.cls.amber / 100) * (0.3 + 0.7 * this.hull); }
  get post(): Vec { return { ...this.#s.post }; }
  set post(p: Vec) { if (this.mine) { need(p, 'post'); this.#s.post = { x: p.x, z: p.z }; } }
  get mem() { return this.mine ? this.#s.mem : {}; }
  get hasOrders() { return this.mine && this.#s.orders.length > 0; }
  distanceTo(p: Vec) { return dist(this.#s, need(p, 'distanceTo()')); }
  angleTo(p: Vec) { return angTo(this.#s, need(p, 'angleTo()')); }

  #helm(v: Helm) {
    const s = this.#s, by = this.#h.by;
    if (!this.mine || !s.alive || (s.helm && s.helm.by !== by)) return false;
    s.helm = { v, by }; return true;
  }
  #guns(v: Guns) {
    const s = this.#s, by = this.#h.by;
    if (!this.mine || !s.alive || (s.guns && s.guns.by !== by)) return false;
    s.guns = { v, by }; return true;
  }
  #foe(t: any, what: string): Unit { if (!(t instanceof Unit)) throw new Error(`${what} needs a ship, but got ${t === null ? 'null' : typeof t}.`); return t; }

  // Orders aimed at nothing do nothing, so `ship.ram(enemies.nearest(ship))` is safe with no enemy in sight.
  moveTo(p: Vec, o: { arrive?: number; face?: number } = {}) { need(p, 'moveTo()'); return this.#helm({ k: 'move', x: clamp(p.x, -480, 480), z: clamp(p.z, -480, 480), arrive: o.arrive ?? 8, face: o.face }); }
  engage(t: Unit | null, distance?: number) { if (t == null) return false; this.#foe(t, 'engage()'); this.#guns({ k: 'target', id: t.id }); return this.#helm({ k: 'engage', target: t.id, dist: distance }); }
  follow(t: Unit | null, distance = 22) { if (t == null) return false; this.#foe(t, 'follow()'); return this.#helm({ k: 'keep', target: t.id, dist: distance }); }
  board(t: Unit | null) { if (t == null) return false; this.#foe(t, 'board()'); if (t.role === 'monster') return false; return this.#helm({ k: 'board', target: t.id }); }
  ram(t: Unit | null) { if (t == null) return false; this.#foe(t, 'ram()'); return this.#helm({ k: 'ram', target: t.id }); }
  flee(from: Vec | null) { if (from == null) return false; need(from, 'flee()'); return this.#helm({ k: 'flee', x: from.x, z: from.z }); }
  hold() { return this.#helm({ k: 'hold' }); }
  steer(heading: number, throttle = 1) { if (!Number.isFinite(heading)) throw new Error('steer() needs a heading in radians.'); return this.#helm({ k: 'steer', heading, throttle: clamp(throttle, 0, 1) }); }
  dock(h?: HarbourView | null) { h ??= this.nearestDock(); return h ? this.#helm({ k: 'dock', harbour: h.id }) : false; }
  repair(h?: HarbourView | null) { const q = h ?? this.nearestDock(); if (!q) return false; this.say(this.docked ? 'Repairing' : `Making for ${q.name}`); return this.dock(q); }
  assault(h: HarbourView | null) {
    if (h == null) return false;
    if (!(h instanceof HarbourView)) throw new Error('assault() needs a harbour.');
    if (!h.open) this.#guns({ k: 'harbour', id: h.id });
    return this.#helm({ k: 'assault', harbour: h.id });
  }
  fish(shoal: { id: number } | null) { return this.gather(shoal); }
  gather(shoal: { id: number } | null) { if (!shoal || !civil(this.role)) return false; return this.#helm({ k: 'fish', shoal: shoal.id }); }
  fireAt(t: Unit | HarbourView | null) { if (t == null) return false; return t instanceof HarbourView ? this.#guns({ k: 'harbour', id: t.id }) : this.#guns({ k: 'target', id: this.#foe(t, 'fireAt()').id }); }
  fireAtWill() { return this.#guns({ k: 'free' }); }
  holdFire() { return this.#guns({ k: 'ceasefire' }); }
  sprint(on = true) { const s = this.#s, by = this.#h.by; if (!this.mine || (s.sprint && s.sprint.by !== by)) return false; s.sprint = { v: on, by }; return true; }
  ammo(kind: 'stone' | 'fire' | 'lime') { const s = this.#s, by = this.#h.by; if (!this.mine || (s.ammoClaim && s.ammoClaim.by !== by)) return false; if (!['stone', 'fire', 'lime'].includes(kind)) throw new Error("ammo() takes 'stone', 'fire' or 'lime'."); s.ammoClaim = { v: kind, by }; return true; }
  say(text: string) { if (this.mine) this.#s.say = { text: String(text).slice(0, 40), until: this.#h.world.time + 1.2 }; }
  nearestDock(): HarbourView | null {
    let b: Harbour | null = null, d = Infinity;
    for (const h of this.#h.world.harbours) if (h.faction === this.#h.faction && dist(this.#h.world.quay(h, this.#s), this.#s) < d) { d = dist(this.#h.world.quay(h, this.#s), this.#s); b = h; }
    return b ? new HarbourView(this.#h, b) : null;
  }
}

const cache = new WeakMap<Host, Map<number, { s: Ship; u: Unit }>>();
export function view(h: Host, s: Ship): Unit {
  let m = cache.get(h);
  if (!m) cache.set(h, (m = new Map()));
  let e = m.get(s.id);
  if (!e) m.set(s.id, (e = { s, u: new h.unit(h, s) }));
  return e.u;
}

export class WorldView {
  #h: Host; #at = -1; #fleet!: Fleet; #enemies!: Fleet;
  constructor(h: Host) { this.#h = h; }
  #sync() {
    const w = this.#h.world;
    if (this.#at === w.tick) return;
    this.#at = w.tick;
    this.#fleet = Fleet.of2(w.ships.filter((s) => s.alive && s.faction === this.#h.faction).map((s) => view(this.#h, s)));
    this.#enemies = Fleet.of2(w.ships.filter((s) => s.alive && w.hostile(s.faction, this.#h.faction) && w.sees(this.#h.faction, s)).map((s) => view(this.#h, s)));
  }
  get time() { return this.#h.world.time; }
  get grainRoute() {
    const route = this.#h.world.cyclades;
    return this.#h.faction === 2 && route?.gate && route.convoy?.faction === 1 ? { ...route.gate } : null;
  }
  get wind() { return { ...this.#h.world.wind }; }
  get fleet() { this.#sync(); return this.#fleet; }
  get enemies() { this.#sync(); return this.#enemies; }
  get harbours() { return this.#h.world.harbours.map((q) => new HarbourView(this.#h, q)); }
  get treasures() {
    const w = this.#h.world;
    return w.treasures.filter(t => w.visible(this.#h.faction, t.x, t.z))
      .map(t => ({ x: t.x, z: t.z }));
  }
  #beds(kind: 'fish' | 'amber') { const w = this.#h.world; return w.shoals.filter((s) => s.kind === kind && w.known(this.#h.faction, s)).map((s) => ({ id: s.id, kind, x: s.x, z: s.z, left: s.fish, fish: s.fish })); }
  /** Fishing grounds and amber beds appear once someone has seen them. */
  get shoals() { return this.#beds('fish'); }
  get amber() { return this.#beds('amber'); }
  explored(p: Vec) { need(p, 'explored()'); return this.#h.world.explored(this.#h.faction, p); }
  get regions() { return this.#h.faction === 1 ? this.#h.world.regions.map((r) => new RegionView(r)) : []; }
  region(name: string) { return this.regions.find((r) => r.name.toLowerCase() === String(name).toLowerCase()) ?? null; }
  distance(a: Vec, b: Vec) { return dist(need(a, 'distance()'), need(b, 'distance()')); }
  /** The point `d` units from a toward b. */
  toward(a: Vec, b: Vec, d: number): Vec { const h = angTo(need(a, 'toward()'), need(b, 'toward()')); return { x: a.x + Math.sin(h) * d, z: a.z + Math.cos(h) * d }; }
  nearest<T extends Vec>(p: Vec, list: T[]): T | null { need(p, 'nearest()'); let b: T | null = null, v = Infinity; for (const q of list) { const d = dist(p, q); if (d < v) { v = d; b = q; } } return b; }
  isWater(p: Vec) { return !this.#h.world.map.isBlocked(p.x, p.z); }
}

export class RealmView {
  #h: Host;
  constructor(h: Host) { this.#h = h; }
  get fish() { return this.#h.world.realms[this.#h.faction].fish; }
  get amber() { return this.#h.world.realms[this.#h.faction].amber; }
  /** Legacy scripts may still check the passive income rate. */
  get income() { return 0; }
  get fleetCap() { return this.#h.world.fleetCap(this.#h.faction); }
  get harbours() { return this.#h.world.harbours.filter((q) => q.faction === this.#h.faction).map((q) => new HarbourView(this.#h, q)); }
  cost(role: Role) { const c = CLASSES[role]; if (!c) throw new Error(`Unknown ship role '${role}'. Try one of: ${BUILDABLE.join(', ')}.`); return this.#h.world.price(this.#h.faction, role); }
  /** Queue a ship at the given harbour, or at the least busy one that can build it. */
  build(role: Role, at?: HarbourView) {
    this.cost(role);
    const w = this.#h.world, f = this.#h.faction;
    const c = at ? [w.harbours[at.id]] : w.harbours.filter((q) => q.faction === f).sort((a, b) => a.queue.length - b.queue.length);
    for (const q of c) if (w.build(f, q, role)) return true;
    return false;
  }
  craft(what: Craft) { if (!Object.hasOwn(CRAFTS,what)) throw new Error(`Unknown upgrade '${what}'. Try ${Object.keys(CRAFTS).join(', ')}.`); return this.#h.world.craft(this.#h.faction, what); }
  learned(what: Power) { return !!this.#h.world.realms[this.#h.faction].learned[what]; }
  learn(what: Power) {
    if (!Object.hasOwn(POWERS,what)) throw new Error(`Unknown power '${what}'.`);
    return this.#h.world.learn(this.#h.faction,what);
  }
  call(what: Power, at: Vec = { x: 0, z: 0 }, fort?: number) {
    if (!Object.hasOwn(POWERS,what)) throw new Error(`Unknown power '${what}'.`);
    need(at,'call()');
    const target = at instanceof Unit ? {ship:at.id} : at instanceof HarbourView ? {harbour:at.id,fort} : undefined;
    return this.#h.world.call(this.#h.faction,what,at,target);
  }
  /** Builds or improves something. Give a place to choose where it stands. 'hall' turns a settlement into a town. */
  upgrade(at: HarbourView, what: Upgrade, where?: Vec) { return this.#h.world.upgrade(this.#h.faction, this.#h.world.harbours[at.id], what, where); }
}
