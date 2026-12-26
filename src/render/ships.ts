import * as THREE from 'three';
import { FACTIONS } from '../sim/defs';
import { Rng } from '../sim/rng';
import type { FactionId, Role, Ship } from '../sim/types';
import { tint, type Env } from './env';
import { Kit } from './kit';

type V3 = THREE.Vector3Tuple;
interface Model { hull: THREE.BufferGeometry; metal: THREE.BufferGeometry; plates: THREE.BufferGeometry; masts: { at: V3; w: number; h: number; top: number }[]; oars: { x: number; y: number; z: number; side: number; len: number }[]; crew: V3[]; arms: V3[]; beam: number }

type Hull = Exclude<Role, 'monster'>;
// Sail station, width and mast height as fractions of overall length.
const SPEC: Record<Hull, { beam: number; free: number; rig: V3; oars: number; rows: number; crew: number }> = {
  siege: { beam: 4.1, free: 3.2, rig: [.48, .54, .46], oars: 15, rows: 2, crew: 16 },
  scout: { beam: 1.15, free: 1.3, rig: [.46, .62, .78], oars: 11, rows: 1, crew: 8 },
  boarder: { beam: 2.6, free: 2, rig: [.44, .53, .54], oars: 13, rows: 1, crew: 30 },
  ram: { beam: 1.65, free: 1.8, rig: [.35, .46, .45], oars: 16, rows: 2, crew: 14 },
  bomber: { beam: 3.35, free: 1.8, rig: [.21, .54, .42], oars: 9, rows: 1, crew: 10 },
  fire: { beam: 1.9, free: 1.6, rig: [.26, .46, .48], oars: 12, rows: 1, crew: 8 },
  boat: { beam: 1.3, free: 0.9, rig: [.56, .51, .48], oars: 4, rows: 1, crew: 3 },
  trader: { beam: 3.1, free: 2.2, rig: [.48, .67, .67], oars: 2, rows: 1, crew: 5 },
  flagship: { beam: 3, free: 2.8, rig: [.38, .51, .68], oars: 20, rows: 3, crew: 36 },
};
const C = (h: number) => new THREE.Color(h);
const cache = new Map<string, Model>();

function model(role: Exclude<Role, 'monster'>, faction: FactionId, L: number): Model {
  const key = role + faction;
  const hit = cache.get(key); if (hit) return hit;
  const s = SPEC[role], f = FACTIONS[faction], k = new Kit(), m = new Kit(), rng = new Rng(L * 7 + faction), round = role === 'trader';
  const barge = role === 'bomber' || role === 'siege';
  const half = (t: number) => s.beam * Math.sin(Math.PI * (barge ? .15 + t * .7 : .12 + t * .86)) ** (barge ? .32 : round ? .46 : .68);
  const top = (t: number) => s.free + Math.pow(Math.abs(t - 0.45) * 2, 3.2) * (t < 0.45 ? 2.1 : 1.3);
  const keel = (t: number) => -1.5 + Math.pow(Math.abs(t - 0.5) * 2, 5) * 1.6;
  const Z = (t: number) => (t - 0.5) * L;
  // Lofted hull.
  const N = 26, M = 9, wood = C(role === 'fire' ? 0x372422 : role === 'siege' ? 0x455159 : f.hull), wood2 = wood.clone().multiplyScalar(0.72), pitch = C(0x17120e), band = C(f.primary), trim = C(f.secondary);
  for (const side of [-1, 1]) {
    const p: number[] = [], cols: number[] = [];
    const pt = (i: number, j: number): V3 => { const t = i / N, v = j / M; return [side * half(t) * Math.pow(v, 0.42), keel(t) + (top(t) - keel(t)) * v, Z(t)]; };
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i, j + 1), d = pt(i + 1, j + 1);
      for (const q of side > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]) p.push(...q);
      const tone = j === M - 1 ? trim : j === M - 2 ? band : j < 3 ? pitch : (i * 7 + j * 3) % 5 < 2 ? wood2 : wood;
      const u = 0.9 + rng.next() * 0.2;
      for (let q = 0; q < 6; q++) cols.push(tone.r * u, tone.g * u, tone.b * u);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    let i = 0; const flat = cols; k.add(g, () => { const o = i++ * 3; return new THREE.Color(flat[o], flat[o + 1], flat[o + 2]); });
    k.tube(Array.from({ length: 12 }, (_, q) => { const t = q / 11; return [side * (half(t) + 0.04), top(t), Z(t)] as V3; }), 0.11, 0x4a3422, 22);
  }
  // Close both transoms along the same cross sections as the planking.
  for (const t of [0, 1]) {
    const edge = (j: number, side: number): V3 => [
      side * half(t) * Math.pow(j / M, 0.42),
      keel(t) + (top(t) - keel(t)) * (j / M), Z(t),
    ];
    for (let j = 0; j < M; j++) {
      const a = edge(j,-1), b = edge(j,1), c = edge(j+1,-1), d = edge(j+1,1);
      const strip = new THREE.BufferGeometry();
      const verts = t ? [a,b,c,c,b,d] : [a,c,b,c,d,b];
      strip.setAttribute('position', new THREE.Float32BufferAttribute(verts.flat(), 3));
      strip.computeVertexNormals();
      k.add(strip, j === M-1 ? f.secondary : j === M-2 ? f.primary : j < 3 ? 0x17120e : f.hull);
    }
  }
  const deckY = (t: number) => top(t) - Math.min(0.62, s.free * 0.38);
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N, p: number[] = [], x1 = half(a) * 0.95, x2 = half(b) * 0.95;
    p.push(-x1, deckY(a), Z(a), -x2, deckY(b), Z(b), x1, deckY(a), Z(a), x1, deckY(a), Z(a), -x2, deckY(b), Z(b), x2, deckY(b), Z(b));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    k.add(g, i % 2 ? 0xa9855a : 0x94724a);
  }
  // Stern ornament and prow.
  const sy = top(0), sz = Z(0);
  if (role !== 'trader' && role !== 'boat') {
    for (const e of [-0.3, 0, 0.3]) k.tube([[e, sy - 0.3, sz + 0.6], [e * 1.2, sy + 1.2, sz - 0.7], [e * 1.4, sy + 2.7, sz - 0.4], [e * 1.8, sy + 3.3 + Math.abs(e), sz + 0.9]], 0.13, e ? f.secondary : f.primary, 12);
    k.tube([[0, top(1) - 0.7, Z(1) - 0.4], [0, top(1) + 0.9, Z(1) + 0.5], [0, top(1) + 1.9, Z(1) + 0.1]], 0.16, f.secondary, 10);
  } else { k.tube([[0, sy - 0.4, sz + 0.5], [0, sy + 1.4, sz - 0.6], [0, sy + 2.2, sz + 0.3]], 0.2, 0x6b4a2e, 10); k.tube([[0, top(1) - 0.6, Z(1) - 0.3], [0, top(1) + 0.8, Z(1) + 0.4]], 0.2, 0x6b4a2e, 6); }
  // Painted eyes.
  for (const e of [-1, 1]) { const t = 0.92, x = e * (half(t) + 0.03), y = top(t) - 0.75; k.add(new THREE.SphereGeometry(0.42, 10, 6), 0xf5efe0, [x, y, Z(t)], [0, 0, 0], [0.25, 0.75, 1]); k.add(new THREE.SphereGeometry(0.2, 8, 6), 0x141414, [x + e * 0.07, y, Z(t)], [0, 0, 0], [0.3, 1, 1]); }
  if (role === 'ram' || role === 'flagship') { m.add(new THREE.ConeGeometry(0.62, 3.4, 4).rotateX(Math.PI / 2), 0xd99a3c, [0, 0.05, L / 2 + 1], [0, 0, 0.785]); m.box(0.24, 0.9, 1.9, 0xd99a3c, [0, 0.05, L / 2 + 0.5]); m.box(1.5, 0.2, 1.7, 0xd99a3c, [0, 0.3, L / 2 + 0.3]); m.box(1.5, 0.2, 1.7, 0xd99a3c, [0, -0.2, L / 2 + 0.3]); }
  // Stern canopy.
  const cz = Z(0.12), cy = deckY(0.12);
  if (role === 'flagship' || role === 'boarder' || role === 'trader') {
    for (const x of [-1, 1]) for (const z of [-1.2, 1.2]) k.rod([x * half(0.12) * 0.7, cy, cz + z], [x * half(0.12) * 0.7, cy + 1.9, cz + z], 0.07, 0x5a4632);
    k.add(new THREE.CylinderGeometry(half(0.12) * 0.95, half(0.12) * 0.95, 3, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), f.primary, [0, cy + 1.7, cz], [0, 0, 0], [1, 0.6, 1]);
    k.add(new THREE.CylinderGeometry(half(0.12) * 0.94, half(0.12) * 0.94, 3, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).scale(-1, 1, 1), f.primary, [0, cy + 1.7, cz], [0, 0, 0], [1, 0.6, 1]);
  }
  for (const e of [-1, 1]) { k.rod([e * (half(0.1) + 0.1), top(0.1) + 0.7, Z(0.1)], [e * (half(0.1) + 0.7), -1.3, Z(0.1) - 1.6], 0.09, 0x5c4229); k.box(0.12, 1.6, 0.7, 0x5c4229, [e * (half(0.1) + 0.62), -0.8, Z(0.1) - 1.4], [0.3, 0, 0]); }
  // Shields along the rail.
  if (role === 'boarder' || role === 'flagship') {
    const n = role === 'boarder' ? 7 : 13, radius = role === 'boarder' ? .89 : .6;
    for (let i = 0; i < n; i++) for (const e of [-1, 1]) {
      const t = .16 + .68 * i / (n - 1), y = top(t) + .38, x = e * (half(t) + .32);
      const disc = (r: number, lift: number, colour: number) =>
        k.add(new THREE.CylinderGeometry(r, r, .15, 12), colour, [x + e * lift, y + lift, Z(t)], [0, 0, -e * .83]);
      disc(radius, 0, 0xffc656); disc(radius * .81, .1, i % 2 ? f.primary : 0x293e47);
      disc(radius * .36, .2, 0xffd579);
    }
  }
  if (role === 'ram') {
    for (const e of [-1,1]) {
      k.rod([e * 1.5, 2, Z(.65)], [0, 1, Z(1) + 3.1], .45, 0xd88c2c, .07);
      k.box(.5,.6,L * .61, f.primary, [e * 1.92,1.8,-.45]);
    }
    k.add(new THREE.ConeGeometry(1.05, 5.5, 4).rotateX(Math.PI / 2), 0xffc44d, [0, 1.12, Z(1) + .56], [0,0,0], [1,.54,1]);
  }
  if (role === 'boat') {
    for (let i = 0; i <= 5; i++) {
      const z = -2.2 + .52 * i, x = 1 + .46 * i;
      k.rod([1,1,z],[3.3,.12,z],.043,0xf8d69b);
      k.rod([x,1-.176*i,-2.2],[x,1-.176*i,.4],.043,0xf8d69b);
    }
  }
  if (barge) {
    for (const e of [-1,1]) for (let i=0; i<9; i++) {
      const t = .1 + i * .1, x = e * half(t), y = top(t);
      k.box(.55,1.65,L * .096,role === 'siege' ? 0x495967 : 0x6a432b,[x,y-.4,Z(t)]);
      k.box(.68,.2,L * .096,0xe5ae60,[x,y+.43,Z(t)]);
    }
  }
  // Role furniture.
  const arms: V3[] = [];
  const engine = (t: number, lift = 0) => {
    const z = Z(t), y = deckY(t) + lift;
    k.box(3.5, .55, 4.1, 0x503423, [0, y + .4, z]);
    for (const e of [-1, 1]) {
      k.box(.48, 2.6, .62, 0x774a2b, [e * 1.35, y + 1.9, z + .6]);
      k.rod([e * 1.35, y + .6, z - 1.9], [e * 1.35, y + 3, z + .6], .24, 0xb67d41);
    }
    k.box(3.6,.45,.6,0x45332a,[0,y+3,z+.6]);
    arms.push([0,y+1.5,z+.3]);
  };
  if (role === 'siege') {
    for (const t of [.19, .79]) {
      const y = deckY(t), z = Z(t);
      k.box(5.4, 2.9, 4.6, 0x394657, [0,y+1.4,z]);
      k.box(5.9,.42,5,0xe8ad53,[0,y+3,z]);
      for (const side of [-1,1]) for (const j of [-1,0,1])
        k.box(.86,1.2,1.02,f.secondary,[side*2.48,y+3.63,z+j*1.95]);
      engine(t, 3.2);
    }
  }
  if (role === 'bomber') { engine(0.7); for (let i = 0; i < 9; i++) k.add(new THREE.IcosahedronGeometry(0.34, 0), 0x8b8577, [-1.2 + (i % 3) * 0.5, deckY(0.45) + 0.3 + (i > 5 ? 0.4 : 0), Z(0.44) + ((i / 3) | 0) * 0.45]); }
  if (role === 'flagship') { engine(0.78); engine(0.27); k.box(2.6, 2.4, 2.8, 0x7d5c3a, [0, deckY(0.62) + 1.2, Z(0.62)]); k.box(3, 0.3, 3.2, f.secondary, [0, deckY(0.62) + 2.5, Z(0.62)]); }
  if (role === 'fire') { m.tube([[0, deckY(0.8), Z(0.72)], [0, deckY(0.8) + 1.2, Z(0.8)], [0, deckY(0.9) + 1.2, Z(0.95)], [0, top(1) + 0.6, Z(1) + 1.6]], 0.24, 0xc98a3a, 14); m.add(new THREE.SphereGeometry(0.85, 12, 9), 0xc98a3a, [0, deckY(0.6) + 0.7, Z(0.62)]); m.add(new THREE.ConeGeometry(0.55, 0.9, 10, 1, true).rotateX(-Math.PI / 2), 0xe0a548, [0, top(1) + 0.65, Z(1) + 1.8]); }
  if (role === 'trader') for (let i = 0; i < 22; i++) { const x = rng.range(-1.6, 1.6), z = rng.range(-3.4, 3), y = deckY(0.5) + 0.45; if (Math.abs(z) < 0.7 && Math.abs(x) < 0.6) continue; rng.next() < 0.5 ? k.add(new THREE.CylinderGeometry(0.32, 0.2, 1, 7), 0xb8653c, [x, y, z]) : k.box(0.8, 0.7, 0.8, [0x9c7b50, 0x7e6a4a, 0xb8a074][i % 3], [x, y - 0.1, z], [0, rng.next(), 0]); }
  // Masts and rigging.
  if (role === 'fire') k.add(new THREE.CylinderGeometry(1.16,.6,1.2,10),0xc77727,[0,3.07,Z(.82)]);
  const masts: Model['masts'] = [];
  for (let i = 0; i < (role === 'flagship' ? 2 : 1); i++) {
    const t = i ? .89 : s.rig[0], z = Z(t), y = deckY(t), big = i === 0, h = (big ? s.rig[2] : .37) * L + 1.5;
    k.rod([0, y, z], [0, y + h, z + (big ? 0 : 1)], 0.2, 0x5f452c, 0.12);
    m.add(new THREE.SphereGeometry(0.2, 8, 6), 0xe2b254, [0, y + h + 0.1, z + (big ? 0 : 1)]);
    const w = (big ? s.rig[1] : .31) * L;
    masts.push({ at: [0, y + h - 0.7, z + (big ? 0.25 : 1.2)], w, h: h * 0.66, top: h });
    if (big) { for (const e of [-1, 1]) for (const q of [-0.13, 0, 0.13]) k.rod([0, y + h - 0.4, z], [e * half(t + q) * 0.98, top(t + q), z + q * L], 0.028, 0x2e2418, 0.028, 3); k.rod([0, y + h - 0.3, z], [0, top(1) + 0.6, Z(1)], 0.03, 0x2e2418, 0.03, 3); k.rod([0, y + h - 0.3, z], [0, top(0) + 0.5, Z(0)], 0.03, 0x2e2418, 0.03, 3); }
  }
  const oars: Model['oars'] = [], crew: V3[] = [];
  for (let r = 0; r < s.rows; r++) for (let i = 0; i < s.oars; i++) for (const side of [-1, 1]) { const t = 0.2 + ((i + r * 0.33) / s.oars) * 0.64; oars.push({ x: half(t), y: 0.95 + r * 0.42, z: Z(t), side, len: s.beam * 0.7 + 2.3 + r * 0.45 }); }
  for (let i = 0; i < s.crew; i++) { const t = 0.2 + rng.next() * 0.66; crew.push([rng.range(-0.75, 0.75) * half(t), deckY(t), Z(t)]); }
  const plates = new Kit(), span = .82 / Math.ceil(L / 2);
  for (let a = .09; a < .9; a += span) for (const side of [-1,1]) {
    const b = a + span, t = (a+b)/2;
    plates.box(.47, s.free * .73, Math.hypot(half(a)-half(b), L * span) * .94, 0xedac51,
      [side * (half(t) + .12), top(t) - s.free * .31, Z(t)],
      [0, side * Math.atan2(half(b)-half(a),L * span), -side * .32]);
  }
  const out: Model = { hull: k.build(), metal: m.build(), plates: plates.build(), masts, oars, crew, arms, beam: s.beam };
  cache.set(key, out);
  return out;
}

const sailTex = new Map<string, THREE.CanvasTexture>();
function sailTexture(f: FactionId, role: Hull) {
  const key = f + role; const hit = sailTex.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!;
  const F = FACTIONS[f], hex = (n: number) => '#' + n.toString(16).padStart(6, '0'), base = f === 3 ? '#d9a520' : f === 2 ? '#e6d5a8' : '#fff2d2';
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  g.fillStyle = hex(F.primary); g.strokeStyle = hex(F.primary);
  const paint = (d: string, colour = hex(F.primary)) => { g.fillStyle = colour; g.fill(new Path2D(d)); };
  if (role === 'trader') {
    for (let i = 0; i < 3; i++) g.fillRect(i * 200, 0, 112, 512);
  } else if (role === 'boat') {
    g.fillRect(0, 380, 512, 84);
  } else if (role === 'scout') {
    paint('M0 0 H512 V80 L0 330 Z');
  } else if (role === 'ram') {
    paint('M0 0 H512 V350 L256 147 L0 350 Z M0 450 L256 244 L512 450 V512 H0 Z');
  } else if (role === 'boarder') {
    g.fillRect(0,0,512,512);
    for (const [r,col] of [[181,base],[126,'#202f38'],[73,'#ffc04d']] as const) {
      g.fillStyle = col; g.beginPath(); g.arc(256,256,r,0,7); g.fill();
    }
  } else if (role === 'fire') {
    g.fillRect(0,0,512,512);
    paint('M0 65 H512 V512 H0 Z', '#301e1c');
    paint('M0 512 V232 L118 360 L201 79 L302 314 L429 171 L512 439 V512 Z','#ff681b');
    paint('M70 512 L210 302 L278 431 L390 328 L461 512 Z','#ffde52');
  } else if (role === 'bomber') {
    for (let i=0;i<4;i++) for(let j=0;j<3;j++) if((i+j)%2) g.fillRect(i*128,j*171,128,171);
  } else if (role === 'siege') {
    g.fillRect(0,0,512,512);
    paint('M0 112 H512 V206 H0 Z M0 306 H512 V400 H0 Z',base);
  } else if (f === 1) {
    g.fillRect(0, 0, 512, 46); g.fillRect(0, 440, 512, 72); g.strokeStyle = base; g.lineWidth = 9; g.beginPath();
    for (let x = 0; x < 512; x += 64) { g.moveTo(x + 4, 494); g.lineTo(x + 4, 456); g.lineTo(x + 48, 456); g.lineTo(x + 48, 482); g.lineTo(x + 24, 482); } g.stroke();
    g.translate(256, 240); for (let i = 0; i < 16; i++) { g.rotate(Math.PI / 8); g.beginPath(); g.moveTo(-15, -52); g.lineTo(0, i % 2 ? -118 : -158); g.lineTo(15, -52); g.fill(); } g.beginPath(); g.arc(0, 0, 44, 0, 7); g.fill();
  } else if (f === 2) {
    for (let i = 0; i < 4; i++) g.fillRect(i * 146, 0, 74, 512);
    g.fillStyle = '#d9a93a'; g.translate(256, 250); g.beginPath(); g.arc(0, 0, 52, 0, 7); g.fill();
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(s * 44, -26 + i * 13); g.quadraticCurveTo(s * 130, -60 + i * 22, s * (210 - i * 22), -34 + i * 28); g.lineTo(s * 44, -12 + i * 13); g.fill(); }
  } else if (f === 3) { g.fillStyle = '#d9a520'; g.translate(256, 240); g.beginPath(); g.arc(0, -20, 88, 0, 7); g.fill(); g.fillRect(-48, 40, 96, 60); g.fillStyle = '#26282a'; g.beginPath(); g.arc(-34, -14, 24, 0, 7); g.arc(34, -14, 24, 0, 7); g.fill(); for (let i = -1; i < 2; i++) g.fillRect(i * 26 - 4, 62, 8, 38); }
  else { g.globalAlpha = 0.5; g.fillRect(0, 210, 512, 60); g.globalAlpha = 1; }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 0.09; g.fillStyle = '#3a2a18'; for (let i = 0; i < 8; i++) g.fillRect(0, i * 64, 512, 3); for (let i = 0; i < 260; i++) { g.beginPath(); g.arc(Math.random() * 512, Math.random() * 512, 4 + Math.random() * 30, 0, 7); g.globalAlpha = 0.022; g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; sailTex.set(key, t); return t;
}
function cutSail(taper: number) {
  const g = new THREE.PlaneGeometry(1, 1, 14, 12).translate(0, -.5, 0);
  const p = g.attributes.position;
  for (let i=0; i<p.count; i++) p.setX(i, p.getX(i) * (1 - taper * (1 + p.getY(i))));
  return g;
}
const square = cutSail(0), lateen = cutSail(.97), lug = cutSail(.48);
const pilot = new Kit().add(new THREE.ConeGeometry(1, 2.8, 8), 0xff5807, [0,1.4,0])
  .add(new THREE.SphereGeometry(.94,8,6),0xffed76,[0,.59,0],[0,0,0],[1,1.15,1]).build();
let armGeo: THREE.BufferGeometry | null = null;

export class ShipView {
  root = new THREE.Group();
  body = new THREE.Group();
  model: Model | null = null;
  sails: THREE.Object3D[] = [];
  arms: THREE.Object3D[] = [];
  plates?: THREE.Mesh;
  flame?: THREE.Mesh;
  damage = { value: 0 }; char = { value: 0 }; fill = { value: 0.6 };
  /** Hull below this height is finished. Ships at sea are finished all the way up. */
  built = { value: 99 };
  phase = Math.random() * 6; row = 0; sink = 0; heel = 0; recoil = 0; rise = 0; roll = Math.random() < 0.5 ? -1 : 1; smoke = 0; wakeAt = 0;
  faction: FactionId;
  tentacles: THREE.Mesh[] = [];
  thrash = { value: 0 };

  constructor(env: Env, public ship: Ship) {
    this.faction = ship.faction;
    this.root.rotation.order = 'YXZ'; this.root.add(this.body);
    if (ship.role === 'monster') { this.kraken(env); return; }
    const m = (this.model = model(ship.role, ship.faction, ship.cls.length));
    const hull = new THREE.Mesh(m.hull, tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide }), {
      key: 'hull', uniforms: { uChar: this.char, uBuilt: this.built }, head: 'uniform float uChar, uBuilt; varying vec3 vOp;', vertexHead: 'varying vec3 vOp;', vertex: 'vOp = position;',
      bump: 'texture2D(uNoise, vec2(vOp.z * .05, vOp.y * .8 + vOp.x * .5)).b * .12 - smoothstep(.42, .5, abs(fract(vOp.y * 2.6) - .5)) * .05',
      color: 'if (vOp.y + floor(vOp.z * .5) * .13 > uBuilt + 1.5 * step(9., uBuilt)) discard; diffuseColor.rgb *= .62 + texture2D(uNoise, vec2(vOp.z * .045, vOp.y * .7 + vOp.x * .45)).b * .8; diffuseColor.rgb *= mix(vec3(1.), vec3(.1, .085, .08), smoothstep(.75 - uChar, 1.05 - uChar, texture2D(uNoise, vWp.xz * .06 + vWp.y * .05).g) * uChar);',
    }));
    hull.castShadow = hull.receiveShadow = true; this.body.add(hull);
    this.plates = new THREE.Mesh(m.plates, hull.material);
    this.plates.visible = false;
    this.body.add(this.plates);
    if (ship.role === 'fire') {
      this.flame = new THREE.Mesh(pilot, new THREE.MeshBasicMaterial({ vertexColors:true, color: new THREE.Color(2.5,1.4,.8) }));
      this.flame.position.set(0,3.65,ship.cls.length * .32);
      this.flame.visible = false;
      this.body.add(this.flame);
    }
    if (m.metal) { const q = new THREE.Mesh(m.metal, tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.95 }), { key: 'metal' })); q.castShadow = true; this.body.add(q); }
    const mat = tint(env, new THREE.MeshStandardMaterial({ map: sailTexture(ship.faction, ship.role), side: THREE.DoubleSide, roughness: 0.95 }), {
      key: 'sail', uniforms: { uFill: this.fill, uDamage: this.damage }, head: 'uniform float uDamage;', vertexHead: 'uniform float uFill;',
      vertex: 'float sy = -position.y; float bx = 1. - pow(abs(position.x) * 2., 2.); transformed.z += (bx * .22 + .1) * sin(min(sy * 1.25, 1.) * 3.1416 * .86) * uFill * 5.2 + sin(uTime * 3.1 + sy * 5. + position.x * 7.) * .1 * sy; transformed.y += sy * bx * .1 * uFill;',
      color: 'float rip = texture2D(uNoise, vMapUv * .35 + .13).g; if (rip < .2 + uDamage * .36 && uDamage > .25) discard; diffuseColor.rgb *= 1. - uDamage * .45 * smoothstep(.3, .7, texture2D(uNoise, vMapUv * .5).r);',
    });
    mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = mat.map; mat.emissiveIntensity = 0.13;
    const wood = hull.material;
    const sailGeo = ship.role === 'scout' ? lateen : ship.role === 'boat' || ship.role === 'fire' ? lug : square;
    for (const q of m.masts) {
      const g = new THREE.Group(); g.position.set(...q.at); g.rotation.y = -.52;
      const sail = new THREE.Mesh(sailGeo, mat); sail.scale.set(q.w, q.h, 1); sail.castShadow = true;
      const end = q.w * (sailGeo === lug ? .3 : .54);
      const spar = sailGeo === lateen ? new Kit().rod([0,.1,0], [-end,-q.h,0], .1, 0x553720)
        : new Kit().rod([-end,.1,0],[end,.1,0],.11,0x5f452c);
      const yard = new THREE.Mesh(spar.build(), wood); yard.castShadow = true;
      g.add(sail, yard); this.body.add(g); this.sails.push(g);
    }
    armGeo ??= new Kit().rod([0, 0, 0], [0, 1.3, -3.3], .25, 0xcb9245).add(new THREE.SphereGeometry(.82, 9, 6), 0x343031, [0, 1.63, -3.4]).build();
    for (const a of m.arms) { const g = new THREE.Mesh(armGeo, wood); g.position.set(...a); g.castShadow = true; this.arms.push(g); this.body.add(g); }
    this.root.traverse((o) => (o.frustumCulled = true));
  }

  private kraken(env: Env) {
    const skin = (i: number) => tint(env, new THREE.MeshStandardMaterial({ color: 0x2c5a52, roughness: 0.28, metalness: 0.1 }), {
      key: 'kraken', uniforms: { uThrash: this.thrash, uI: { value: i } }, vertexHead: 'uniform float uThrash, uI; varying float vT; varying vec3 vOn;', head: 'varying float vT; varying vec3 vOn; uniform float uThrash;',
      vertex: `float t = position.y / 26.; vT = t; vOn = normal; float a = uTime * (1. + uThrash * 2.2) + uI * 1.7;
        transformed.x += sin(a + t * 4.) * t * (3. + uThrash * 3.) + t * t * 6. * sin(uI * 2.1); transformed.z += cos(a * .8 + t * 3.4) * t * 3.2 - pow(t, 2.2) * (6. + uThrash * 9. * (.5 + .5 * sin(a * 1.3))); transformed.y -= t * t * (5. + 4. * sin(a * .7));`,
      color: 'float su = smoothstep(.72, .86, vOn.z) * smoothstep(.25, .5, abs(fract(vT * 26.) - .5) * 1.6) * (1. - vT * .4); diffuseColor.rgb = mix(diffuseColor.rgb * (.55 + texture2D(uNoise, vec2(vT * 1.4, vWp.x * .02)).g), vec3(.75, .52, .45), su * .7);',
    });
    const g = new THREE.CylinderGeometry(0.12, 1.45, 26, 10, 34, false).translate(0, 13, 0);
    for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(g, skin(i)), a = (i / 9) * 6.283; m.position.set(Math.sin(a) * 8.5, -4, Math.cos(a) * 8.5); m.rotation.y = a + Math.PI; m.castShadow = true; m.frustumCulled = false; this.body.add(m); this.tentacles.push(m); }
    const head = new THREE.Mesh(new Kit().add(new THREE.SphereGeometry(5, 24, 18), 0x2c5a52, [0, 0.5, -1], [0.5, 0, 0], [1, 0.95, 1.7]).build(), tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25 }), { key: 'khead', color: 'diffuseColor.rgb *= .5 + texture2D(uNoise, vWp.xz * .05).g;' }));
    head.castShadow = true; this.body.add(head);
    for (const e of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 8), new THREE.MeshStandardMaterial({ color: 0x221100, emissive: 0xffb020, emissiveIntensity: 5 })); eye.position.set(e * 3.2, 2.4, 4.8); this.body.add(eye); }
  }

  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose?.(); }); }
}

const OARS = 7000, CREW = 2400;
/** Every oar and every sailor in the battle, drawn in two calls. */
export class Crowd {
  oars: THREE.InstancedMesh; crew: THREE.InstancedMesh; private o = 0; private c = 0;
  private m = new THREE.Matrix4(); private l = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private col = new THREE.Color();
  constructor(env: Env) {
    const oar = new Kit().rod([0, 0, 0], [1, 0, 0], 0.05, 0xc7a878, 0.05, 4).box(0.24, 0.03, 0.34, 0xe0cda4, [0.92, 0, 0]).build();
    const man = new Kit().rod([0, 0, 0], [0, 0.85, 0], 0.22, 0xffffff, 0.17).add(new THREE.SphereGeometry(0.15, 6, 5), 0xc58f66, [0, 1, 0]).add(new THREE.SphereGeometry(0.17, 6, 4, 0, 7, 0, 1.6), 0xc9a04a, [0, 1.04, 0]).add(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 9).rotateX(1.57), 0xd8b060, [0.12, 0.62, 0.22]).rod([-0.24, 0.1, 0.1], [-0.24, 1.75, 0.16], 0.025, 0x4a3824, 0.02, 3).build();
    const mk = (g: THREE.BufferGeometry, n: number, key: string) => { const q = new THREE.InstancedMesh(g, tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { key }), n); q.frustumCulled = false; q.castShadow = true; q.receiveShadow = true; return q; };
    this.oars = mk(oar, OARS, 'oar'); this.crew = mk(man, CREW, 'man'); this.crew.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  begin() { this.o = this.c = 0; }
  add(v: ShipView, t: number, foe: number) {
    const m = v.model; if (!m) return;
    const s = v.ship, alive = s.crew / s.maxCrew, W = v.body.matrixWorld, r = v.row;
    const lost = Math.floor((1 - Math.min(1, s.hull / s.maxHull + 0.25)) * m.oars.length);
    m.oars.forEach((o, i) => {
      if (this.o >= OARS || (i * 7) % m.oars.length < lost) return;
      const ph = v.phase + o.z * 0.05, sweep = Math.cos(ph) * 0.5 * r, dip = -0.36 + (Math.sin(ph) * 0.24 - 0.06) * r + (1 - r) * 0.2;
      this.e.set(0, o.side > 0 ? sweep : Math.PI - sweep, dip, 'YZX'); if (o.side < 0) this.e.set(0, Math.PI - sweep, dip, 'YZX');
      this.l.compose(this.p.set(o.x * o.side * 0.92, o.y, o.z), this.q.setFromEuler(this.e), this.s.set(o.len, 1, 1));
      this.oars.setMatrixAt(this.o++, this.m.multiplyMatrices(W, this.l));
    });
    const n = Math.ceil(m.crew.length * alive), f = s.faction;
    for (let i = 0; i < n && this.c < CREW; i++) {
      const c = m.crew[i], rush = foe ? 0.58 * Math.min(1, s.boardProgress * 4) : 0, lean = foe ? Math.sin(t * 3 + i * 2.3) * 0.08 : 0;
      this.e.set(lean, foe ? foe * 1.57 : i * 2.4 + Math.sin(t * 0.3 + i) * 0.16, 0);
      this.l.compose(this.p.set(c[0] * (1 - rush) + foe * rush * m.beam * (0.4 + (i % 4) * 0.22), c[1], c[2] * (foe ? 0.75 : 1)), this.q.setFromEuler(this.e), this.s.set(1, 1, 1));
      this.crew.setMatrixAt(this.c, this.m.multiplyMatrices(W, this.l));
      this.crew.setColorAt(this.c++, this.col.setHex(i % 3 ? FACTIONS[f].primary : FACTIONS[f].secondary));
    }
  }
  /** One person on their own feet, away from any deck. */
  man(x: number, y: number, z: number, h: number, colour: number) { if (this.c >= CREW) return; this.e.set(0, h, 0); this.crew.setMatrixAt(this.c, this.l.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s.setScalar(1.04))); this.crew.setColorAt(this.c++, this.col.setHex(colour)); this.s.set(1, 1, 1); }
  end() { this.oars.count = this.o; this.crew.count = this.c; this.oars.instanceMatrix.needsUpdate = this.crew.instanceMatrix.needsUpdate = true; if (this.crew.instanceColor) this.crew.instanceColor.needsUpdate = true; }
}
