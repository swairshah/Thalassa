import type { Harbour, Ship, Supply } from './types';
import type { World } from './world';

export const supplies: Supply[] = ['fish', 'amber', 'gold', 'shot'];
export const MAGAZINE = 24;
export const BATCH = 12;

/** Forts on the same quay draw from one magazine. */
export function magazine(h: Harbour) {
  const size = h.plots.reduce((n,p) => Math.max(n, p.battery?.size ?? 0), 0);
  return MAGAZINE + size * BATCH + (h.yard > 1 ? BATCH : 0);
}
export function lowStock(h: Harbour) {
  return !!h.tower && h.faction === 1 && (h.shot ?? 0) <= magazine(h) / 4;
}

export function aboard(s: Ship, kind: Supply) {
  // A trade contract is not a purse of spendable gold.
  const gathered = kind !== 'gold' && s.cargo?.kind === kind ? s.cargo.amount : 0;
  return (s.freight?.[kind] ?? 0) + gathered;
}

export function space(w: World, s: Ship, kind: Supply) {
  if (s.grain || s.cargo?.kind === 'gold' || s.role === 'monster') return 0;
  const used = supplies.reduce((n, k) => n + aboard(s, k), 0);
  const room = w.hold(s) - used;
  const limit = s.role === 'trader' ? 4 * BATCH : s.role === 'boat' ? BATCH : MAGAZINE;
  return Math.max(0, kind === 'shot' ? Math.min(room, limit - aboard(s, 'shot')) : room);
}

export function ashore(w: World, h: Harbour, kind: Supply) {
  return kind === 'shot' ? h.shot ?? 0 : w.stock(h)[kind];
}

export function dockedAt(w: World, s: Ship) {
  const h = s.berth?.stage === 2 && s.docked && w.harbours[s.berth.b.harbour];
  return h && s.alive && !s.grapple && !w.isGrappled(s) && h.faction === s.faction ? h : null;
}

export function transferable(w: World, s: Ship, h: Harbour, kind: Supply, load: boolean) {
  if (s.grain || dockedAt(w, s) !== h || (h.outpost && kind !== 'shot') || (w.passage && kind === 'gold')) return 0;
  const from = load ? ashore(w, h, kind) : aboard(s, kind);
  const room = load ? space(w, s, kind) : kind === 'shot' ? magazine(h) - (h.shot ?? 0) : Infinity;
  const n = Math.min(from, room);
  return Math.max(0, load || kind === 'shot' ? Math.floor(n) : n);
}

export function transfer(w: World, s: Ship, h: Harbour, kind: Supply, load: boolean, limit: number) {
  if (!supplies.includes(kind) || !(limit > 0) || !Number.isInteger(limit)) return 0;
  const n = Math.min(limit, transferable(w, s, h, kind, load));
  if (n <= 0) return 0;
  const delta = load ? n : -n;
  if (kind === 'shot') {
    h.shot = (h.shot ?? 0) - delta;
    if (!load && h.outpost) h.supplied = true;
  }
  else w.stock(h)[kind] -= delta;

  const bag = s.freight ??= {};
  let carried = (bag[kind] ?? 0) + delta;
  if (carried < 0 && s.cargo?.kind === kind) {
    s.cargo.amount += carried;
    if (s.cargo.amount <= 0) s.cargo = null;
    carried = 0;
  }
  if (carried > 0) bag[kind] = carried;
  else delete bag[kind];
  if (!Object.keys(bag).length) delete s.freight;
  delete s.mem.landed;
  s.handling = { kind, load, until: w.time + 3, harbour: h.id };
  // A manual handoff takes control from a repeating gather/trade job.
  if (s.orders[0]?.k !== 'dock') w.order([s.id], () => ({ k: 'dock', harbour: h.id }));
  return n;
}

export function makeShot(w: World, h: Harbour) {
  if ((!h.yard && !h.workshop) || h.outpost || (h.shot ?? 0) + BATCH > magazine(h)) return false;
  const stock = w.stock(h), kind = w.passage ? 'amber' : 'gold', cost = w.passage ? 60 : 24;
  if (stock[kind] < cost) return false;
  stock[kind] -= cost;
  h.shot = (h.shot ?? 0) + BATCH;
  return true;
}
