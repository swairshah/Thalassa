import { BUILDING_LIST, CLASSES } from '../sim/defs';
import { lerp, type FactionId, type Harbour, type Ship, type SimEvent } from '../sim/types';
import { VIS, type World } from '../sim/world';
import type { HarbourSnap, RealmSnap, ShipSnap, ShoalSnap, WorldSnapshot } from './protocol';

const BYTES = Math.ceil((VIS * VIS) / 8);
const safeName = (v: unknown, fallback: string) =>
  String(v ?? fallback).replace(/[<>&"'`]/g, '').trim().slice(0, 48) || fallback;

/** Pack a 0/1 Uint8Array(10000) fog grid into a compact base64 string (~1.6 KB). */
export function packGrid(grid: Uint8Array): string {
  const bytes = new Uint8Array(BYTES);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i]) bytes[i >> 3] |= 1 << (i & 7);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

/** Unpack a base64 fog grid back into a Uint8Array(10000). */
export function unpackGrid(b64: string, out: Uint8Array): void {
  const raw = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  for (let i = 0; i < out.length; i++) {
    const byte = raw.charCodeAt(i >> 3) || 0;
    out[i] = (byte >> (i & 7)) & 1;
  }
}

/** Filter simulation events so the Guest only receives events relevant/visible to their faction. */
export function filterEventsForGuest(w: World, guest: FactionId, events: SimEvent[]): SimEvent[] {
  const out: SimEvent[] = [];
  for (const e of events) {
    switch (e.k) {
      case 'delivered':
      case 'found':
      case 'scouted':
      case 'fitted':
      case 'treasure':
      case 'harbourHit':
        if (e.faction === guest) out.push(e);
        break;
      case 'built':
        if (e.faction === guest || w.visible(guest, w.harbours[e.harbour]?.x ?? 0, w.harbours[e.harbour]?.z ?? 0)) out.push(e);
        break;
      case 'shot':
      case 'impact':
      case 'ram':
      case 'grapple':
        if (w.visible(guest, e.x, e.z)) out.push(e);
        break;
      case 'hit': {
        const s = w.byId.get(e.ship);
        if (s && (s.faction === guest || w.visible(guest, s.x, s.z))) out.push(e);
        break;
      }
      case 'sunk':
        if (e.faction === guest || w.visible(guest, e.x, e.z)) out.push(e);
        break;
      case 'captured':
        if (e.from === guest || e.to === guest || w.visible(guest, e.x, e.z)) out.push(e);
        break;
      case 'alarm':
        if (w.visible(guest, e.x, e.z)) out.push(e);
        break;
      default:
        out.push(e);
    }
  }
  return out;
}

/** Capture a fog-of-war-filtered state snapshot of `w` for `guest`. */
export function captureSnapshot(w: World, guest: FactionId, seq: number, includeFog: boolean): WorldSnapshot {
  const ships: ShipSnap[] = [];
  for (const s of w.ships) {
    const visible = s.faction === guest || (s.alive ? w.sees(guest, s) : w.visible(guest, s.x, s.z));
    if (!visible) continue;
    const snap: ShipSnap = {
      id: s.id,
      role: s.role,
      faction: s.faction,
      name: s.name,
      x: s.x,
      z: s.z,
      h: s.h,
      speed: s.speed,
      throttle: s.throttle,
      hull: s.hull,
      maxHull: s.maxHull,
      crew: s.crew,
      maxCrew: s.maxCrew,
      stamina: s.stamina,
      sprinting: s.sprinting,
      burning: s.burning,
      ammo: s.ammo,
      grapple: s.grapple,
      ramRun: s.ramRun,
      boardProgress: s.boardProgress,
      alive: s.alive,
      sinkAt: s.sinkAt,
      kills: s.kills,
      cargo: s.cargo ? { ...s.cargo } : null,
      freight: s.freight ? { ...s.freight } : undefined,
      machines: s.faction === guest && s.machines?.length ? [...s.machines] : undefined,
      docked: s.docked,
      berth: s.faction === guest ? s.berth : null,
      gear: s.gear,
      refit: s.refit ? { ...s.refit } : null,
      firePolicy: s.firePolicy,
      aimCrew: s.aimCrew,
      marines: s.marines,
      grain: s.grain,
      orders: s.faction === guest ? s.orders : undefined,
    };
    ships.push(snap);
  }

  const harbours: HarbourSnap[] = w.harbours.map((h) => {
    const own = h.faction === guest;
    const seen = own || w.visible(guest, h.x, h.z);
    const out: HarbourSnap = {
      id: h.id,
      name: h.name,
      faction: h.faction,
      hq: h.hq,
      big: h.big,
      outpost: h.outpost,
      x: h.x,
      z: h.z,
      dock: { ...h.dock },
      dir: h.dir,
      hp: seen ? h.hp : h.maxHp,
      maxHp: h.maxHp,
      garrison: seen ? h.garrison : h.maxGarrison,
      maxGarrison: h.maxGarrison,
      works: seen ? h.works : null,
      plots: seen ? h.plots : [],
      queue: seen ? h.queue : [],
      rally: own ? h.rally : null,
      stores: own ? h.stores : undefined,
      shot: seen ? h.shot : undefined,
      supplied: seen ? h.supplied : undefined,
      arsenal: own ? h.arsenal : undefined,
      lastHitAt: seen ? h.lastHitAt : -99,
      moorage: seen ? h.moorage : 0,
      yard: seen ? h.yard : 0,
      workshop: seen ? h.workshop : 0,
      smithy: seen ? h.smithy : 0,
      tower: seen ? h.tower : 0,
      market: seen ? h.market : 0,
      sea: seen ? h.sea : 0,
      war: seen ? h.war : 0,
      school: seen ? h.school : 0,
      hall: seen ? h.hall : 0,
    };
    return out;
  });

  const projectiles = w.projectiles.filter((p) => {
    if (p.faction === guest) return true;
    const u = Math.max(0, Math.min(1, p.t / (p.dur || 1)));
    return w.visible(guest, lerp(p.x0, p.x1, u), lerp(p.z0, p.z1, u));
  });

  const shoals: ShoalSnap[] = w.shoals.map((b) => ({
    id: b.id,
    kind: b.kind,
    x: b.x,
    z: b.z,
    fish: b.fish,
    capacity: b.capacity,
    returnsAt: b.returnsAt,
  }));

  const treasures = w.treasures.filter((t) => w.visible(guest, t.x, t.z));

  const realmOf = (f: FactionId): RealmSnap => {
    const r = w.realms[f];
    const own = f === guest;
    return {
      fish: own ? r.fish : 0,
      amber: own ? r.amber : 0,
      craft: { ...r.craft },
      research: own && r.research ? structuredClone(r.research) : undefined,
      ready: own ? { ...r.ready } : { wrath: 0, fury: 0, mending: 0, wind: 0 },
      until: { ...r.until },
      defeated: r.defeated,
      built: own ? r.built : 0,
      lost: own ? r.lost : 0,
      sunk: own ? r.sunk : 0,
      captured: own ? r.captured : 0,
      earned: own ? r.earned : 0,
    };
  };

  const snap: WorldSnapshot = {
    seq,
    tick: w.tick,
    time: w.time,
    wind: { ...w.wind },
    over: w.over ? { ...w.over } : null,
    ships,
    harbours,
    projectiles,
    shoals,
    treasures,
    realms: {
      0: realmOf(0),
      1: realmOf(1),
      2: realmOf(2),
      3: realmOf(3),
      4: realmOf(4),
    },
  };

  if (includeFog) {
    snap.vis = packGrid(w.realms[guest].visible);
    snap.exp = packGrid(w.realms[guest].explored);
  }

  return snap;
}

/** Apply an authoritative Host snapshot onto the Guest's local World instance. */
export function applySnapshot(w: World, guest: FactionId, snap: WorldSnapshot): boolean {
  let mapChanged = false;
  w.tick = snap.tick;
  w.time = snap.time;
  w.wind.dir = snap.wind.dir;
  w.wind.strength = snap.wind.strength;
  w.over = snap.over
    ? {
        won: snap.over.winner !== undefined ? snap.over.winner === guest : snap.over.won,
        winner: snap.over.winner,
        text: snap.over.text,
      }
    : null;

  // Sync ships with pose interpolation (px/pz/ph = previous snapshot pose).
  const nextShips: Ship[] = [];
  const nextIds = new Set<number>();
  for (const s of snap.ships) {
    nextIds.add(s.id);
    let cur = w.byId.get(s.id);
    if (!cur) {
      const cls = CLASSES[s.role];
      cur = {
        id: s.id,
        cls,
        role: s.role,
        faction: s.faction,
        name: safeName(s.name, 'Vessel'),
        x: s.x,
        z: s.z,
        h: s.h,
        speed: s.speed,
        px: s.x,
        pz: s.z,
        ph: s.h,
        throttle: s.throttle,
        hull: s.hull,
        maxHull: s.maxHull,
        crew: s.crew,
        maxCrew: s.maxCrew,
        stamina: s.stamina,
        sprinting: s.sprinting,
        burning: s.burning,
        reload: cls.weapons.map(() => 0),
        ammo: s.ammo,
        grapple: s.grapple,
        ramRun: s.ramRun,
        boardProgress: s.boardProgress,
        ramCooldown: 0,
        orders: s.orders ?? [],
        helm: null,
        guns: null,
        sprint: null,
        ammoClaim: null,
        speedCap: Infinity,
        path: [],
        pathGoal: null,
        pathAt: -99,
        stuck: 0,
        alive: s.alive,
        sinkAt: s.sinkAt,
        lastHitAt: -99,
        lastHitBy: 0,
        kills: s.kills,
        cargo: s.cargo,
        freight: s.freight,
        machines: s.machines ? [...s.machines] : undefined,
        tradeFrom: -1,
        post: { x: s.x, z: s.z },
        say: null,
        mem: {},
        docked: s.docked,
        berth: s.berth ?? null,
        way: { x: s.x, z: s.z, t: snap.time, free: 0 },
        luck: 1,
        gear: s.gear,
        refit: s.refit,
        firePolicy: s.firePolicy,
        aimCrew: s.aimCrew,
        marines: s.marines,
        grain: s.grain,
      };
      w.byId.set(s.id, cur);
    } else {
      cur.px = cur.x;
      cur.pz = cur.z;
      cur.ph = cur.h;
      cur.x = s.x;
      cur.z = s.z;
      cur.h = s.h;
      cur.faction = s.faction;
      cur.name = s.name;
      cur.speed = s.speed;
      cur.throttle = s.throttle;
      cur.hull = s.hull;
      cur.maxHull = s.maxHull;
      cur.crew = s.crew;
      cur.maxCrew = s.maxCrew;
      cur.stamina = s.stamina;
      cur.sprinting = s.sprinting;
      cur.burning = s.burning;
      cur.ammo = s.ammo;
      cur.grapple = s.grapple;
      cur.ramRun = s.ramRun;
      cur.boardProgress = s.boardProgress;
      cur.alive = s.alive;
      cur.sinkAt = s.sinkAt;
      cur.kills = s.kills;
      cur.cargo = s.cargo;
      cur.freight = s.freight;
      cur.machines = s.machines ? [...s.machines] : undefined;
      cur.docked = s.docked;
      cur.berth = s.berth ?? null;
      cur.gear = s.gear;
      cur.refit = s.refit;
      cur.firePolicy = s.firePolicy;
      cur.aimCrew = s.aimCrew;
      cur.marines = s.marines;
      cur.grain = s.grain;
      if (s.orders !== undefined) cur.orders = s.orders;
    }
    nextShips.push(cur);
  }
  for (const id of w.byId.keys()) {
    if (!nextIds.has(id)) w.byId.delete(id);
  }
  w.ships = nextShips;

  // Sync harbours (including newly founded settlements).
  for (let i = 0; i < snap.harbours.length; i++) {
    const hs = snap.harbours[i];
    let h: Harbour | undefined = w.harbours[i];
    if (!h) {
      h = {
        ...hs,
        name: safeName(hs.name, 'Harbour'),
        reload: 0,
      };
      w.harbours.push(h);
      w.map.version++;
      mapChanged = true;
    } else {
      h.faction = hs.faction;
      h.hp = hs.hp;
      h.maxHp = hs.maxHp;
      h.garrison = hs.garrison;
      h.maxGarrison = hs.maxGarrison;
      h.works = hs.works;
      h.plots = hs.plots;
      h.queue = hs.queue;
      h.rally = hs.rally;
      h.stores = hs.stores;
      h.shot = hs.shot;
      h.supplied = hs.supplied;
      h.arsenal = hs.arsenal;
      h.lastHitAt = hs.lastHitAt;
      for (const b of BUILDING_LIST) h[b] = hs[b];
    }
  }

  // Sync projectiles, shoals, treasures.
  w.projectiles = snap.projectiles;
  const shoalById = new Map(w.shoals.map((b) => [b.id, b]));
  for (const sb of snap.shoals) {
    const b = shoalById.get(sb.id);
    if (b) {
      b.x = sb.x;
      b.z = sb.z;
      b.fish = sb.fish;
      b.capacity = sb.capacity;
      b.returnsAt = sb.returnsAt;
    }
  }
  w.treasures = snap.treasures;

  // Sync realms.
  let researchChanged = false;
  for (const f of [0, 1, 2, 3, 4] as FactionId[]) {
    const rs = snap.realms[f];
    const r = w.realms[f];
    if (JSON.stringify(r.research) !== JSON.stringify(rs.research) || JSON.stringify(r.craft) !== JSON.stringify(rs.craft)) researchChanged = true;
    r.fish = rs.fish;
    r.amber = rs.amber;
    r.craft = { ...rs.craft };
    r.research = rs.research;
    r.ready = { ...rs.ready };
    r.until = { ...rs.until };
    r.defeated = rs.defeated;
    r.built = rs.built;
    r.lost = rs.lost;
    r.sunk = rs.sunk;
    r.captured = rs.captured;
    r.earned = rs.earned;
  }
  if (researchChanged) w.clearArmoury();

  // Unpack fog of war bitsets when included.
  if (snap.vis && snap.exp) {
    const r = w.realms[guest];
    unpackGrid(snap.vis, r.visible);
    unpackGrid(snap.exp, r.explored);
    for (let i = 0; i < r.visible.length; i++) {
      if (r.visible[i]) w.seen[i] = w.time;
    }
  }

  return mapChanged;
}
