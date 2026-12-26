import { fbm, noise, Rng } from './rng';
import type { Solid } from './berths';
import { clamp, smooth, type FactionId, type Harbour, type Vec } from './types';

export const WORLD = 1000;
export const HALF = WORLD / 2;
export const HN = 501;
export const HCELL = WORLD / (HN - 1);
export const NAV = 400;
export const NCELL = WORLD / NAV;
/** Where ships wait off a harbour, measured from the quay. */
export const ROADS = 44;

type Profile = 'cove' | 'ridge' | 'twins' | 'cape' | 'caldera';
export interface IslandDef { x: number; z: number; r: number; sx?: number; rot?: number; peak?: number; dry?: number; profile?: Profile; landing?: number }

/** Carve bays out of the original footprint; never close an existing sea lane. */
function carve(profile: Profile, u: number, v: number, radius: number) {
  switch (profile) {
    case 'cove': return Math.max(0, 1 - radius + .59 - Math.hypot(u*.9, v-.88));
    case 'twins': return .59 * (1 - smooth(0,.58,Math.abs(u+.12))) * Math.abs(v);
    case 'ridge': return .73 * Math.abs(v + .21*Math.sin(u*4));
    case 'cape': return Math.max(0, .55*u + Math.abs(v)*1.26 - radius);
    case 'caldera': return Math.max(0, 1 - radius + .42 - Math.hypot(u-.26,v+.74));
  }
}
export interface HarbourDef { island: number; angle: number; faction: FactionId; name: string; hq?: boolean; hall?: number; tower?: number; yard?: number; market?: number; garrison?: number; moorage?: number; workshop?: number; smithy?: number; sea?: number; war?: number; school?: number }
export interface MapDef { sandbar?: { width: number; northOf: number }; seed: number; islands: IslandDef[]; harbours: HarbourDef[]; shoals?: Vec[]; amber?: Vec[]; chests?: Vec[] }

export class GameMap {
  height = new Float32Array(HN * HN);
  aridity = new Float32Array(HN * HN);
  private islands;
  blocked = new Uint8Array(NAV * NAV);
  solids: Solid[] = [];
  private land = new Uint8Array(NAV * NAV);
  cost = new Float32Array(NAV * NAV);
  harbours: Harbour[] = [];
  private g = new Float32Array(NAV * NAV);
  private from = new Int32Array(NAV * NAV);
  private stamp = new Int32Array(NAV * NAV);
  private closed = new Int32Array(NAV * NAV);
  private run = 0;
  private deepWater?: Uint8Array<ArrayBuffer>;

  constructor(public def: MapDef) {
    this.islands = def.islands.map((d,i) => {
      const a = d.landing ?? def.harbours.find(h => h.island === i)?.angle;
      return { ...d, c: Math.cos(d.rot ?? 0), n: Math.sin(d.rot ?? 0),
        approach: a == null ? null : { x: Math.sin(a), z: Math.cos(a) } };
    });
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
      const x = i * HCELL - HALF, z = j * HCELL - HALF;
      const shelf = smooth(HALF - 28, HALF - 2, Math.max(Math.abs(x), Math.abs(z)));
      const depth = this.raw(x, z, j * HN + i);
      const bar = def.sandbar;
      const shore = bar ? Math.max(Math.abs(x) - bar.width, z - bar.northOf) + Math.sin(.05 * z) * 5 : 100;
      const sand = depth + (1 - smooth(-16, 16, shore)) * Math.max(0, -3.6 + .6 * Math.sin(x * .18 + z * .04) - depth);
      this.height[j * HN + i] = sand * (1 - shelf) - 20 * shelf;
    }
    this.buildNav();
    def.harbours.forEach((h, i) => this.placeHarbour(h, i));
    this.buildNav();
  }

  dryAt(x: number, z: number) {
    const index = (p: number) => clamp(Math.round((p + HALF)/HCELL), 0, HN-1);
    return this.aridity[index(z)*HN + index(x)];
  }

  private raw(x: number, z: number, cell: number) {
    const s = this.def.seed;
    const wx = x + (fbm(x * 0.012 + s, z * 0.012, 3) - 0.5) * 62;
    const wz = z + (fbm(x * 0.012 - 40, z * 0.012 + s, 3) - 0.5) * 62;
    let best = -1;
    let peak = 20;
    for (const d of this.islands) {
      const { c, n, approach } = d;
      const dx = wx - d.x, dz = wz - d.z;
      const u = (dx * c + dz * n) / (d.sx ?? 1), v = -dx * n + dz * c;
      const radius = Math.hypot(u, v) / d.r;
      if (1 - radius <= best) continue;
      let k = 1 - radius;
      if (d.profile) {
        const facing = approach ? ((x-d.x)*approach.x + (z-d.z)*approach.z) / Math.max(1, Math.hypot(x-d.x,z-d.z)) : -1;
        const weight = (1-smooth(.55,.84,facing)) * (1-smooth(1,1.55,radius));
        k -= weight * carve(d.profile,u/d.r,v/d.r,radius);
      }
      if (k > best) {
        best = k;
        peak = d.peak ?? 20;
        if (d.profile === 'caldera') peak *= .09 + 1.35 * smooth(.13,.44,radius);
        if (d.profile === 'twins') peak *= .32 + .94 * smooth(.03,.42,Math.abs(u/d.r));
        if (d.profile === 'cove') peak *= .63;
        this.aridity[cell] = d.dry ?? .5;
      }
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

  /** Counts changes to the shape of the land. */
  version = 0;
  /** Levels the ground for a harbour and deepens the water in front of it. */
  level(x: number, z: number, dir: number, R: number) {
    const sx = Math.sin(dir), sz = Math.cos(dir); this.version++;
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
        if (side < 30 && ahead > 3 && ahead < 60 && this.height[k] > -6) this.height[k] = Math.min(this.height[k], -Math.min(6, ahead * 0.6));
      }
    }
  }
  /** Prepares a stretch of coast for a new settlement. */
  settle(x: number, z: number, dir: number) { this.level(x, z, dir, 34); this.buildNav(); this.setSolids(this.solids); }

  private placeHarbour(d: HarbourDef, id: number) {
    const isl = this.def.islands[d.island];
    const sx = Math.sin(d.angle), sz = Math.cos(d.angle);
    let t = 0;
    while (t < 400 && !(this.h(isl.x + sx * t, isl.z + sz * t) < 0.4 && this.h(isl.x + sx * (t + 8), isl.z + sz * (t + 8)) < 0)) t += 1;
    const x = isl.x + sx * (t - 4), z = isl.z + sz * (t - 4);
    this.level(x, z, d.angle, d.hq ? 46 : 34);
    const tower = d.tower ?? (d.hq ? 2 : 1);
    this.harbours.push({
      id, name: d.name, faction: d.faction, hq: !!d.hq, big: !!d.hq, x, z, dir: d.angle,
      dock: { x: x + sx * ROADS, z: z + sz * ROADS },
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
      const edge = i < 6 || j < 6 || i >= NAV - 6 || j >= NAV - 6;
      this.land[j * NAV + i] = this.blocked[j * NAV + i] = near > -1 || edge ? 1 : 0;
      this.cost[j * NAV + i] = wide > -1 ? 2.2 : 1;
    }
  }

  /** Puts piers and moorages in the water, so routes go around them. */
  setSolids(list: Solid[]) {
    this.deepWater = undefined;
    this.solids = list; this.blocked.set(this.land); this.seas = null;
    for (const s of list) {
      const R = Math.hypot(s.w, s.l) / 2 + 5, c = Math.cos(s.r), n = Math.sin(s.r);
      for (let z = s.z - R; z <= s.z + R; z += NCELL) for (let x = s.x - R; x <= s.x + R; x += NCELL) { const k = this.cell(x, z), q = this.center(k), dx = q.x - s.x, dz = q.z - s.z; if (Math.abs(dx * c - dz * n) < s.w / 2 + 4.4 && Math.abs(dx * n + dz * c) < s.l / 2 + 4.4) this.blocked[k] = 1; }
    }
  }
  /** Deep enough for a ship, whatever is built there. */
  deep(p: Vec) { return !this.land[this.cell(p.x, p.z)]; }
  /** How far a point is inside something solid, and the shortest way out. */
  inside(x: number, z: number, room: number): Vec | null {
    for (const s of this.solids) {
      if (s.soft) continue; const dx = x - s.x, dz = z - s.z; if (Math.abs(dx) + Math.abs(dz) > 60) continue;
      const c = Math.cos(s.r), n = Math.sin(s.r), u = dx * c - dz * n, v = dx * n + dz * c, pu = s.w / 2 + room - Math.abs(u), pv = s.l / 2 + room - Math.abs(v); if (pu <= 0 || pv <= 0) continue;
      const a = pu < pv ? Math.sign(u || 1) * pu : 0, b = pu < pv ? 0 : Math.sign(v || 1) * pv; return { x: a * c + b * n, z: -a * n + b * c };
    }
    return null;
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
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 1.25);
    for (let i = 1; i <= n; i++) if (this.isBlocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  }

  path(a: Vec, b: Vec, deep = false): Vec[] {
    const bar = this.def.sandbar;
    if (!deep || !bar) return this.route(a, b);
    const saved = this.blocked;
    if (!this.deepWater) {
      this.deepWater = saved.slice();
      for (let i = 0; i < this.deepWater.length; i++) {
        const p = this.center(i);
        if (Math.abs(p.x) < bar.width && p.z < bar.northOf) this.deepWater[i] = 1;
      }
    }
    this.blocked = this.deepWater;
    try {
      return this.route(a, b);
    } finally { this.blocked = saved; }
  }

  private route(a: Vec, b: Vec): Vec[] {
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
      let k = Math.min(cells.length - 1, i + 80);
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
