import type { Role } from '../sim/types';

/** The pen, emblems and hull drawings behind the interface. Everything returns SVG markup. */
export const INK = '#130b16', BONE = '#fbf1db', LEAF = 'url(#leaf)', GOLD = '#f7c65a', RED = '#ff7a4f', VIOLET = '#c9b6ff', PALE = '#cfc4b4';
export type P = [number, number];
export const DEFS = `<svg width="0" height="0" style="position:absolute"><defs><pattern id="leaf" width="46" height="38" patternUnits="userSpaceOnUse"><rect width="46" height="38" fill="#f3bd4c"/><path fill="#ffdf8e" d="M0 0L13 2 9 11 0 9zM22 5L35 1 40 12 27 15zM8 21L20 18 23 29 11 32zM33 25L46 22 46 33 36 36z"/><path fill="#d9952f" d="M14 7L20 9 17 15 12 13zM38 14L45 16 41 21zM1 29L7 27 6 36 0 37zM25 31L31 30 29 37z"/></pattern><filter id="rough" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="1.9"/></filter></defs></svg>`;

let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
export function spline(p: P[], step = 5): P[] {
  if (p.length < 3) { const [a, b] = p, n = Math.max(2, (Math.hypot(b[0] - a[0], b[1] - a[1]) / step) | 0); return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]); }
  const o: P[] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], d = p[i + 2] ?? c, n = Math.max(2, (Math.hypot(c[0] - b[0], c[1] - b[1]) / step) | 0);
    for (let k = 0; k < n; k++) { const t = k / n, q = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t); o.push([q(0), q(1)]); }
  }
  o.push(p[p.length - 1]); return o;
}
export const taper = (t: number) => Math.max(0, Math.min(1, t * 7, (1 - t) * 7)) ** 0.6, even = () => 1;
/** A pen stroke of changing width, as a filled outline. */
export function brush(pts: P[], w: number, prof: (t: number) => number = taper, wob = 0.35) {
  sd = Math.abs((pts[0][0] * 31 + pts[0][1] * 17) | 0) + 11; const s = spline(pts), n = s.length - 1, L: P[] = [], R: P[] = []; let k = 0;
  s.forEach((p, i) => { const a = s[Math.max(0, i - 1)], b = s[Math.min(n, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; k = k * 0.6 + (rnd() - 0.5) * wob; const h = Math.max(0.35, (w * prof(i / n) * (1 + k)) / 2), x = (-(b[1] - a[1]) / l) * h, y = ((b[0] - a[0]) / l) * h; L.push([p[0] + x, p[1] + y]); R.push([p[0] - x, p[1] - y]); });
  return 'M' + L.concat(R.reverse()).map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
}
/** Each mark has its own dark contour, which keeps it legible on foam, cloud and fire. */
export const wet = (d: string, fill = BONE, h = 4) => `<path d="${d}" fill="${INK}" stroke="${INK}" stroke-width="${h}" stroke-linejoin="round" opacity=".82"/><path d="${d}" fill="${fill}"/>`;
export const line = (d: string, c = BONE, w = 2, h = 4.5, x = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + h}" stroke-linecap="round" stroke-linejoin="round" opacity=".82"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${x}/>`;
export const star = (x: number, y: number, r: number, f = LEAF, hollow = false) => { const q = r * 0.27, d = `M${x} ${y - r}L${x + q} ${y - q}L${x + r} ${y}L${x + q} ${y + q}L${x} ${y + r}L${x - q} ${y + q}L${x - r} ${y}L${x - q} ${y - q}Z`; return hollow ? line(d, '#d8ccb8', 1.4, 3) : wet(d, f, 4); };
export const at = (x: number, y: number, s: string, k = 1) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k})">${s}</g>`;
export const svg = (w: number, h: number, body: string, style = '') => `<svg width="${w}" height="${h}" style="${style}">${body}</svg>`;

export const IC: Record<string, (c: string) => string> = {
fight: (c) => line('M-10 11L8 -8M10 11L-8 -8',c)+wet('M13 -13L10 -4 4.500 -10zM-13 -13L-10 -4 -4.500 -10z',c,3.500),
board: (c) => line('M-12 7L7 -11M-6 13L12 -5M-8 4L-3 10M-3 -1L2 5M2 -6L7 0',c)+line('M7 -11c4 -3 8 1 5 6',c),
ram: (c) => line('M-13 -5C-5 -3 0 -4 3 -11C5 -6 4 -3 4 0L14 3 4 6C-1 9 -7 9 -13 8M-9 2h7',c),
escort: (c) => line('M0 -12c4 2 8 3 11 3 0 11 -4 18 -11 22 -7 -4 -11 -11 -11 -22 3 0 7 -1 11 -3zM-5 6L0 -5 5 6',c),
patrol: (c) => line('M-12 3C-11 -9 3 -12 9 -5M9 -5l1 -7M9 -5l-7 0M12 -1C11 11 -3 13 -9 6M-9 6l-1 7M-9 6l7 0',c),
hold: (c) => line('M0 -6V12M-6 -3H6M-11 3C-9 10 -5 12 0 12 5 12 9 10 11 3M-11 3l-2 4M11 3l2 4M0 -12a3 3 0 1 0 .01 0',c),
repair: (c) => line('M-11 12L2 -1',c,3)+line('M-3 -7L7 3 12 -2 2 -12z',c),
form: (c) => [[0,-8],[-7,0],[7,0],[-13,8],[13,8]].map(([x,y])=>wet(`M${x} ${y-6}q3.500 5 0 10q-3.500 -5 0 -10z`,c,3)).join(''),
pots: (c) => line('M-6 0C-10 6 -5 13 0 13 5 13 10 6 6 0zM-3.500 0V-3H3.500V0',c)+wet('M0 -5C-5 -8 -1 -10 -1 -15 5 -11 5 -7 0 -5z',c,3),
coin: (c) => line('M0 -12a12 12 0 1 0 .01 0',c)+line('M-6 -5C-3 -8 -1 -5 0 -3 1 -5 3 -8 6 -5M-6 -5C-7 3 -4 8 0 9 4 8 7 3 6 -5M0 -3V2',c,1.8,3)+`<circle cx="-3" cy="-2.500" r="1.500" fill="${BONE}"/><circle cx="3" cy="-2.500" r="1.500" fill="${BONE}"/>`,
amph: (c) => line('M-3 -12H3M-3 -12V-7C-9 -4 -8 5 -1.500 12H1.500C8 5 9 -4 3 -7V-12M-3 -10C-8 -11 -9 -7 -7 -3M3 -10C8 -11 9 -7 7 -3',c)+line('M-6 0H6',c,1.500,2),
quill: (c) => line('M-11 13L-6 7M-6 7C-7 -3 1 -11 13 -13 12 -2 5 7 -6 7L6 -6M-1 1.500h5M2 -2.500h5',c),
  wind: (c) => line('M0 -15V13M0 13L-6 5M0 13L6 5M0 -15l-5 -4M0 -10l-5 -4M0 -5l-5 -4M0 -15l5 -4M0 -10l5 -4M0 -5l5 -4', c),
};

// ---------- ships, seen from the side and inked from stern to prow by condition
interface Rig { a: number; b: number; m: number[]; o: number; s?: number; deep?: number; ram?: number; x?: 'spears' | 'cat' | 'siphon' | 'round' | 'tower' }
const RIGS: Record<Role, Rig> = {
  siege: { a: 3, b: 57, m: [21], o: 9, x: 'cat', deep: 3 },
  scout: { a: 11, b: 51, m: [32], o: 5, s: 0.85 }, boarder: { a: 7, b: 55, m: [28], o: 7, x: 'spears' }, ram: { a: 4, b: 57, m: [27], o: 10, ram: 6 }, bomber: { a: 9, b: 53, m: [], o: 4, x: 'cat', deep: 2 },
  fire: { a: 7, b: 54, m: [20], o: 6, s: 0.85, x: 'siphon' }, boat: { a: 16, b: 46, m: [31], o: 3, s: 0.7 }, trader: { a: 10, b: 53, m: [31], o: 0, s: 1.2, deep: 3, x: 'round' }, flagship: { a: 2, b: 59, m: [22, 43], o: 12, ram: 5, x: 'tower' }, monster: { a: 7, b: 55, m: [], o: 0 },
};
export function hull(role: Role, f = 1, c = BONE, id = 'x', lw = 1.5) {
  const T = RIGS[role], { a, b } = T, D = 30 + (T.deep ?? 0), r = T.ram ?? (T.x === 'round' ? 0 : 3), S = T.s ?? 1;
  const H = T.x === 'round' ? `M${a} 15C${a + 2} 29 ${a + 10} ${D} 32 ${D}S${b - 1} 28 ${b + 2} 13C${b - 8} 21 ${a + 12} 23 ${a} 15Z` : `M${a} 18C${a + 1} 26 ${a + 5} ${D} ${a + 11} ${D}L${b + r} ${D}L${b - 1} 25L${b + 2} 15C${b - 7} 22 ${a + 14} 23 ${a} 18Z`;
  let o = ''; for (let i = 0; i < T.o; i++) o += `M${(a + 13 + (i * (b - a - 20)) / T.o).toFixed(1)} 27l-4 8`;
  let rig = `M${a} 18C${a - 3} 11 ${a + 1} 6 ${a + 7} 8`, sail = '';
  T.m.forEach((m, i) => { const k = S * (i ? 0.7 : 1), n = (v: number) => v.toFixed(1); rig += `M${m} ${n(20 - 21 * k)}V21`; sail += `M${n(m - 9 * k)} ${n(19 - 18 * k)}L${n(m + 8 * k)} ${n(19 - 18 * k)}C${n(m + 13 * k)} ${n(19 - 12 * k)} ${n(m + 12 * k)} ${n(19 - 7 * k)} ${n(m + 8 * k)} 17.5L${n(m - 8 * k)} 17.5C${n(m - 4 * k)} ${n(19 - 8 * k)} ${n(m - 5 * k)} ${n(19 - 12 * k)} ${n(m - 9 * k)} ${n(19 - 18 * k)}Z`; });
  rig += { spears: 'M42 21V9M46 20V8M50 19V7', cat: 'M22 21L30 11L38 21M26 18L46 4M46 4l3 4', siphon: 'M34 21V12L50 8M34 15h6', tower: 'M7 17V9H14V18', round: '' }[T.x ?? 'round'];
  return (o ? line(o, c, 1.1, 2.6) : '') + wet(H, INK, 4) + line(rig, c, lw, 3) + (sail ? wet(sail, INK, 3) + `<path d="${sail}" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="${lw}" stroke-linejoin="round"/>` : '')
    + `<clipPath id="h${id}"><rect x="-6" y="0" width="${(a + 6 + (b - a + 4) * f).toFixed(1)}" height="50"/></clipPath><path d="${H}" fill="${c}" clip-path="url(#h${id})"/><path d="${H}" fill="none" stroke="${c}" stroke-width="${lw}" stroke-linejoin="round"/>` + (T.x === 'siphon' ? wet('M51 9C56 3 58 9 64 3 62 11 57 13 51 9z', RED, 3) : '');
}
export const flame = (x: number, y: number, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><g class="lick">${wet('M0 0C-8 -3 -6 -9 -2 -12 -2 -9 0 -9 1 -15 7 -10 8 -3 0 0z', RED, 3.5)}</g></g>`;
export const pip = (x: number, y: number, c: string) => wet(`M${x - 5} ${y}C${x - 3} ${y + 8} ${x + 3} ${y + 8} ${x + 5} ${y}zM${x - 0.7} ${y - 1}v-5h1.4v5z`, c, 3);

// ---------- doctrines as constellations
export interface Sign { stars: P[]; ed: P[]; top: number; end: number; main: number[] }
const KNOWN: Record<string, Sign> = {
  'repair-when-hurt': { stars: [[-20, -6], [-6, -22], [10, -8], [-4, 8], [3, 0], [20, 20]], ed: [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5]], top: 1, end: 5, main: [1, 5] },
  'board-and-bombard': { stars: [[0, -27], [0, -6], [0, 18], [-20, 4], [-13, 17], [20, 4], [13, 17]], ed: [[0, 1], [1, 2], [2, 4], [4, 3], [2, 6], [6, 5]], top: 0, end: 2, main: [0, 2] },
  'standard-orders': { stars: [[-24, 10], [-12, -5], [0, -20], [12, -5], [24, 10], [0, 16]], ed: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5]], top: 2, end: 5, main: [2] },
  hammer: { stars: [[-20, -20], [2, -8], [22, 8], [2, 18], [-14, 10]], ed: [[0, 1], [1, 2], [2, 3], [3, 4]], top: 0, end: 3, main: [0, 2] },
  'protect-region': { stars: [[0, -24], [20, -12], [16, 10], [0, 24], [-16, 10], [-20, -12]], ed: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], top: 0, end: 3, main: [0, 3] },
  'stand-off': { stars: [[-24, -4], [-6, -16], [14, -12], [18, 4], [4, 8], [0, 24]], ed: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], top: 1, end: 5, main: [1, 5] },
};
const signs = new Map<string, Sign>();
/** Doctrines without a drawn figure get one from their id, so each keeps the same stars. */
export function sign(id: string): Sign {
  if (KNOWN[id]) return KNOWN[id]; let s = signs.get(id); if (s) return s;
  sd = 7; for (const c of id) sd = ((sd * 31 + c.charCodeAt(0)) % 2147483646) + 1; for (let i = 0; i < 4; i++) rnd();
  const n = 4 + Math.floor(rnd() * 3), stars: P[] = Array.from({ length: n }, (_, i) => [Math.round((i % 2 ? 1 : -1) * (6 + rnd() * 16)), Math.round(-24 + (48 * i) / (n - 1))]), ed: P[] = stars.slice(1).map((_, i) => [i, i + 1]); if (rnd() > 0.5) ed.push([0, 2]);
  s = { stars, ed, top: 0, end: n - 1, main: [0, Math.floor(1 + rnd() * (n - 2))] }; signs.set(id, s); return s;
}
export const glyph = (d: Sign, off = false) => d.ed.map(([a, b]) => line(`M${d.stars[a]}L${d.stars[b]}`, off ? PALE : BONE, off ? 1 : 1.7, 3.5, off ? 'stroke-dasharray="1 5"' : '')).join('') + d.stars.map((p, i) => star(p[0], p[1], d.main.includes(i) ? 9.5 : 6.5, d.main.includes(i) ? LEAF : BONE, off)).join('');
export const eye = wet('M-27 1C-14 -15 10 -17 27 0 12 13 -13 14 -27 1z', LEAF, 5) + `<path d="M-20 1C-10 -9 8 -11 19 0 8 8 -10 9 -20 1z" fill="${INK}"/><circle r="7.5" cy="-1" fill="${BONE}"/><circle r="4" cy="-1" fill="${INK}"/>` + line('M-24 -14C-10 -25 12 -25 25 -13M-27 1C-31 4 -33 9 -30 13', LEAF, 2.6);
export const underline = `url('data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 5" preserveAspectRatio="none"><path d="M0 3Q30 1 60 2.5T100 2L100 3.5Q60 4.5 30 3.5T0 4z" fill="#f7c65a"/></svg>')}')`;

// ---------- washes: the sea darkens where ink gathers
const N = 128, nz = new Float32Array(N * N); sd = 99; for (let i = 0; i < N * N; i++) nz[i] = rnd();
const vn = (x: number, y: number) => { const a = Math.floor(x), b = Math.floor(y); let u = x - a, v = y - b; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const g = (i: number, j: number) => nz[(((j % N) + N) % N) * N + (((i % N) + N) % N)]; return (g(a, b) * (1 - u) + g(a + 1, b) * u) * (1 - v) + (g(a, b + 1) * (1 - u) + g(a + 1, b + 1) * u) * v; };
const fbm = (x: number, y: number) => vn(x, y) * 0.5 + vn(x * 2.1, y * 2.1) * 0.27 + vn(x * 4.3, y * 4.3) * 0.15 + vn(x * 9, y * 9) * 0.08;
export function wash(w: number, h: number, f = 60, edge = false, seed = 0) {
  const c = document.createElement('canvas'), W = (c.width = w >> 1), H = (c.height = h >> 1), g = c.getContext('2d')!, im = g.createImageData(W, H), d = im.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const X = i * 2, Y = j * 2, m = Math.min(X, Y, w - X, h - Y), cx = Math.max(0, f - X, X - w + f), cy = Math.max(0, f - Y, Y - h + f), dd = cx || cy ? f - Math.hypot(cx, cy) : m, n = edge ? fbm((X + seed) / 88, (Y + seed) / 60) : fbm((X + seed) / 52, (Y + seed) / 52);
    let t = (dd / f) * (edge ? 1.15 : 1.25) + (n - 0.5) * (edge ? 1.7 : 1.1) - 0.08; t = Math.max(0, Math.min(1, edge ? t * 2.3 - 0.42 + (fbm(X / 7, Y / 7) - 0.5) * 0.5 : t)); t = t * t * (3 - 2 * t); if (edge) t *= Math.min(1, m / 18);
    const a = t * (edge ? 0.92 : 0.86 + 0.14 * n), q = (j * W + i) * 4; d[q] = 19; d[q + 1] = 11; d[q + 2] = 22; d[q + 3] = Math.min(255, a * 255);
  }
  g.putImageData(im, 0, 0); return `url(${c.toDataURL()})`;
}
const stamps = new Map<string, HTMLImageElement>();
/** An emblem as an image, for drawing on the overlay canvas. */
export function stamp(k: string, c: string) { const id = k + c; let i = stamps.get(id); if (!i) { i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="-20 -20 40 40">${IC[k](c)}</svg>`); stamps.set(id, i); } return i; }
