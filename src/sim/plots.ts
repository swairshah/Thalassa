import { ROADS, type GameMap } from './map';
import { quayWidth } from './berths';
import { BUILDINGS, SETTLE } from './defs';
import { dist, type Building, type Harbour, type Plot, type Vec } from './types';

/** Half the ground a building needs. */
export const ROOM: Record<Building, number> = { moorage: 6, yard: 7, workshop: 7, smithy: 6.5, tower: 4.5, market: 6, sea: 8.5, war: 8.5, school: 7.5, hall: 0 };
export const SHORE = new Set<Building>(['moorage', 'yard']);
/** How far from standing buildings the next one may go. */
const REACH = 30;
/** Levels of these are separate buildings. A Shipyard is improved where it stands. */
export const repeats = (b: Building) => b !== 'yard' && b !== 'hall' && BUILDINGS[b].max > 1;

/** Way down to the water, as a heading. */
const seaward = (m: GameMap, p: Vec) => Math.atan2(m.h(p.x - 6, p.z) - m.h(p.x + 6, p.z), m.h(p.x, p.z - 6) - m.h(p.x, p.z + 6));
const middle = (h: Harbour): Vec => ({ x: h.x - Math.sin(h.dir) * 17, z: h.z - Math.cos(h.dir) * 17 });

/** Why a building cannot stand here, or the heading it would face. */
export function survey(m: GameMap, all: Harbour[], h: Harbour, what: Building, p: Vec): { no: string } | { r: number } {
  const R = ROOM[what], here = m.h(p.x, p.z), ring = Array.from({ length: 8 }, (_, i) => m.h(p.x + Math.sin(i * 0.785) * R, p.z + Math.cos(i * 0.785) * R)), hi = Math.max(here, ...ring), lo = Math.min(here, ...ring);
  if (dist(p, middle(h)) > 42 && !h.plots.some((q) => dist(p, q) < REACH + ROOM[q.what] * 0.5)) return { no: 'Too far from the town' };
  if (all.some((o) => o.plots.some((q) => dist(p, q) < (R + ROOM[q.what]) * 0.92))) return { no: 'Too close to another building' };
  if (h.big && dist(p, { x: h.x + Math.cos(h.dir) * 22.5 + Math.sin(h.dir) * 7, z: h.z - Math.sin(h.dir) * 22.5 + Math.cos(h.dir) * 7 }) < R + 6) return { no: 'The lighthouse is in the way' };
  if (SHORE.has(what)) {
    const along = (p.x - h.x) * Math.cos(h.dir) - (p.z - h.z) * Math.sin(h.dir);
    const out = (p.x - h.x) * Math.sin(h.dir) + (p.z - h.z) * Math.cos(h.dir);
    if (Math.abs(along) < quayWidth(h) / 2 + R && out > -R - 4 && out < 32) return { no: 'Keep the quay and its approaches clear' };
    if (lo > -0.8 || hi < 0.8 || here > 2.6 || here < -3.5) return { no: 'Needs the water’s edge' };
    if (hi > 9) return { no: 'Too steep' };
    return { r: seaward(m, p) };
  }
  if (lo < 1.2) return { no: 'Needs dry land' };
  if (hi - lo > 6) return { no: 'Too steep' };
  return { r: Math.atan2(h.x + Math.sin(h.dir) * 30 - p.x, h.z + Math.cos(h.dir) * 30 - p.z) };
}

/** A sensible spot for those who do not choose one: the nearest to the middle of town that fits. */
export function pickSpot(m: GameMap, all: Harbour[], h: Harbour, what: Building): Omit<Plot, 'id' | 'what'> | null {
  const c = SHORE.has(what) ? { x: h.x, z: h.z } : middle(h);
  // Fortresses guard the ends of the quay before anywhere else.
  if (what === 'tower') for (const [side, back] of [[-1, 6], [1, 9], [-1, 20], [1, 22]]) { const u = side * (h.big ? 28 : 21), p = { x: h.x + Math.cos(h.dir) * u - Math.sin(h.dir) * back, z: h.z - Math.sin(h.dir) * u - Math.cos(h.dir) * back }, s = survey(m, all, h, what, p); if ('r' in s) return { ...p, r: s.r }; }
  for (let R = SHORE.has(what) ? 18 : 0; R < 130; R += 3) {
    const n = Math.max(1, Math.round((R * 6.28) / 5));
    for (let i = 0; i < n; i++) { const a = h.dir + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (6.283 / n), p = { x: c.x + Math.sin(a) * R, z: c.z + Math.cos(a) * R }, s = survey(m, all, h, what, p); if ('r' in s) return { ...p, r: s.r }; }
  }
  return null;
}

/** Whether a settlement could stand on this stretch of coast, and which way it would face. */
export function coast(m: GameMap, all: Harbour[], p: Vec, fort = false): { no: string } | { x: number; z: number; r: number; dock: Vec } {
  let at = p, r = seaward(m, p);
  // Slide to the waterline, so a click near the shore is enough.
  for (let i = 0; i < 24 && Math.abs(m.h(at.x, at.z) - 0.7) > 0.5; i++) { const s = m.h(at.x, at.z) > 0.7 ? 1.5 : -1.5; at = { x: at.x + Math.sin(r) * s, z: at.z + Math.cos(r) * s }; r = seaward(m, at); }
  const H = (f: number, s: number) => m.h(at.x + Math.sin(r) * f + Math.cos(r) * s, at.z + Math.cos(r) * f - Math.sin(r) * s);
  if (Math.abs(m.h(at.x, at.z) - 0.7) > 0.9) return { no: 'Needs the water’s edge' };
  if (Math.max(Math.abs(at.x), Math.abs(at.z)) > (fort ? 439 : 425)) return { no: 'Too close to the edge of the world' };
  if (all.some((h) => dist(h, at) < SETTLE.apart)) return { no: 'Too close to another harbour' };
  if (Math.max(H(20, 0), H(14, 9), H(14, -9)) > -1) return { no: 'The water here is too shallow' };
  if (Math.min(H(-16, 0), H(-14, 10), H(-14, -10)) < 1) return { no: 'Not enough dry land' };
  if (Math.max(H(-14, 0), H(-14, 10), H(-14, -10)) > (fort ? 23 : 13)) return { no: 'Too steep' };
  return { ...at, r, dock: m.nearestOpen({ x: at.x + Math.sin(r) * ROADS, z: at.z + Math.cos(r) * ROADS }) };
}
