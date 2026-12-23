import { fbm, noise, Rng } from './rng';
import { clamp, smooth, type FactionId, type Harbour, type Vec } from './types';

export const WORLD = 1000;
export const HALF = WORLD / 2;
export const HN = 501;
export const HCELL = WORLD / (HN - 1);
export const NAV = 200;
export const NCELL = WORLD / NAV;

export interface IslandDef { x: number; z: number; r: number; sx?: number; rot?: number; peak?: number; dry?: number }
export interface HarbourDef { island: number; angle: number; faction: FactionId; name: string; hq?: boolean; hall?: number; tower?: number; yard?: number; market?: number; garrison?: number; moorage?: number; workshop?: number; smithy?: number; sea?: number; war?: number; school?: number }
export interface MapDef { seed: number; islands: IslandDef[]; harbours: HarbourDef[]; shoals?: Vec[]; amber?: Vec[]; chests?: Vec[] }

export class GameMap {
  height = new Float32Array(HN * HN);
  blocked = new Uint8Array(NAV * NAV);
  cost = new Float32Array(NAV * NAV);
  harbours: Harbour[] = [];
  private g = new Float32Array(NAV * NAV);
  private from = new Int32Array(NAV * NAV);
  private stamp = new Int32Array(NAV * NAV);
  private closed = new Int32Array(NAV * NAV);
  private run = 0;

  constructor(public def: MapDef) {
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++)
      this.height[j * HN + i] = this.raw(i * HCELL - HALF, j * HCELL - HALF);
    this.buildNav();
    def.harbours.forEach((h, i) => this.placeHarbour(h, i));
    this.buildNav();
    for (const h of this.harbours) h.dock = this.nearestOpen(h.dock);
  }

  private raw(x: number, z: number) {
    const s = this.def.seed;
    const wx = x + (fbm(x * 0.012 + s, z * 0.012, 3) - 0.5) * 62;
    const wz = z + (fbm(x * 0.012 - 40, z * 0.012 + s, 3) - 0.5) * 62;
    let best = -1;
    let peak = 20;
    for (const d of this.def.islands) {
      const c = Math.cos(d.rot ?? 0), n = Math.sin(d.rot ?? 0);
      const dx = wx - d.x, dz = wz - d.z;
      const u = (dx * c + dz * n) / (d.sx ?? 1), v = -dx * n + dz * c;
      const k = 1 - Math.hypot(u, v) / d.r;
      if (k > best) { best = k; peak = d.peak ?? 20; }
    }
    if (best < 0) return -clamp(2 + -best * 16 + fbm(x * 0.02, z * 0.02, 3) * 5, 0, 22);
    const rough = fbm(x * 0.03 + s, z * 0.03 - s, 5);
    const ridge = 1 - Math.abs(2 * noise(x * 0.028 + s * 3, z * 0.028) - 1);
    const shore = smooth(0, 0.1, best);
    const inner = smooth(0.2, 0.75, best);
    return -2 + shore * 4.4 + best * 3 + inner * peak * (0.25 + rough * 0.7 + ridge * ridge * 0.55);
  }

  h(x: number, z: number) {
    const fx = clamp((x + HALF) / HCELL, 0, HN - 1.001), fz = clamp((z + HALF) / HCELL, 0, HN - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, H = this.height, k = j * HN + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + HN] * (1 - u) + H[k + HN + 1] * u) * v;
  }

  private placeHarbour(d: HarbourDef, id: number) {
    const isl = this.def.islands[d.island];
    const sx = Math.sin(d.angle), sz = Math.cos(d.angle);
    let t = 0;
    while (t < 400 && !(this.h(isl.x + sx * t, isl.z + sz * t) < 0.4 && this.h(isl.x + sx * (t + 8), isl.z + sz * (t + 8)) < 0)) t += 1;
    const x = isl.x + sx * (t - 4), z = isl.z + sz * (t - 4);
    const R = d.hq ? 46 : 34;
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
      const px = i * HCELL - HALF, pz = j * HCELL - HALF;
      const cx = x - sx * R * 0.55, cz = z - sz * R * 0.55;
      const q = Math.hypot(px - cx, pz - cz);
      if (q > R * 1.5) continue;
      const k = j * HN + i;
      const ahead = (px - x) * sx + (pz - z) * sz;
      if (ahead < 0) {
        const level = 2.3 + clamp(-ahead / R, 0, 1.4) * 2.6;
        const w = 1 - smooth(R * 0.75, R * 1.35, q);
        this.height[k] += (level - this.height[k]) * w;
      } else {
        const side = Math.abs((px - x) * sz - (pz - z) * sx);
        if (side < 26 && ahead > 3 && this.height[k] > -6) this.height[k] = Math.min(this.height[k], -Math.min(6, ahead * 0.6));
      }
    }
    let q = 12;
    while (q < 90 && this.isBlocked(x + sx * q, z + sz * q)) q += 2;
    const tower = d.tower ?? (d.hq ? 2 : 1);
    this.harbours.push({
      id, name: d.name, faction: d.faction, hq: !!d.hq, x, z, dir: d.angle,
      dock: { x: x + sx * (q + 6), z: z + sz * (q + 6) },
      maxHp: 250 + tower * 200 + (d.hq ? 250 : 0), hp: 250 + tower * 200 + (d.hq ? 250 : 0),
      maxGarrison: d.garrison ?? (d.hq ? 70 : 30), garrison: d.garrison ?? (d.hq ? 70 : 30),
      tower, yard: d.yard ?? 0, market: d.market ?? 0, moorage: d.moorage ?? 0, workshop: d.workshop ?? 0, smithy: d.smithy ?? 0, sea: d.sea ?? 0, war: d.war ?? 0, school: d.school ?? 0, works: null, plots: [], hall: d.hall ?? 0,
      reload: 0, lastHitAt: -99, queue: [], rally: null,
    });
  }

  private buildNav() {
    for (let j = 0; j < NAV; j++) for (let i = 0; i < NAV; i++) {
      const x = (i + 0.5) * NCELL - HALF, z = (j + 0.5) * NCELL - HALF;
      let near = -99;
      for (let a = 0; a < 8; a++) near = Math.max(near, this.h(x + Math.sin(a * 0.785) * 5, z + Math.cos(a * 0.785) * 5));
      near = Math.max(near, this.h(x, z));
      let wide = near;
      for (let a = 0; a < 8; a++) wide = Math.max(wide, this.h(x + Math.sin(a * 0.785) * 12, z + Math.cos(a * 0.785) * 12));
      const edge = i < 3 || j < 3 || i >= NAV - 3 || j >= NAV - 3;
      this.blocked[j * NAV + i] = near > -1 || edge ? 1 : 0;
      this.cost[j * NAV + i] = wide > -1 ? 2.2 : 1;
    }
  }

  cell(x: number, z: number) {
    return clamp(((z + HALF) / NCELL) | 0, 0, NAV - 1) * NAV + clamp(((x + HALF) / NCELL) | 0, 0, NAV - 1);
  }
  isBlocked(x: number, z: number) { return this.blocked[this.cell(x, z)] === 1; }
  center(c: number): Vec { return { x: ((c % NAV) + 0.5) * NCELL - HALF, z: (((c / NAV) | 0) + 0.5) * NCELL - HALF }; }

  private seas: Int32Array | null = null;
  /** Whether a ship can sail between two places. */
  joined(a: Vec, b: Vec) {
    if (!this.seas) {
      const L = this.seas = new Int32Array(NAV * NAV); let n = 0;
      for (let i = 0; i < L.length; i++) if (!L[i] && !this.blocked[i]) { const q = [i]; L[i] = ++n; while (q.length) { const c = q.pop()!, x = c % NAV; for (const k of [x > 0 ? c - 1 : -1, x < NAV - 1 ? c + 1 : -1, c - NAV, c + NAV]) if (k >= 0 && k < L.length && !L[k] && !this.blocked[k]) { L[k] = n; q.push(k); } } }
    }
    const A = this.nearestOpen(a), B = this.nearestOpen(b); return this.seas[this.cell(A.x, A.z)] === this.seas[this.cell(B.x, B.z)];
  }
  nearestOpen(p: Vec): Vec {
    if (!this.isBlocked(p.x, p.z)) return { x: p.x, z: p.z };
    for (let r = NCELL; r < 260; r += NCELL) {
      const n = Math.max(8, Math.round((r * 6.28) / NCELL));
      for (let a = 0; a < n; a++) {
        const x = p.x + Math.sin((a / n) * 6.283) * r, z = p.z + Math.cos((a / n) * 6.283) * r;
        if (!this.isBlocked(x, z)) return { x, z };
      }
    }
    return { x: 0, z: 0 };
  }

  clear(a: Vec, b: Vec) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 2.5);
    for (let i = 1; i <= n; i++) if (this.isBlocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  }

  path(a: Vec, b: Vec): Vec[] {
    const s = this.cell(...xz(this.nearestOpen(a))), goal = this.nearestOpen(b), e = this.cell(goal.x, goal.z);
    if (s === e || this.clear(a, goal)) return [goal];
    const run = ++this.run, { g, from, stamp, closed, blocked, cost } = this;
    const ex = e % NAV, ez = (e / NAV) | 0;
    const H = (c: number) => { const dx = Math.abs((c % NAV) - ex), dz = Math.abs(((c / NAV) | 0) - ez); return dx + dz - 0.586 * Math.min(dx, dz); };
    const heap: number[] = [], key: number[] = [];
    const push = (c: number, f: number) => {
      let i = heap.length; heap.push(c); key.push(f);
      while (i > 0) { const p = (i - 1) >> 1; if (key[p] <= f) break; heap[i] = heap[p]; key[i] = key[p]; i = p; }
      heap[i] = c; key[i] = f;
    };
    const pop = () => {
      const top = heap[0], c = heap.pop()!, f = key.pop()!, n = heap.length;
      if (n) {
        let i = 0;
        for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && key[k + 1] < key[k]) k++; if (key[k] >= f) break; heap[i] = heap[k]; key[i] = key[k]; i = k; }
        heap[i] = c; key[i] = f;
      }
      return top;
    };
    g[s] = 0; stamp[s] = run; from[s] = -1; push(s, H(s));
    let found = false;
    while (heap.length) {
      const c = pop();
      if (c === e) { found = true; break; }
      if (closed[c] === run) continue;
      closed[c] = run;
      const cx = c % NAV;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, n = c + dz * NAV + dx;
        if (nx < 0 || nx >= NAV || n < 0 || n >= NAV * NAV || blocked[n]) continue;
        if (dx && dz && (blocked[c + dx] || blocked[c + dz * NAV])) continue;
        const ng = g[c] + (dx && dz ? 1.414 : 1) * cost[n];
        if (stamp[n] !== run || ng < g[n]) { g[n] = ng; stamp[n] = run; from[n] = c; push(n, ng + H(n)); }
      }
    }
    if (!found) return [goal];
    const cells: Vec[] = [goal];
    for (let c = from[e]; c >= 0 && c !== s; c = from[c]) cells.push(this.center(c));
    cells.reverse();
    const out: Vec[] = [];
    let cur: Vec = a, i = 0;
    while (i < cells.length) {
      let k = Math.min(cells.length - 1, i + 40);
      while (k > i && !this.clear(cur, cells[k])) k--;
      out.push(cells[k]); cur = cells[k]; i = k + 1;
    }
    return out;
  }

  randomWater(rng: Rng, near?: Vec, r = 400): Vec {
    for (let i = 0; i < 200; i++) {
      const p = near ? { x: near.x + rng.range(-r, r), z: near.z + rng.range(-r, r) } : { x: rng.range(-430, 430), z: rng.range(-430, 430) };
      if (Math.abs(p.x) < 460 && Math.abs(p.z) < 460 && !this.isBlocked(p.x, p.z)) return p;
    }
    return this.nearestOpen(near ?? { x: 0, z: 0 });
  }
}
const xz = (v: Vec): [number, number] => [v.x, v.z];
