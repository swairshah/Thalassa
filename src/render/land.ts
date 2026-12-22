import { civic, moorage, PLOT, scaffold, type Lot } from './civic';
import type { Building } from '../sim/types';
import * as THREE from 'three';
import { fbm, Rng } from '../sim/rng';
import { FACTIONS } from '../sim/defs';
import { HALF, HCELL, HN, type GameMap } from '../sim/map';
import type { Harbour } from '../sim/types';
import { tint, type Env } from './env';
import { Kit } from './kit';

export function makeLand(env: Env, map: GameMap) {
  const H = map.height, id = new Int32Array(HN * HN).fill(-1), pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const at = (i: number, j: number) => H[Math.min(HN - 1, Math.max(0, j)) * HN + Math.min(HN - 1, Math.max(0, i))];
  const v = (i: number, j: number) => {
    const k = j * HN + i;
    if (id[k] < 0) {
      id[k] = pos.length / 3; pos.push(i * HCELL - HALF, H[k], j * HCELL - HALF);
      const n = new THREE.Vector3(at(i - 1, j) - at(i + 1, j), HCELL * 2, at(i, j - 1) - at(i, j + 1)).normalize(); nor.push(n.x, n.y, n.z);
    }
    return id[k];
  };
  for (let j = 0; j < HN - 1; j++) for (let i = 0; i < HN - 1; i++) {
    if (Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) < -2.5) continue;
    const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1);
    if (Math.abs(at(i, j) - at(i + 1, j + 1)) < Math.abs(at(i + 1, j) - at(i, j + 1))) idx.push(a, c, d, a, d, b); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  const m = tint(env, new THREE.MeshStandardMaterial({ roughness: 0.95 }), {
    key: 'land', bump: '(texture2D(uNoise, vWp.xz * .05).g * .9 + texture2D(uNoise, vWp.xz * .19 + vWp.y * .05).b * .35) * clamp(1.25 - fwidth(vWp.x) * 1.6 - fwidth(vWp.z) * 1.6, 0., 1.)', uniforms: { uTowns: { value: Array.from({ length: 10 }, (_, i) => { const h = map.harbours[i]; return h ? new THREE.Vector4(h.x - Math.sin(h.dir) * 20, h.z - Math.cos(h.dir) * 20, h.hq ? 42 : 30, 0) : new THREE.Vector4(0, 0, 0, 0); }) } }, vertexHead: 'varying vec3 vNo;', vertex: 'vNo = normal;', head: 'varying vec3 vNo; uniform vec4 uTowns[10];',
    color: /* glsl */ `{
      vec2 p = vWp.xz; float n1 = texture2D(uNoise, p * .011).r, n2 = texture2D(uNoise, p * .05).g, n3 = texture2D(uNoise, p * .19).b;
      float y = vWp.y + (n2 - .5) * 1.6, up = normalize(vNo).y + (n2 - .5) * .22 + (n3 - .5) * .1;
      vec3 sand = mix(vec3(.62, .5, .33), vec3(.75, .65, .47), n3), dry = mix(vec3(.4, .34, .15), vec3(.52, .45, .23), n3), green = mix(vec3(.1, .16, .05), vec3(.2, .26, .09), n3);
      float strata = texture2D(uNoise, vec2(p.x * .004 + p.y * .003, vWp.y * .055 + n2 * .1)).g;
      vec3 rock = mix(vec3(.33, .29, .24), vec3(.72, .67, .58), strata * .65 + n3 * .35);
      vec3 c = mix(dry, green, smoothstep(.36, .6, n1 * .7 + n2 * .3));
      c = mix(c, rock, smoothstep(.8, .62, up)); c = mix(c, rock * 1.12, smoothstep(24., 46., y) * .7);
      c = mix(sand, c, smoothstep(1.6, 3.6, y));
      float tw = 0.; for (int i = 0; i < 10; i++) if (uTowns[i].z > 0.) tw = max(tw, 1. - smoothstep(.5, 1.1, length(p - uTowns[i].xy) / uTowns[i].z + (n2 - .5) * .5));
      if (tw > 0.) { vec2 q = p * .85; vec2 id = floor(q), fr = fract(q); float md = 9., m2 = 9.; float tone = 0.; for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec2 o = vec2(float(i), float(j)), hh = fract(sin(vec2(dot(id + o, vec2(127.1, 311.7)), dot(id + o, vec2(269.5, 183.3)))) * 43758.5); float d = length(o + hh - fr); if (d < md) { m2 = md; md = d; tone = hh.x; } else m2 = min(m2, d); }
        float far = clamp(1.4 - fwidth(q.x) * 2.2, 0., 1.); vec3 pave = mix(vec3(.47, .41, .32), vec3(.6, .54, .43), tone) * mix(.85, smoothstep(0., .14, m2 - md) * .5 + .5, far); vec3 dirt = mix(vec3(.44, .35, .23), vec3(.55, .46, .32), n3); c = mix(c, mix(dirt, pave, smoothstep(.35, .55, n1 * .5 + tw * .35)), tw * smoothstep(1.2, 2.2, y) * smoothstep(.55, .8, up)); }
      c *= mix(.42, 1., smoothstep(.1, 1.1, vWp.y + sin(uTime * 1.15 + n1 * 9.) * .15));
      diffuseColor.rgb = c * (.72 + n3 * .55);
    }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true;

  const out = new THREE.Group(); out.add(mesh, ...plants(env, map));
  return out;
}

function plants(env: Env, map: GameMap) {
  const rng = new Rng(77), kinds: THREE.Matrix4[][] = [[], [], [], []], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 60000; i++) {
    const x = rng.range(-HALF, HALF), z = rng.range(-HALF, HALF), y = map.h(x, z), roll = rng.next();
    if (y < 2.4) { if (y > -1.2 && y < 1.4 && roll < 0.35) { const s = rng.range(0.5, 2.4); kinds[3].push(m.compose(new THREE.Vector3(x, y - s * 0.3, z), q.setFromEuler(new THREE.Euler(roll * 9, roll * 40, 0)), new THREE.Vector3(s, s * 0.8, s)).clone()); } continue; }
    if (map.harbours.some((h) => Math.hypot(h.x - x, h.z - z) < (h.hq ? 50 : 36))) continue;
    const slope = Math.hypot(map.h(x + 1.5, z) - map.h(x - 1.5, z), map.h(x, z + 1.5) - map.h(x, z - 1.5)) / 3, wood = fbm(x * 0.016, z * 0.016 + 9, 3);
    if (slope > 0.75) { if (roll < 0.03) { const s = rng.range(0.8, 2.6); kinds[3].push(m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(new THREE.Euler(roll * 90, roll * 140, 0)), new THREE.Vector3(s, s, s)).clone()); } continue; }
    if (roll > (wood - 0.36) * 4.2 || y > 38) continue;
    const kind = wood > 0.57 && rng.next() < 0.45 ? 0 : rng.next() < 0.62 ? 1 : 2, s = rng.range(0.75, 1.4);
    kinds[kind].push(m.compose(new THREE.Vector3(x, y - 0.15, z), q.setFromAxisAngle(up, roll * 60), new THREE.Vector3(s, s * rng.range(0.85, 1.2), s)).clone());
  }
  const blob = (r: number, d = 1) => { const g = new THREE.IcosahedronGeometry(r, d), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.82 + fbm(p.getX(i) * 2.1 + 5, p.getY(i) * 2.1 + p.getZ(i) * 1.7, 2) * 0.4; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); return g; };
  const clump = (k: Kit, n: number, R: number, y: number, a: number, b: number, sq: number) => { for (let i = 0; i < n; i++) { const q = i * 2.4, r = i ? R * 0.62 : 0; k.add(blob(R * (i ? 0.62 : 0.85), 2), i % 2 ? a : b, [Math.sin(q) * r, y + (i ? Math.cos(i * 1.7) * R * 0.3 : R * 0.25), Math.cos(q) * r], [i, q, 0], [1, sq, 1]); } return k; };
  const geos = [
    new Kit().rod([0, 0, 0], [0, 1, 0], 0.12, 0x4a3826).add(new THREE.LatheGeometry([[0, 0.5], [0.42, 0.9], [0.56, 1.7], [0.44, 3], [0.2, 4.2], [0, 4.9]].map(([a, b]) => new THREE.Vector2(a, b)), 9), 0x2c4524).build(),
    clump(new Kit().rod([0, 0, 0], [0.12, 1.4, 0.05], 0.18, 0x5b4a38, 0.1).rod([0.05, 0.7, 0], [-0.5, 1.6, 0.2], 0.1, 0x5b4a38, 0.06), 7, 1.05, 1.9, 0x64753f, 0x7b8a55, 0.72).build(),
    clump(new Kit(), 3, 0.6, 0.25, 0x4f5f30, 0x5f6e3c, 0.75).build(),
    new Kit().add(blob(0.9), 0xa39a88).build(),
  ];
  return geos.map((g, i) => {
    const mesh = new THREE.InstancedMesh(g, tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: i === 3 }), { key: 'plant' + i, bump: i < 3 ? 'texture2D(uNoise, vWp.xz * .33 + vWp.y * .21).b * .4' : 'texture2D(uNoise, vWp.xz * .12 + vWp.y * .1).b * .3', color: i < 3 ? 'diffuseColor.rgb *= .45 + texture2D(uNoise, vWp.xz * .29 + vWp.y * .23).b * 1.15;' : 'diffuseColor.rgb *= .6 + texture2D(uNoise, vWp.xz * .1 + vWp.y * .1).g * .8;', vertex: i < 2 ? 'transformed.x += sin(uTime * 1.6 + instanceMatrix[3].x * .3 + instanceMatrix[3].z * .2) * .035 * position.y;' : '' }), kinds[i].length);
    kinds[i].forEach((k, n) => { mesh.setMatrixAt(n, k); if (i < 3) mesh.setColorAt(n, new THREE.Color().setHSL(0.2, 0, 0.75 + ((n * 37) % 50) / 100)); });
    mesh.castShadow = i !== 2; mesh.receiveShadow = true; mesh.frustumCulled = false;
    return mesh;
  });
}

const WALL = [0xf0e6d0, 0xe8d6b4, 0xf6f0e4, 0xe4c9a0, 0xeadfc8, 0xdcb890], ROOF = [0xb5573a, 0xa84d33, 0xc26a48, 0x9a4830], SHUT = [0x2f6f9c, 0x3f7a74, 0x7a4a2c, 0x5b7a4a], STONE = 0xc2b69c, DARK = 0x978b75;
const TOWN = {
  key: 'town', vertexHead: 'attribute vec4 surf; varying vec4 vSf;', vertex: 'vSf = surf;',
  head: `varying vec4 vSf;
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec2 course(vec2 u){ u /= vec2(1.15, .56); float r = floor(u.y); u.x += .5 * mod(r, 2.) + h2(vec2(r, 3.)) * .3; return u; }
    float lod(vec2 u){ return clamp(1.35 - max(fwidth(u.x), fwidth(u.y)) * 1.7, 0., 1.); }
    float relief(){ vec2 u = vSf.xy;
      if (vSf.z < .5) return 0.;
      if (vSf.z < 1.5) return texture2D(uNoise, u * .16).b * .05 + texture2D(uNoise, u * .05).g * .06;
      if (vSf.z < 2.5) { float k = lod(u / vec2(.42, .55)); return (abs(sin(u.x * 7.48)) * .1 + fract(-u.y / .55) * .05) * k; }
      if (vSf.z < 3.5) { vec2 c = course(u), f = abs(fract(c) - .5); float k = lod(c); return (min(smoothstep(.5, .45, f.x), smoothstep(.5, .4, f.y)) * .07 + h2(floor(c)) * .03) * k + texture2D(uNoise, u * .2).b * .05; }
      return texture2D(uNoise, u * vec2(.5, .06)).b * .05; }`,
  color: `{ vec2 u = vSf.xy; float n = texture2D(uNoise, u * .045 + vWp.xz * .013).r, f = texture2D(uNoise, u * .19).b;
      if (vSf.z > .5) {
        if (vSf.z < 1.5) { float streak = texture2D(uNoise, vec2(u.x * .16, u.y * .012)).g; diffuseColor.rgb *= .8 + n * .42; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.7, .6, .47), smoothstep(.5, .72, streak) * .55); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.4, .33, .25), smoothstep(.56, .68, n) * .35 * (1. - smoothstep(0., 2.6, vSf.w))); }
        else if (vSf.z < 2.5) { vec2 c = floor(vec2(u.x / .42, u.y / .55)); float k = lod(u / vec2(.42, .55)); diffuseColor.rgb *= mix(1., (.7 + h2(c) * .6) * (.72 + .28 * smoothstep(0., .3, fract(u.y / .55))) * (.62 + .38 * abs(sin(u.x * 7.48))) * 1.22, k) * (.72 + n * .56); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .31, .2), smoothstep(.56, .74, f * .5 + n * .5) * .45); }
        else if (vSf.z < 3.5) { vec2 c = course(u), g = abs(fract(c) - .5); float k = lod(c); diffuseColor.rgb *= mix(.92, (.76 + h2(floor(c)) * .42) * (1. - .5 * max(smoothstep(.455, .5, g.x), smoothstep(.41, .5, g.y))), k) * (.75 + n * .5); }
        else diffuseColor.rgb *= .62 + texture2D(uNoise, u * vec2(.5, .05)).b * .8;
        if (vSf.z < 1.5 || vSf.z > 2.5) diffuseColor.rgb *= .5 + .5 * smoothstep(-.2, 1.7, vSf.w); } }`,
  bump: 'relief()',
};

/** A harbour town. Rebuilt whenever it changes hands or is upgraded. */
export function makeHarbour(env: Env, map: GameMap, h: Harbour, ruined: boolean) {
  const k = new Kit(), f = FACTIONS[h.faction], rng = new Rng(h.id * 31 + 7), c = Math.cos(h.dir), s = Math.sin(h.dir);
  k.surface = 3;
  // Local frame: +z points out to sea, y is absolute.
  const gy = (x: number, z: number) => map.h(h.x + x * c + z * s, h.z - x * s + z * c);
  type P3 = [number, number, number];
  const frame = (x: number, y: number, z: number, r: number) => (a: number, b: number, d: number): P3 => [x + a * Math.cos(r) + d * Math.sin(r), y + b, z - a * Math.sin(r) + d * Math.cos(r)];
  const pads: { x: number; z: number; w: number; d: number; r: number }[] = [];
  const as = (n: number) => { k.surface = n; return k; };

  /** One building volume with openings on each face. The door faces local +z. */
  const block = (x: number, z: number, w: number, d: number, t: number, r: number, o: { roof: 'gable' | 'hip' | 'flat'; wall: number; tile: number; door?: boolean; base?: number }) => {
    const y = o.base ?? Math.min(gy(x, z), gy(x + w / 2, z), gy(x - w / 2, z), gy(x, z + d / 2)), L = frame(x, y, z, r), S = rng.pick(SHUT), top = Math.max(gy(x, z), gy(x, z - d / 2), y) - y + t;
    as(1).box(w, top + 0.8, d, o.wall, L(0, top / 2 - 0.4, 0), [0, r, 0]);
    as(3).box(w + 0.18, 1.35, d + 0.18, DARK, L(0, 0, 0), [0, r, 0]);
    const storeys = top > 4.4 ? 2 : 1;
    const opening = (a: number, b: number, side: number, W: number, H: number, door: boolean) => {
      const R = r + side * Math.PI / 2, half = (side % 2 ? w : d) / 2, G = (u: number, v: number, q: number) => { const cs = Math.cos(side * Math.PI / 2), sn = Math.sin(side * Math.PI / 2); return L(u * cs + q * sn, v, -u * sn + q * cs); };
      k.surface = 0; k.box(W, H, 0.12, 0x1d1712, G(a, b, half + 0.01), [0, R, 0]); as(3); k.box(W + 0.36, 0.17, 0.26, 0xd2c5a8, G(a, b + H / 2 + 0.08, half + 0.06), [0, R, 0]); as(4);
      if (door) { k.box(W * 0.86, H * 0.96, 0.1, S, G(a, b - 0.03, half + 0.06), [0, R, 0]); as(3).box(W + 0.7, 0.26, 0.75, 0xb8ab90, G(a, b - H / 2 - 0.02, half + 0.35), [0, R, 0]); }
      else { as(3).box(W + 0.24, 0.12, 0.3, 0xd2c5a8, G(a, b - H / 2 - 0.05, half + 0.09), [0, R, 0]); as(4); for (const e of [-1, 1]) k.box(W * 0.46, H, 0.07, S, G(a + e * W * 0.76, b, half + 0.06), [0, R, 0]); }
    };
    for (let side = 0; side < 4; side++) { const len = side % 2 ? d : w, n = Math.max(1, Math.floor(len / 1.9)); for (let q = 0; q < storeys; q++) for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * (len / n), b = 1.75 + q * 2.4; if (q === 0 && side === 0 && o.door !== false && i === (n >> 1)) opening(a, 1.55, side, 0.95, 1.8, true); else if (b < top - 0.7 && rng.next() < 0.78) opening(a, b, side, 0.52, 0.78, false); } }
    if (o.roof === 'flat') {
      for (const [a, b, W, D] of [[0, d / 2 - 0.12, w + 0.1, 0.26], [0, -d / 2 + 0.12, w + 0.1, 0.26], [w / 2 - 0.12, 0, 0.26, d], [-w / 2 + 0.12, 0, 0.26, d]]) as(1).box(W, 0.6, D, o.wall, L(a, top + 0.25, b), [0, r, 0]);
      as(4); if (rng.next() < 0.6) { for (const a of [-1, 1]) for (const b of [-1, 1]) k.rod(L(a * w * 0.3, top, b * d * 0.3), L(a * w * 0.3, top + 1.6, b * d * 0.3), 0.06, 0x6b5238); for (let i = 0; i < 6; i++) k.box(w * 0.72, 0.06, 0.1, 0x7c6244, L(0, top + 1.62, (i - 2.5) * d * 0.125), [0, r, 0]); k.surface = 0; if (rng.next() < 0.6) k.box(w * 0.6, 0.05, d * 0.45, rng.pick([f.primary, 0xe0cfa0, 0x7f9460]), L(0, 1.7 + top, 0), [0.04, r, 0]); }
    } else k.roof(w, d, w * 0.25, o.roof === 'hip' ? 1 : 0, o.tile, L(0, top + 0.05, 0), r);
    if (o.roof === 'gable') for (const e of [-1, 1]) { const g = new THREE.BufferGeometry(); const q = e * d / 2; g.setAttribute('position', new THREE.Float32BufferAttribute(e > 0 ? [-w / 2, 0, q, w / 2, 0, q, 0, w * 0.23, q] : [w / 2, 0, q, -w / 2, 0, q, 0, w * 0.23, q], 3)); g.computeVertexNormals(); as(1).add(g, o.wall, L(0, top, 0), [0, r, 0]); }
    pads.push({ x, z, w, d, r });
    return { L, top };
  };
  const house = (x: number, z: number, r: number) => {
    const v = rng.next(), wall = rng.pick(WALL), tile = rng.pick(ROOF), w = rng.range(3.2, 4.4), d = rng.range(3.6, 5.2), t = rng.range(2.7, 3.6);
    if (v < 0.3) block(x, z, w, d, t + (rng.next() < 0.4 ? 2.3 : 0), r, { roof: 'gable', wall, tile });
    else if (v < 0.52) block(x, z, w * 1.15, d, t + 2.2, r, { roof: 'hip', wall, tile });
    else if (v < 0.78) { const L = frame(x, 0, z, r), a = L(-w * 0.32, 0, 0), b = L(w * 0.62, 0, d * 0.12); block(a[0], a[2], w * 0.9, d, t + 2, r, { roof: 'gable', wall, tile }); block(b[0], b[2], w * 0.8, d * 0.72, t - 0.3, r, { roof: rng.next() < 0.5 ? 'flat' : 'gable', wall: rng.pick(WALL), tile, door: false }); }
    else { const q = block(x, z, w * 1.1, d, t, r, { roof: 'flat', wall, tile }), p = q.L(-w * 0.18, 0, -d * 0.2); block(p[0], p[2], w * 0.62, d * 0.55, t + 2, r, { roof: 'hip', wall, tile, door: false }); for (let i = 0; i < 6; i++) as(3).box(0.5, 0.35, 0.8, 0xcabd9f, q.L(w * 0.55 + 0.45, 0.3 + i * (q.top / 6), d * 0.4 - i * 0.5), [0, r, 0]); }
    const L = frame(x, gy(x, z), z, r); k.surface = 0;
    for (let i = 0; i < 3; i++) if (rng.next() < 0.6) k.add(new THREE.LatheGeometry([[0, 0], [0.13, 0], [0.3, 0.45], [0.27, 0.7], [0.12, 0.85], [0.16, 0.98]].map(([a, b]) => new THREE.Vector2(a, b)), 8), 0xb8663e, L(-w * 0.4 + i * 0.6, 0.05, d * 0.5 + 0.55));
  };

  const qw = h.hq ? 42 : 28;
  as(3).box(qw, 4.4, 9, STONE, [0, -0.1, 0]); k.box(qw + 0.7, 0.42, 9.5, 0xd6caae, [0, 2.1, 0]); for (let i = 0; i < qw / 4 - 1; i++) k.rod([-qw / 2 + 3 + i * 4, 2.2, 4.1], [-qw / 2 + 3 + i * 4, 3, 4.1], 0.22, DARK, 0.27, 8);
  as(4); const pier = (x: number, len: number) => { for (let i = 0; i < len; i += 3.4) for (const e of [-1.7, 1.7]) k.rod([x + e, -5, 5 + i], [x + e, 2.5, 5 + i], 0.2, 0x5a4632, 0.17, 7); for (let i = 0; i < len / 0.62; i++) k.box(4, 0.14, 0.54, i % 3 ? 0x8d6f4c : 0x7a5f40, [x + ((i * 7) % 3) * 0.05, 1.8, 4.8 + i * 0.62]); for (const e of [-1.5, 1.5]) k.box(0.2, 0.26, len, 0x5f4930, [x + e, 1.62, 4.6 + len / 2]); };
  pier(-qw * 0.3, 19); pier(qw * 0.3, 19);
  // Skiffs moored at the piers.
  const skiff = (x: number, z: number, r: number, col: number) => { const n = 9, W = (t: number) => 0.72 * Math.pow(Math.sin(Math.PI * (0.1 + t * 0.85)), 0.6); for (const e of [-1, 1]) { const p: number[] = []; for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, za = (a - 0.5) * 4.6, zb = (b - 0.5) * 4.6, ya = 0.65 + (a - 0.5) ** 2 * 1.4, yb = 0.65 + (b - 0.5) ** 2 * 1.4; for (const q of e > 0 ? [[W(a) * 0.4, -0.3, za], [W(a), ya, za], [W(b) * 0.4, -0.3, zb], [W(b) * 0.4, -0.3, zb], [W(a), ya, za], [W(b), yb, zb]] : [[W(a) * 0.4, -0.3, za], [W(b) * 0.4, -0.3, zb], [W(a), ya, za], [W(b) * 0.4, -0.3, zb], [W(b), yb, zb], [W(a), ya, za]]) p.push(q[0] * e, q[1], q[2]); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); as(4).add(g, col, [x, 0.35, z], [0, r, 0]); } k.box(1, 0.08, 4, 0x6b4e33, [x, 0.42, z], [0, r, 0]); for (const q of [-0.9, 0.7]) k.box(1.3, 0.08, 0.35, 0x9c7a52, [x + Math.sin(r) * q, 0.9, z + Math.cos(r) * q], [0, r, 0]); };
  for (const e of [-1, 1]) for (let i = 0; i < 3; i++) if (rng.next() < 0.8) skiff(e * qw * 0.3 + (i % 2 ? 3.1 : -3.1), 9 + i * 5, rng.range(-0.15, 0.15), rng.pick([0x3a6f8c, 0x8c4a34, 0xb89a68, 0x4c6b52]));
  // Cargo on the quay.
  for (let i = 0; i < (h.hq ? 22 : 13); i++) { const x = rng.range(-qw / 2 + 2, qw / 2 - 2), z = rng.range(-3.4, 2.6); if (rng.next() < 0.45) as(4).box(0.95, 0.85, 0.95, [0x9a7a50, 0x86683f, 0xa88a5c][i % 3], [x, 2.75, z], [0, rng.next() * 3, 0]); else { k.surface = 0; for (let q = 0; q < 3; q++) k.add(new THREE.LatheGeometry([[0, 0], [0.12, 0], [0.31, 0.5], [0.28, 0.78], [0.12, 0.95], [0.17, 1.1]].map(([a, b]) => new THREE.Vector2(a, b)), 8), [0xb8663e, 0xa8583a, 0xc98a5c][q], [x + q * 0.55, 2.3, z + (q % 2) * 0.45]); } }
  for (let i = 0; i < h.market * 3; i++) { const x = -qw / 2 + 4 + i * 3.7; as(4); for (const a of [-1.2, 1.2]) for (const b of [-1.9, -3.9]) k.rod([x + a, 2.2, b], [x + a, b < -3 ? 4.7 : 4.1, b], 0.07, 0x6b5238); k.box(2.2, 0.8, 0.9, 0x8a6a45, [x, 2.7, -2.4]); k.surface = 0; for (let q = 0; q < 6; q++) k.box(0.47, 0.07, 2.6, q % 2 ? 0xf0e4c8 : i % 2 ? f.secondary : f.primary, [x - 1.17 + q * 0.47, 4.4, -2.9], [0.28, 0, 0]); for (let q = 0; q < 6; q++) k.add(new THREE.SphereGeometry(0.17, 6, 5), [0xd98a2a, 0x8fa63c, 0xa8382c][q % 3], [x - 0.8 + q * 0.32, 3.2, -2.3 - (q % 2) * 0.3]); }
  for (let i = 0; i < h.yard * 2; i++) { const x = qw / 2 + 5.5 + i * 6.6, y = Math.max(1, gy(x, -5)); for (const e of [-1, 1]) for (let q = 0; q < 5; q++) as(3).rod([x + e * 2.9, y - 1, 1.5 - q * 3.4], [x + e * 2.9, y + 3.7, 1.5 - q * 3.4], 0.36, 0xd9cdb2, 0.31, 9); as(3).box(6, 0.4, 15, DARK, [x, y - 0.1, -5]); as(1).box(6.2, 4, 0.4, 0xe4d8bc, [x, y + 1.8, -12.4]); k.roof(6.2, 15.6, 2, 0, rng.pick(ROOF), [x, y + 3.85, -5.2]); as(4); for (let q = 0; q < 6; q++) k.tube([[x - 1.3, y + 1.9, -1 - q * 1.5], [x, y + 0.3, -1 - q * 1.5], [x + 1.3, y + 1.9, -1 - q * 1.5]], 0.09, 0xa8865a, 8); k.box(0.2, 0.25, 9.5, 0x8a6a45, [x, y + 0.4, -4.8]); pads.push({ x, z: -5, w: 6, d: 15, r: 0 }); }

  // Each civic building keeps its own plot, so the town plan does not move as it grows.
  const sites: Partial<Record<Building, Lot>> = { war: { x: 0, z: -30, y: gy(0, -30) - 0.4, r: 0 } }, taken: [number, number][] = [[0, -30]];
  for (const what of ['workshop', 'smithy', 'sea', 'school'] as Building[]) {
    let best: Lot | null = null, score = Infinity;
    for (let R = 19; R < 58; R += 3) for (let a = -1.3; a <= 1.3; a += 0.13) {
      const x = Math.sin(a) * R * 1.12, z = 1 - Math.cos(a) * R; if (z > -13 || (x > qw / 2 - 4 && z > -22)) continue;
      const q = [gy(x, z), gy(x + 5, z), gy(x - 5, z), gy(x, z + 5), gy(x, z - 5)], lo = Math.min(...q), hi = Math.max(...q); if (lo < 1.4) continue;
      if (taken.some(([u, v], i) => Math.hypot(u - x, v - z) < (i ? 15 : 17))) continue;
      const v = R + (hi - lo) * 7; if (v < score) { score = v; best = { x, z, y: (lo + hi) / 2, r: -a * 0.55 }; }
    }
    if (best) { sites[what] = best; taken.push([best.x, best.z]); }
  }
  for (const [what, l] of Object.entries(sites) as [Building, Lot][]) {
    const [w, d] = PLOT[what]!; if (what !== 'war' && h[what]) civic(k, what, l, f.primary);
    if (h[what] || h.works?.what === what) pads.push({ x: l.x, z: l.z, w, d, r: l.r });
  }
  const bay = Math.min(6.7, (qw * 0.6 - 4.6) / 3); moorage(k, h.moorage, f.primary, bay);
  Object.assign(sites, { moorage: { x: 0, z: 10, y: 1.6, r: 0 }, yard: { x: qw / 2 + 9, z: -5, y: Math.max(1, gy(qw / 2 + 9, -5)), r: 0 }, market: { x: -qw / 2 + 8, z: -2, y: 2.2, r: 0 }, tower: { x: -qw / 2 - 3.5, z: -4, y: Math.max(0, gy(-qw / 2 - 3.5, -4)), r: 0 } });
  if (h.works) { const [w, d] = PLOT[h.works.what] ?? [8, 8]; scaffold(k, sites[h.works.what] ?? sites.yard!, w, d); }

  // Streets run in arcs behind the quay, with houses facing the water.
  const want = (h.hq ? 40 : 17) + h.market * 8; let n = 0;
  for (let ring = 0; ring < 8 && n < want; ring++) { const R = 13.5 + ring * 7.6, step = 6.7 / R; for (let a = -1.42 + (ring % 2) * step * 0.5; a < 1.42 && n < want; a += step) {
    const A = a + rng.range(-0.05, 0.05) * (8 / R), rr = R + rng.range(-0.7, 0.7), x = Math.sin(A) * rr * 1.12, z = 1 - Math.cos(A) * rr, y = gy(x, z);
    if (y < 1.7 || y > 26 || Math.abs(gy(x + 2, z) - gy(x - 2, z)) > 3 || Math.abs(gy(x, z + 2) - gy(x, z - 2)) > 3.2 || taken.some(([u, v], i) => Math.abs(x - u) < (i ? 9 : 10) && Math.abs(z - v) < (i ? 9 : 13)) || (z > -9 && Math.abs(x) < qw / 2 + 5) || (h.yard && x > qw / 2 && x < qw / 2 + 4 + h.yard * 13.2 && z > -16) || rng.next() < 0.1) continue;
    house(x, z, -A * 0.75 + rng.range(-0.12, 0.12)); n++; } }

  if (h.war) {
    const y = gy(0, -30) - 0.4, W = 11, D = 18, Z = -30, B = y + 2.1; as(3);
    for (let i = 0; i < 4; i++) k.box(W + 4 - i, 0.55, D + 4 - i, 0xe9e1cf, [0, y + 0.27 + i * 0.55, Z]);
    k.box(W - 4.4, 6.2, D - 6, 0xa04030, [0, B + 3, Z]); k.surface = 0; k.box(1.9, 4.2, 0.2, 0x4a2c1c, [0, B + 2.1, Z + D / 2 - 2.95]);
    const col = (x: number, z: number) => { const pts = [[0.62, 0], [0.62, 0.16], [0.5, 0.24], [0.5, 2.2], [0.41, 5.5], [0.44, 5.6], [0.64, 5.86], [0.64, 5.9]].map(([a, b]) => new THREE.Vector2(a, b)), g = new THREE.LatheGeometry(pts, 20), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = p.getY(i); if (v > 0.2 && v < 5.55) { const q = Math.round(((Math.atan2(p.getX(i), p.getZ(i)) + 7) / 6.2832) * 20) % 2 ? 1 : 0.88; p.setX(i, p.getX(i) * q); p.setZ(i, p.getZ(i) * q); } } g.computeVertexNormals(); k.surface = 0; k.add(g, 0xf4eee0, [x, B, z]); k.box(1.36, 0.24, 1.36, 0xf4eee0, [x, B + 6, z]); };
    for (let i = 0; i < 6; i++) for (const e of [-1, 1]) col(-W / 2 + 0.8 + (i * (W - 1.6)) / 5, Z + e * (D / 2 - 0.8)); for (let i = 1; i < 9; i++) for (const e of [-1, 1]) col(e * (W / 2 - 0.8), Z - D / 2 + 0.8 + (i * (D - 1.6)) / 9);
    k.surface = 0; k.box(W + 0.2, 0.62, D + 0.2, 0xf1e9d8, [0, B + 6.42, Z]); k.box(W, 0.68, D, 0x2f5878, [0, B + 7.05, Z]); for (let i = 0; i < 12; i++) for (const e of [-1, 1]) k.box(0.42, 0.7, 0.16, 0xf4eee0, [-W / 2 + 0.4 + (i * (W - 0.8)) / 11, B + 7.05, Z + e * (D / 2 + 0.04)]); for (let i = 0; i < 19; i++) for (const e of [-1, 1]) k.box(0.16, 0.7, 0.42, 0xf4eee0, [e * (W / 2 + 0.04), B + 7.05, Z - D / 2 + 0.4 + (i * (D - 0.8)) / 18]);
    k.box(W + 1.3, 0.3, D + 1.3, 0xf1e9d8, [0, B + 7.55, Z]); for (const e of [-1, 1]) { const g = new THREE.BufferGeometry(), q = e * (D / 2 - 0.15); g.setAttribute('position', new THREE.Float32BufferAttribute(e > 0 ? [-W / 2, 0, q, W / 2, 0, q, 0, 2.7, q] : [W / 2, 0, q, -W / 2, 0, q, 0, 2.7, q], 3)); g.computeVertexNormals(); k.add(g, f.primary, [0, B + 7.7, Z]); for (const a of [-1, 1]) k.rod([a * (W / 2 + 0.5), B + 7.75, Z + e * (D / 2 + 0.35)], [0, B + 10.6, Z + e * (D / 2 + 0.35)], 0.17, 0xf1e9d8); k.add(new THREE.SphereGeometry(0.62, 12, 8), 0xe5b84a, [0, B + 8.7, Z + q], [0, 0, 0], [1, 1, 0.3]); for (const a of [-2, -1, 1, 2]) k.add(new THREE.CapsuleGeometry(0.2, 0.9 - Math.abs(a) * 0.2, 3, 7), 0xf0e6cf, [a * 1.25, B + 8.45 - Math.abs(a) * 0.12, Z + q + e * 0.05], [0, 0, a * -0.18]); for (const a of [-1, 0, 1]) k.add(new THREE.ConeGeometry(0.26, 0.95, 7), 0xe5b84a, [a * (W / 2 + 0.5), B + (a ? 8.3 : 11.1), Z + e * (D / 2 + 0.3)]); }
    k.roof(W, D, 2.95, 0, 0xb85c3e, [0, B + 7.72, Z], 0, 0.6); pads.push({ x: 0, z: Z, w: W + 4, d: D + 4, r: 0 });
    // Statue and brazier in the square.
    const py = gy(0, -13); as(3).box(2.2, 2, 2.2, 0xd9ceb4, [0, py + 0.9, -14]); k.surface = 0; k.add(new THREE.CapsuleGeometry(0.44, 1.7, 4, 10), 0xc99a42, [0, py + 3.4, -14]).add(new THREE.SphereGeometry(0.33, 10, 8), 0xc99a42, [0, py + 4.95, -14]).rod([0.4, py + 4, -14], [1, py + 5.4, -13.6], 0.13, 0xc99a42).rod([1, py + 2.4, -13.6], [1, py + 6.6, -13.6], 0.05, 0x7a5a2c); k.add(new THREE.CylinderGeometry(0.7, 0.7, 0.12, 16).rotateX(1.57), 0xd9ac52, [-0.55, py + 3.4, -13.5]);
  }

  // Tapered towers with a fighting platform, joined by a curtain wall.
  const tops: THREE.Vector3[] = [], towers = Math.max(1, h.tower);
  const wallTo = (x0: number, z0: number, x1: number, z1: number) => { const len = Math.hypot(x1 - x0, z1 - z0), m = Math.ceil(len / 3), r = Math.atan2(x1 - x0, z1 - z0); for (let i = 0; i < m; i++) { const t = (i + 0.5) / m, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = gy(x, z); if (y < -0.5) continue; as(3).box(1.5, 6, len / m + 0.1, STONE, [x, y + 1.4, z], [0, r, 0]); k.box(0.5, 0.75, len / m * 0.55, STONE, [x + Math.cos(r) * -0.5, y + 4.7, z + Math.sin(r) * 0.5], [0, r, 0]); } };
  for (const e of h.hq ? [-1, 1] : []) { const x = e * (qw / 2 + 3.5); if (e < 0 || !h.yard) wallTo(x, -5, e * (qw / 2 + 22), -13); }
  for (let i = 0; i < towers; i++) {
    const x = i === 0 ? -qw / 2 - 3.5 : i === 1 ? qw / 2 + 3.2 : i === 2 ? -qw / 2 - 22 : qw / 2 + 22, z = i === 2 ? -13 : i === 3 ? -22 : i === 1 && h.yard ? 1 : -4, y = Math.max(0, gy(x, z)) - 2, t = (ruined ? 7 : 16) + (h.tower ? 0 : -6), g = new THREE.CylinderGeometry(4.15, 4.9, t, 4, 1).rotateY(Math.PI / 4);
    as(3).add(g.toNonIndexed(), STONE, [x, y + t / 2, z]); k.box(7.4, 1.6, 7.4, DARK, [x, y + 1.6, z]); pads.push({ x, z, w: 7.4, d: 7.4, r: 0 });
    if (!ruined) {
      as(4); for (let a = 0; a < 5; a++) for (const e of [-1, 1]) { k.box(0.28, 0.34, 7.6, 0x6b4e33, [x + (a - 2) * 1.5, y + t - 0.35, z]); void e; } as(3).box(7.3, 0.55, 7.3, 0xd3c8b0, [x, y + t + 0.05, z]);
      for (let a = 0; a < 4; a++) for (let b = -1; b <= 1; b++) { const u = b * 2.65, v = 3.3, S = a % 2; k.box(S ? 0.65 : 1.45, 1.35, S ? 1.45 : 0.65, STONE, [x + (S ? (a > 1 ? v : -v) : u), y + t + 0.95, z + (S ? u : a > 1 ? v : -v)]); }
      k.surface = 0; for (const b of [0.42, 0.68]) for (const e of [-1, 0, 1]) { k.box(0.22, 1.1, 0.1, 0x1a1612, [x + e * 1.8, y + t * b, z + 3.62 - b * 0.55 + 0.12]); }
      as(4); k.box(1.5, 0.5, 1.8, 0x5b412a, [x, y + t + 0.6, z]); k.rod([x, y + t + 0.8, z - 0.8], [x, y + t + 2.4, z + 1.3], 0.15, 0x7a5836);
      k.surface = 0; for (const e of [-1, 1]) k.box(0.08, 5.4, 1.9, f.primary, [x + e * 3.42, y + t - 4.2, z], [0, 0, e * 0.035]); k.box(1.9, 5.4, 0.08, f.primary, [x, y + t - 4.2, z + 3.42], [-0.035, 0, 0]); k.box(1.9, 0.22, 0.1, 0xe2b254, [x, y + t - 6.9, z + 3.53]); k.box(0.95, 0.95, 0.1, f.secondary, [x, y + t - 3.8, z + 3.46], [0, 0, 0.785]);
    } else for (let a = 0; a < 16; a++) as(3).box(rng.range(0.6, 1.9), rng.range(0.5, 1.8), rng.range(0.6, 1.9), a % 2 ? DARK : STONE, [x + rng.range(-4.5, 4.5), a < 8 ? y + t + rng.range(-1, 0.6) : y + 2.2, z + rng.range(-4.5, 4.5)], [rng.next(), rng.next() * 3, rng.next()]);
    tops.push(new THREE.Vector3(x, y + t, z));
  }
  const g = new THREE.Group(); g.position.set(h.x, 0, h.z); g.rotation.y = h.dir;
  // Lighthouse at the end of the mole.
  if (h.hq) { const x = qw / 2 + 1.5, z = 9.5, b = -1; as(3).box(7, 5, 14, DARK, [x, b, 7]).box(5.4, 9, 5.4, 0xd9ceb4, [x, b + 6, z]).box(6, 0.5, 6, 0xeadfc6, [x, b + 10.7, z]).add(new THREE.CylinderGeometry(1.75, 2.2, 6.4, 8).toNonIndexed(), 0xe0d5bb, [x, b + 14, z]).box(4.2, 0.4, 4.2, 0xeadfc6, [x, b + 17.4, z]); for (let i = 0; i < 6; i++) k.rod([x + Math.sin(i * 1.047) * 1.45, b + 17.5, z + Math.cos(i * 1.047) * 1.45], [x + Math.sin(i * 1.047) * 1.45, b + 19.8, z + Math.cos(i * 1.047) * 1.45], 0.17, 0xeadfc6); k.surface = 2; k.add(new THREE.ConeGeometry(2.4, 1.5, 12), 0xb85c3e, [x, b + 20.6, z]); g.userData.beacon = new THREE.Vector3(h.x + x * c + z * s, b + 18.6, h.z - x * s + z * c); }

  const mesh = new THREE.Mesh(k.build(), tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), { ...TOWN, glow: 'uNight * vec3(2.6, 1.25, .38) * (1. - smoothstep(.0, .012, distance(vColor.rgb, vec3(.0123, .0086, .0060)))) * step(.35, fract(sin(dot(floor(vWp.xz * .7), vec2(12.9, 78.2))) * 43758.))' })); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  // Soft contact shade where walls meet the ground.
  const P: number[] = [], U: number[] = [], I: number[] = [];
  for (const q of pads) { const M = 6, o = P.length / 3, W = q.w / 2 + 1.6, D = q.d / 2 + 1.6; for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { const a = ((i / M) * 2 - 1) * W, b = ((j / M) * 2 - 1) * D, x = q.x + a * Math.cos(q.r) + b * Math.sin(q.r), z = q.z - a * Math.sin(q.r) + b * Math.cos(q.r); P.push(x, gy(x, z) + 0.12, z); U.push(W - Math.abs(a), D - Math.abs(b)); } for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const v = o + j * (M + 1) + i; I.push(v, v + M + 1, v + 1, v + 1, v + M + 1, v + M + 2); } }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); sg.setIndex(I);
  const shade = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 v; void main(){ float a = smoothstep(0., 1.7, v.x) * smoothstep(0., 1.7, v.y); gl_FragColor = vec4(.05, .04, .03, a * .62); }' })); shade.renderOrder = 1; g.add(shade);
  const flagG = new THREE.PlaneGeometry(6, 3, 14, 4).translate(3, 0, 0);
  for (const t of ruined ? [] : tops) {
    const flag = new THREE.Mesh(flagG, tint(env, new THREE.MeshStandardMaterial({ color: f.primary, side: THREE.DoubleSide, roughness: 0.8 }), { key: 'flag', vertex: 'float fw = position.x / 6.; transformed.z += sin(position.x * 1.3 - uTime * 7.) * .55 * fw; transformed.y = transformed.y * (1. - fw * .45) + sin(position.x * .9 - uTime * 5.) * .2 * fw;' }));
    flag.position.set(t.x, t.y + 6.6, t.z); flag.userData.flag = true; flag.castShadow = true;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 8.6, 6), tint(env, new THREE.MeshStandardMaterial({ color: 0x5f452c }), { key: 'pole' })); pole.position.set(t.x, t.y + 4, t.z);
    g.add(flag, pole);
  }
  g.userData.sites = sites;
  return g;
}
