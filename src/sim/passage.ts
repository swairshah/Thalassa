import { CLASSES, civil } from './defs';
import type { Mission } from './missions';
import { angTo, dist, wrap, type Building, type Role, type Ship, type ShipClass, type Vec, type WeaponDef } from './types';
import type { World } from './world';

export const EXIT = { x: 430, z: 0 };
export const channels = {
  north: [{ x: -160, z: -182 }, { x: 15, z: -198 }, { x: 187, z: -164 }, EXIT],
  south: [{ x: -147, z: 142 }, { x: 36, z: 155 }, { x: 184, z: 146 }, EXIT],
};
export type Channel = keyof typeof channels;
export const deepHull = (s: Ship) => ['ram', 'flagship', 'siege'].includes(s.role);
export const shallow = (x: number, z: number) => Math.abs(x) < 95 && z < 0;
export const district: Partial<Record<Building, number>> = {
  workshop: 700, hall: 500, smithy: 800, tower: 600, yard: 600, school: 900, moorage: 200,
};

const shot = (kind: 'stone' | 'bolt' | 'arrows', range: number, hull: number, crew: number, reload: number, min = 0): WeaponDef =>
  ({ kind, min, range, hull, crew, reload, speed: kind === 'stone' ? 42 : 68, splash: 7, spread: .03, volley: 1 });
const catapult = shot('stone', 105, 80, 2, 8);
const scorpion = shot('bolt', 105, 40, 3, 5);
const bow = shot('bolt', 105, 60, 2, 7);
const fits = {
  boat: [200, 0, 280, 0, 'Boat', []],
  trader: [400, 200, 900, 0, 'Merchant', []],
  scout: [680, 400, 360, 1, 'Archer Galley', [scorpion, shot('arrows', 105, 0, 2, 4)]],
  bomber: [800, 200, 360, 0, 'Catapult Galley', [catapult, bow]],
  ram: [950, 500, 700, 2, 'Rammer', [catapult, bow]],
  boarder: [1140, 800, 650, 8, 'Boarding Galley', [scorpion]],
  flagship: [1320, 800, 1000, 4, 'Royal Ship', [shot('stone', 140, 220, 3, 10, 70), bow]],
  siege: [1570, 800, 1200, 3, 'Siege Ship', [shot('bolt', 175, 200, 3, 9, 70), shot('stone', 105, 250, 3, 10, 70), bow]],
} as const;
export function standardFit(role: Role) {
  if (role === 'fire' || role === 'monster') return;
  const [amber, fish, hull, strength, name, weapons] = fits[role];
  const cls: ShipClass = { ...CLASSES[role], name, hull, weapons: [...weapons], speed: CLASSES[role].speed * .52 };
  return { amber, fish, strength, cls };
}

export function windFactor(angle: number, strength: number) {
  const v = Math.abs(wrap(angle)) * 4 / Math.PI, i = Math.min(3, Math.floor(v));
  const rates = [1, .85, .6, .4, .2];
  return .6 + strength * (rates[i] + (rates[i + 1] - rates[i]) * (v - i) - .6);
}

export class Passage {
  readonly grain: Ship[] = [];
  readonly delivered = new Set<number>();
  readonly mounts = [
    { name: 'Ballista', hp: 200, maxHp: 200, ready: 0, weapon: shot('bolt', 175, 200, 3, 9, 70) },
    { name: 'Catapult', hp: 160, maxHp: 160, ready: 0, weapon: catapult },
  ];
  readonly escorts = new Map<number, number[]>();
  private patrol: Ship;
  private rammer: Ship;
  private nextRaid = Infinity;
  private outbound = true;
  private raid?: Ship;
  private warned = new Set<number>();
  constructor(readonly w: World) {
    w.passage = this;
    const home = w.harbours[0], east = Math.PI / 2;
    w.wind = { dir: east, strength: .6 };
    Object.assign(w.realms[1], { amber: 1800, fish: 600 });
    for (const b of w.shoals) b.fish = b.capacity = 1600;
    const launch = (role: Role, dx: number, dz: number, name?: string) =>
      w.spawn(role, 1, { x: home.dock.x + dx, z: home.dock.z + dz }, east, name);
    launch('boat', 10, 49); launch('boat', 10, -43);
    launch('boarder', 38, -49).marines = 3;
    launch('ram', 38, 53);
    for (const [i, name] of ['Demeter', 'Kore', 'Thallo'].entries()) {
      const ship = launch('trader', 44, (i - 1) * 24, name);
      ship.grain = true; this.grain.push(ship);
    }
    this.patrol = w.spawn('bomber', 3, w.harbours[1].dock, 0, 'Salt Hawk');
    this.patrol.marines = 3;
    this.rammer = w.spawn('ram', 2, { x: -64, z: 173 }, -east, 'Scythe');
    for (const p of [EXIT, w.harbours[1], w.harbours[2], { x: 0, z: 0 }]) w.unveil(1, p, 96);
    for (const [x, z, ax, az] of [[-82, -163, -69, -98], [-46, 123, -80, 63], [290, 97, 395, 139]]) {
      const fish = w.addBed('fish', { x, z }, 3200);
      const amber = w.addBed('amber', { x: ax, z: az }, 3200);
      w.unveil(1, fish, 47);
      w.unveil(1, amber, 55);
    }
  }
  snapshot() {
    const { grain, delivered, mounts, escorts, patrol, rammer, nextRaid, outbound, raid, warned } = this;
    return { grain, delivered, mounts, escorts, patrol, rammer, nextRaid, outbound, raid, warned };
  }

  get lost() { return this.grain.filter(s => !s.alive && !this.delivered.has(s.id)).length; }
  get taken() { return this.grain.filter(s => s.alive && s.faction !== 1).length; }
  get fort() { return this.w.harbours[2]; }
  get armed() { return this.fort.faction === 2 && this.mounts.some(m => m.hp > 0); }
  get report() { return `${this.delivered.size}/2 delivered · ${this.taken} recoverable · ${this.lost} lost`; }
  get available() { return this.grain.filter(s => s.alive && s.faction === 1); }

  patrolRisk(bed: Vec) {
    if (dist(bed, this.w.harbours[0]) < 165) return '';
    const threat = bed.z < 0 ? this.patrol : this.rammer;
    if (threat.alive && threat.faction !== 1) return bed.z < 0 ? 'Boarding patrol' : 'Rammer patrol';
    return 'Exposed crossing';
  }

  escortFor(boat: Ship) {
    const order = boat.orders[0];
    const to = order?.k === 'fish' ? this.w.shoals.find(b => b.id === order.shoal)
      : order?.k === 'dock' ? this.w.harbours[order.harbour] : boat;
    const guards = this.w.fleet(1).filter(s => !civil(s.role) && s !== boat);
    const assigned = guards.find(s => s.orders[0]?.k === 'escort' && s.orders[0].target === boat.id);
    const idle = guards.filter(s => (!s.orders.length || s.orders[0]?.k === 'hold') && !s.grapple && !s.refit &&
      (!deepHull(s) || !(to && shallow(to.x, to.z))) && s.firePolicy !== 'silent')
      .sort((a,b) => Number(b.role === 'ram') - Number(a.role === 'ram') || dist(a,boat) - dist(b,boat))[0];
    return { assigned, idle };
  }

  recruit(s: Ship) {
    if (s.faction !== 1 || !s.alive || !['boarder', 'trader', 'boat'].includes(s.role)) return 'Choose a merchant, boat or boarding galley';
    if (dist(s, this.w.harbours[0]) > 125) return 'Bring the ship back to Paros';
    if ((s.marines ?? 0) >= (s.role === 'boarder' ? 8 : 3)) return 'No empty marine spaces';
    const r = this.w.realms[1];
    if (r.amber < 70 || r.fish < 200) return 'Training costs 70 amber and 200 fish';
    r.amber -= 70; r.fish -= 200;
    s.marines = (s.marines ?? 0) + 3;
    return null;
  }

  group(selected: Ship[]) {
    const merchants = selected.filter(s => s.grain && s.alive && s.faction === 1);
    const escort = this.w.fleet(1).filter(s => this.escorts.get(s.id)?.some(id => merchants.some(m => m.id === id)));
    return [...new Set([...merchants, ...escort, ...selected.filter(s => !civil(s.role))])];
  }
  assign(ships: Ship[], merchants: Ship[]) {
    for (const s of ships) if (!civil(s.role)) {
      this.escorts.set(s.id, merchants.map(m => m.id));
      this.w.order([s.id], () => ({ k: 'escort', target: merchants[0].id }));
    }
  }
  preview(ships: Ship[], via: Channel) {
    const blocked = via === 'north' ? ships.filter(deepHull) : [];
    let seconds = 0;
    for (const s of ships) {
      if (blocked.includes(s)) continue;
      let from: Vec = s, time = 0;
      for (const next of channels[via].filter(p => p.x > s.x + 12 || p === EXIT)) {
        time += dist(from, next) / this.speed(s, angTo(from, next));
        from = next;
      }
      seconds = Math.max(seconds, time);
    }
    return { blocked, seconds: Math.ceil(seconds) };
  }
  speed(s: Ship, h: number) {
    return this.baseSpeed(s,h) * this.w.speedFactor(s.faction);
  }
  private baseSpeed(s: Ship, h: number) {
    return s.cls.speed * windFactor(h - this.w.wind.dir, this.w.wind.strength) * (.5 + .5 * s.hull / s.maxHull);
  }
  dispatch(selected: Ship[], via: Channel, split = false) {
    const group = this.group(selected);
    if (!split && this.preview(group, via).blocked.length) return false;
    const ships = group.filter(s => via !== 'north' || !deepHull(s));
    if (!ships.some(s => s.grain)) return false;
    for (const s of group) if (!ships.includes(s)) {
      this.escorts.delete(s.id); this.w.order([s.id], () => ({ k: 'hold' }));
    }
    const order = ships.sort((a, b) => a.z - b.z);
    for (const [i, s] of order.entries()) {
      const lane = (i - (ships.length - 1) / 2) * Math.min(20, 88 / ships.length);
      const route = channels[via].filter(p => p.x > s.x + 12 || p === EXIT);
      route.forEach((p, n) => {
        const prev = n ? route[n - 1] : s;
        const cap = Math.min(...ships.map(q => this.baseSpeed(q, angTo(prev, p))));
        this.w.order([s.id], () => ({ k: 'move', x: p.x, z: p.z + lane, cap }), n > 0);
      });
      if (!s.grain) this.escorts.set(s.id, ships.filter(m => m.grain).map(m => m.id));
    }
    return true;
  }
  hit(damage: number) {
    const m = this.mounts.find(q => q.hp > 0);
    if (!m) return;
    m.hp = Math.max(0, m.hp - damage);
    if (!m.hp) this.w.emit({ k: 'message', text: this.armed ? `${m.name} broken. One mount remains.` : 'South fort disarmed. The channel is open.', tone: 'good' });
  }
  tick() {
    const w = this.w, home = w.harbours[0], cove = w.harbours[1];
    for (const s of this.grain) if (s.alive) {
      if (s.faction !== 1) {
        const port = s.faction === 3 ? cove : this.fort;
        if (dist(s, port.dock) < 18 && !w.isGrappled(s)) {
          s.alive = false;
          w.emit({ k: 'message', text: `${s.name} reached ${port.name}. Its grain is lost.`, tone: 'bad' });
        }
        else if (!s.orders.length || s.orders[0].k === 'hold') s.orders = [{ k: 'move', ...port.dock }];
      } else if (dist(s, EXIT) < 65 && !w.isGrappled(s)) {
        this.delivered.add(s.id); s.alive = false;
        w.emit({ k: 'message', text: `${s.name} reached Naxos. ${this.report}`, tone: 'good' });
      }
    }
    if (w.tick % 10) return;
    for (const enemy of [this.patrol, this.rammer]) {
      if (!enemy.alive || enemy.faction === 1 || this.warned.has(enemy.id) || !w.sees(1, enemy)) continue;
      const threatened = this.available.find(m => dist(m, enemy) < 155)
        ?? w.fleet(1).find(s => civil(s.role) && dist(s, enemy) < 100);
      if (!threatened) continue;
      this.warned.add(enemy.id);
      const action = enemy === this.patrol ? 'Boarding patrol' : 'Persian rammer';
      w.emit({ k: 'alarm', text: `${action}: ${enemy.name} near ${threatened.name}`, x: enemy.x, z: enemy.z, interception: true, ship: threatened.id });
    }
    const patrol = this.patrol;
    if (patrol.alive && patrol.faction === 3) {
      const end = this.outbound ? { x: -68, z: -153 } : cove.dock;
      if (dist(patrol, end) < 16) {
        if (!this.outbound && this.nextRaid === Infinity) this.nextRaid = w.time + 65;
        this.outbound = !this.outbound;
      } else if (patrol.orders[0]?.k !== 'move') patrol.orders = [{ k: 'move', ...end }];
      const prey = this.available.find(s => dist(s, patrol) < 78)
        ?? w.fleet(1).find(s => civil(s.role) && dist(s, patrol) < 78);
      if (prey && w.strength(patrol)) patrol.orders = [{ k: 'board', target: prey.id }];
    }
    if (this.rammer.alive && this.rammer.faction === 2) {
      const attack = this.rammer.orders[0];
      if (attack?.k === 'ram') {
        const target = w.get(attack.target);
        const guard = target && civil(target.role) && !target.grain && this.escortFor(target).assigned;
        if (guard && dist(guard,this.rammer) < dist(target,this.rammer) && w.sees(2,guard)) attack.target = guard.id;
      }
    }
    if (this.rammer.alive && this.rammer.faction === 2 && !this.rammer.orders.length) {
      const foe = w.fleet(1).filter(s => w.sees(2, s)).sort((a, b) => dist(a, this.rammer) - dist(b, this.rammer))[0];
      if (foe && foe.z > 50) this.rammer.orders = [{ k: 'ram', target: foe.id }];
    }
    if (w.time >= this.nextRaid && cove.faction === 3 && (!this.raid?.alive || this.raid.faction !== 3)) {
      const boat = w.fleet(1).find(s => s.role === 'boat');
      if (!boat) return;
      this.raid = w.spawn('bomber', 3, cove.dock, -1, 'Cove raider');
      this.raid.marines = 3;
      this.raid.orders = [{ k: 'board', target: boat.id }, { k: 'assault', harbour: home.id }];
      this.nextRaid = w.time + 175;
      w.emit({ k: 'alarm', text: 'A raider has left the cove for Paros', ...cove.dock });
    }
  }
}

export const passage: Mission = {
  id: 'passage', title: 'The Salt Passage', kicker: 'Convoy · Paros to Naxos', sky: 'morning',
  brief: 'Bring two of three grain ships to Naxos. Scout the shoals or face a coastal fort. You decide when to sail.',
  map: {
    seed: 32, sandbar: { width: 95, northOf: 0 },
    islands: [
      { x: -416, z: 0, r: 104, peak: 44, profile:'twins', dry:.22 }, { x: 0, z: -344, r: 82, peak: 28, profile:'cape', dry:.78 },
      { x: 79, z: 319, r: 92, peak: 43, profile:'cove', dry:.08 }, { x: 0, z: -14, r: 108, peak: 65, profile:'caldera', dry:.97 },
      { x: 473, z: -117, r: 77, profile:'ridge', dry:.15 }, { x: 470, z: 132, r: 75, profile:'cape', dry:.88 },
    ],
    harbours: [
      { island: 0, angle: Math.PI / 2, name: 'Paros', faction: 1, hq: true, yard: 1, tower: 0 },
      { island: 1, angle: 0, name: 'Raider Cove', faction: 3, tower: 0 },
      { island: 2, angle: Math.PI, name: 'South Fort', faction: 2, tower: 1 },
    ],
    shoals: [{ x: -246, z: 86 }], amber: [{ x: -324, z: -78 }],
    chests: [{ x: -176, z: 0 }],
  },
  setup(w) { new Passage(w); },
  objectives: w => [
    { text: 'Deliver two grain ships to Naxos', done: w.passage!.delivered.size >= 2, progress: w.passage!.report },
    { text: 'Keep Paros', done: w.harbours[0].faction === 1 },
    { text: 'Disarm South Fort (optional)', done: !w.passage!.armed },
  ],
  tick(w) { w.passage!.tick(); if (!w.over) w.over = passage.outcome(w); },
  outcome(w) {
    const p = w.passage!;
    if (w.harbours[0].faction !== 1) return { won: false, text: `Paros fell. ${p.report}` };
    if (p.lost >= 2) return { won: false, text: `Two grain ships lost. ${p.report}` };
    if (p.delivered.size >= 2) return { won: true, text: `Naxos has its grain. ${p.report}` };
    return null;
  },
};
