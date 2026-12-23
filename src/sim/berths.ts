import type { GameMap } from './map';
import type { Harbour, Role, Vec } from './types';

/** Something solid in the water, as a box turned by `r`. */
export interface Solid { x: number; z: number; r: number; w: number; l: number; /** Open water that only moored ships may use. */ soft?: boolean }
/** A place to tie up. Ships line up at `from`, then slide in along `r`. */
export interface Berth { key: number; harbour: number; x: number; z: number; r: number; from: Vec; small: boolean }

/** The stone quay and its two piers, in harbour space: x along the shore, z out to sea. The town renderer draws the same shapes. */
export const PIER = { w: 4, from: 4.5, to: 24 };
export const quayWidth = (h: { big: boolean }) => (h.big ? 42 : 28);
export const pierX = (h: { big: boolean }) => quayWidth(h) * 0.3;
/** Room a moored ship needs beside a pier, from the middle of one to the middle of the other. */
const LANE = 6.6;

const at = (o: { x: number; z: number }, dir: number, x: number, z: number): Vec => ({ x: o.x + x * Math.cos(dir) + z * Math.sin(dir), z: o.z - x * Math.sin(dir) + z * Math.cos(dir) });

export function solidsOf(h: Harbour): Solid[] {
  const len = PIER.to - PIER.from, mid = (PIER.to + PIER.from) / 2, px = pierX(h), box = (x: number, z: number, w: number, l: number): Solid => ({ ...at(h, h.dir, x, z), r: h.dir, w, l });
  const out = [box(0, 0, quayWidth(h), 9.5), box(-px, mid, PIER.w, len), box(px, mid, PIER.w, len)];
  out.push({ ...box(0, mid, px * 2, len - 3), soft: true });
  if (h.big) out.push(box(quayWidth(h) / 2 + 1.5, 7, 7, 14));
  for (const q of h.plots) {
    if (q.what === 'yard') out.push({ ...at(q, q.r, 0, 3), r: q.r, w: 10, l: 19 });
    if (q.what === 'moorage') out.push({ x: q.x, z: q.z, r: q.r, w: 7.5, l: 12 }, { ...at(q, q.r, 0, mid), r: q.r, w: PIER.w, l: len });
  }
  return out;
}

export function berthsOf(m: GameMap, h: Harbour): Berth[] {
  const out: Berth[] = []; let key = h.id * 1000;
  const lane = (o: Vec, dir: number, x: number) => { const p = at(o, dir, x, 15.5), from = at(o, dir, x, 37); const b = { key: key++, harbour: h.id, ...p, r: dir + Math.PI, from, small: false }; const mouth = at(o, dir, x, 26); if (m.deep(p) && m.deep(mouth) && !m.isBlocked(from.x, from.z)) out.push(b); };
  const head = (o: Vec, dir: number, x: number, side: number) => { const p = at(o, dir, x, PIER.to + 3.4), from = at(o, dir, x - side * 11, PIER.to + 5); const b = { key: key++, harbour: h.id, ...p, r: dir + side * Math.PI / 2, from, small: true }; if (m.deep(p) && !m.isBlocked(from.x, from.z)) out.push(b); };
  const px = pierX(h);
  if (px > LANE * 1.7) { lane(h, h.dir, px - LANE); lane(h, h.dir, LANE - px); } else lane(h, h.dir, 0);
  lane(h, h.dir, -px - LANE); if (!h.big) lane(h, h.dir, px + LANE);
  head(h, h.dir, px, 1); head(h, h.dir, -px, -1);
  for (const q of h.plots) { key = h.id * 1000 + 100 + (q.id % 800); if (q.what !== 'moorage' || h.works?.plot === q) continue; key = q.id * 1000000; lane(q, q.r, LANE); lane(q, q.r, -LANE); head(q, q.r, 0, 1); }
  return out;
}

/** Where the next ship takes shape: on the slip in front of the Shipyard, or for boats, on the beach beside the quay. `out` is where it floats free. */
export function slipway(h: Harbour, role: Role, length: number): { x: number; z: number; r: number; out: Vec } {
  const y = role === 'boat' ? undefined : h.plots.find((q) => q.what === 'yard' && h.works?.plot !== q);
  if (y) return { ...at(y, y.r, 0, 3 + length / 2), r: y.r, out: at(y, y.r, 0, 17 + length / 2) };
  const x = -quayWidth(h) / 2 - 5; return { ...at(h, h.dir, x, 2 + length * 0.3), r: h.dir, out: at(h, h.dir, x, 18 + length / 2) };
}

export const fits = (b: Berth, role: Role) => !b.small || role === 'boat';
