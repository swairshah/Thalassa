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
    key: 'land', vertexHead: 'varying vec3 vNo;', vertex: 'vNo = normal;', head: 'varying vec3 vNo;',
    color: /* glsl */ `{
      vec2 p = vWp.xz; float n1 = texture2D(uNoise, p * .011).r, n2 = texture2D(uNoise, p * .05).g, n3 = texture2D(uNoise, p * .19).b;
      float y = vWp.y + (n2 - .5) * 1.6, up = normalize(vNo).y + (n2 - .5) * .22 + (n3 - .5) * .1;
      vec3 sand = mix(vec3(.62, .5, .33), vec3(.75, .65, .47), n3), dry = mix(vec3(.4, .34, .15), vec3(.52, .45, .23), n3), green = mix(vec3(.1, .16, .05), vec3(.2, .26, .09), n3);
      float strata = texture2D(uNoise, vec2(p.x * .004 + p.y * .003, vWp.y * .055 + n2 * .1)).g;
      vec3 rock = mix(vec3(.33, .29, .24), vec3(.72, .67, .58), strata * .65 + n3 * .35);
      vec3 c = mix(dry, green, smoothstep(.36, .6, n1 * .7 + n2 * .3));
      c = mix(c, rock, smoothstep(.8, .62, up)); c = mix(c, rock * 1.12, smoothstep(24., 46., y) * .7);
      c = mix(sand, c, smoothstep(1.6, 3.6, y));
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
  const geos = [
    new Kit().rod([0, 0, 0], [0, 1, 0], 0.12, 0x4a3826).add(new THREE.ConeGeometry(0.62, 2.6, 7), 0x23391d, [0, 1.8, 0]).add(new THREE.ConeGeometry(0.48, 2.6, 7), 0x2b4522, [0, 3, 0]).build(),
    new Kit().rod([0, 0, 0], [0.2, 1.3, 0], 0.17, 0x5b4a38).add(blob(1.15), 0x5c6d3d, [0.2, 1.9, 0], [0, 0, 0], [1.1, 0.75, 1.1]).add(blob(0.8), 0x71804c, [-0.6, 1.6, 0.4], [0, 1, 0], [1, 0.8, 1]).build(),
    new Kit().add(blob(0.7), 0x4a5a2c, [0, 0.3, 0], [0, 0, 0], [1.2, 0.7, 1.2]).build(),
    new Kit().add(blob(0.9), 0xa39a88).build(),
  ];
  return geos.map((g, i) => {
    const mesh = new THREE.InstancedMesh(g, tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: i === 3 }), { key: 'plant' + i, vertex: i < 2 ? 'transformed.x += sin(uTime * 1.6 + instanceMatrix[3].x * .3 + instanceMatrix[3].z * .2) * .035 * position.y;' : '' }), kinds[i].length);
    kinds[i].forEach((k, n) => { mesh.setMatrixAt(n, k); if (i < 3) mesh.setColorAt(n, new THREE.Color().setHSL(0.2, 0, 0.75 + ((n * 37) % 50) / 100)); });
    mesh.castShadow = i !== 2; mesh.receiveShadow = true; mesh.frustumCulled = false;
    return mesh;
  });
}

const WALL = [0xefe6d2, 0xe6d8bb, 0xf5efe2, 0xdccaa6], ROOF = [0xb5573a, 0xa84d33, 0xc26a48];

/** A harbour town. Rebuilt whenever it changes hands or is upgraded. */
export function makeHarbour(env: Env, map: GameMap, h: Harbour, ruined: boolean) {
  const k = new Kit(), f = FACTIONS[h.faction], rng = new Rng(h.id * 31 + 7), c = Math.cos(h.dir), s = Math.sin(h.dir);
  // Local frame: +z points out to sea, y is absolute.
  const gy = (x: number, z: number) => map.h(h.x + x * c + z * s, h.z - x * s + z * c);
  const roofed = (x: number, z: number, w: number, d: number, t: number, r: number, wall: number, roof: number) => {
    const y = gy(x, z) - 0.6;
    k.box(w, t + 0.6, d, wall, [x, y + (t + 0.6) / 2, z], [0, r, 0]);
    const g = new THREE.CylinderGeometry(0.01, 1, 1, 4, 1).rotateY(Math.PI / 4);
    k.add(g, roof, [x, y + t + 0.6 + w * 0.17, z], [0, r, 0], [w * 0.8, w * 0.34, d * 0.8]);
  };
  const stone = 0xb9ae98, dark = 0x8c8270;
  const qw = h.hq ? 40 : 26;
  k.box(qw, 4.2, 9, stone, [0, -0.1, 0]); k.box(qw + 0.8, 0.5, 9.6, 0xcfc4ac, [0, 2.1, 0]);
  const pier = (x: number, len: number) => { for (let i = 0; i < len; i += 4) { k.rod([x - 1.6, -5, 5 + i], [x - 1.6, 2.3, 5 + i], 0.3, 0x5a4632); k.rod([x + 1.6, -5, 5 + i], [x + 1.6, 2.3, 5 + i], 0.3, 0x5a4632); } k.box(4, 0.35, len, 0x8a6c4a, [x, 1.7, 4.5 + len / 2]); };
  pier(-qw * 0.3, 19); pier(qw * 0.3, 19);
  for (let i = 0; i < 9; i++) { const x = rng.range(-qw / 2 + 2, qw / 2 - 2); rng.next() < 0.5 ? k.box(1.3, 1.2, 1.3, 0x9a7a50, [x, 2.9, rng.range(-3, 3)], [0, rng.next(), 0]) : k.add(new THREE.CylinderGeometry(0.35, 0.22, 1.3, 7), 0xb8663e, [x, 3, rng.range(-3, 3)]); }
  // Houses climb the slope behind the quay.
  const houses = (h.hq ? 34 : 15) + h.market * 9;
  const used: [number, number][] = [];
  for (let i = 0, n = 0; i < 700 && n < houses; i++) {
    const a = rng.range(-1.35, 1.35), r = rng.range(11, h.hq ? 62 : 42), x = Math.sin(a) * r, z = -Math.cos(a) * r - 2, y = gy(x, z);
    if (y < 1.6 || y > 24 || Math.abs(gy(x + 2, z) - gy(x - 2, z)) > 3.4 || used.some(([p, q]) => Math.hypot(p - x, q - z) < 5.6) || (h.hq && Math.hypot(x, z + 30) < 12) || Math.hypot(Math.abs(x) - qw / 2 - 3, z + 4) < 7) continue;
    used.push([x, z]); n++;
    const w = rng.range(3.2, 5), t = rng.range(2.4, 5);
    if (rng.next() < 0.68) roofed(x, z, w, w * rng.range(0.9, 1.5), t, rng.pick([0, 0.2, 1.57, 1.4]), rng.pick(WALL), rng.pick(ROOF));
    else { const g = gy(x, z); k.box(w, t + 1, w, rng.pick(WALL), [x, g + t / 2 - 0.3, z], [0, a, 0]); k.box(w * 0.5, 1.6, w * 0.5, rng.pick(WALL), [x, g + t + 0.8, z], [0, a, 0]); }
    k.box(0.8, 1.5, 0.12, [0x2f6f9c, 0x3f7a74, 0x7a4a2c][n % 3], [x + Math.sin(a) * -w * 0.5, gy(x, z) + 0.7, z + w * 0.72]);
  }
  // Markets: striped awnings on the quay.
  for (let i = 0; i < h.market * 3; i++) { const x = -qw / 2 + 3 + i * 3.6; for (const e of [-1, 1]) k.rod([x + e, 2.2, -2.6], [x + e, 4, -2.6], 0.08, 0x6b5238); k.box(2.8, 0.14, 2.6, i % 2 ? f.secondary : f.primary, [x, 4, -3.2], [0.22, 0, 0]); }
  // Shipsheds.
  for (let i = 0; i < h.yard * 2; i++) { const x = qw / 2 + 5 + i * 7, y = Math.max(1.2, gy(x, -4)); k.box(0.7, 4.5, 15, stone, [x - 3, y + 1.6, -4]); k.box(0.7, 4.5, 15, stone, [x + 3, y + 1.6, -4]); k.add(new THREE.CylinderGeometry(3.9, 3.9, 16, 3, 1).rotateX(Math.PI / 2), 0xa85638, [x, y + 5, -4], [0, 0, Math.PI / 2 - Math.PI / 6 + Math.PI / 6], [1, 0.62, 1]); }
  // Temple on a stepped base.
  if (h.hq) {
    const y = gy(0, -30) - 0.5, W = 11, D = 17;
    for (let i = 0; i < 3; i++) k.box(W + 3 - i, 0.7, D + 3 - i, 0xe9e1cf, [0, y + 0.35 + i * 0.7, -30]);
    k.box(W - 4, 6, D - 5, 0xe2d6bd, [0, y + 5, -30]);
    for (let i = 0; i < 6; i++) for (const e of [0, 1]) k.rod([-W / 2 + 0.7 + (i * (W - 1.4)) / 5, y + 2.1, -30 + (e ? 1 : -1) * (D / 2 - 0.7)], [-W / 2 + 0.7 + (i * (W - 1.4)) / 5, y + 8, -30 + (e ? 1 : -1) * (D / 2 - 0.7)], 0.48, 0xf6f0e2, 0.4, 9);
    for (let i = 1; i < 8; i++) for (const e of [-1, 1]) k.rod([e * (W / 2 - 0.7), y + 2.1, -30 - D / 2 + 0.7 + (i * (D - 1.4)) / 8], [e * (W / 2 - 0.7), y + 8, -30 - D / 2 + 0.7 + (i * (D - 1.4)) / 8], 0.48, 0xf6f0e2, 0.4, 9);
    k.box(W + 0.6, 0.7, D + 0.6, f.primary, [0, y + 8.3, -30]); k.box(W + 1.2, 0.5, D + 1.2, 0xf1e9d8, [0, y + 8.9, -30]);
    const tri = new THREE.Shape([new THREE.Vector2(-W / 2 - 0.6, 0), new THREE.Vector2(W / 2 + 0.6, 0), new THREE.Vector2(0, 3)]);
    k.add(new THREE.ExtrudeGeometry(tri, { depth: D + 1.2, bevelEnabled: false }), 0xc06a48, [0, y + 9.1, -30 - D / 2 - 0.6]);
    k.add(new THREE.SphereGeometry(0.5, 8, 6), 0xe5b84a, [0, y + 12.4, -30 + D / 2]);
  }
  // Towers.
  const tops: THREE.Vector3[] = [], towers = Math.max(1, h.tower);
  for (let i = 0; i < towers; i++) {
    const x = i === 0 ? -qw / 2 - 3 : i === 1 ? qw / 2 + 3 : 0, z = i === 2 ? -12 : -4, y = Math.max(0, gy(x, z)) - 2, t = (ruined ? 6 : 15) + (h.tower ? 0 : -6);
    k.box(6.4, t, 6.4, stone, [x, y + t / 2, z]); k.box(7, 1, 7, dark, [x, y + 1.6, z]);
    if (!ruined) { k.box(7.4, 1, 7.4, 0xd3c8b0, [x, y + t, z]); for (let a = 0; a < 4; a++) for (let b = -1; b <= 1; b++) { const u = b * 2.7, v = 3.2; k.box(1.3, 1.3, 1.3, stone, [x + (a % 2 ? (a > 1 ? v : -v) : u), y + t + 1.1, z + (a % 2 ? u : a > 1 ? v : -v)]); } }
    else for (let a = 0; a < 6; a++) k.box(rng.range(1, 2.4), rng.range(1, 3), rng.range(1, 2.4), dark, [x + rng.range(-3, 3), y + t + rng.range(-1, 1), z + rng.range(-3, 3)], [rng.next(), rng.next(), rng.next()]);
    tops.push(new THREE.Vector3(x, y + t, z));
    k.box(0.1, 6, 2.4, f.primary, [x + (x < 0 ? -3.3 : 3.3), y + t - 4, z]); k.box(2.4, 6, 0.1, f.primary, [x, y + t - 4, z + 3.3]); k.box(1.1, 1.1, 0.12, f.secondary, [x, y + t - 3.6, z + 3.34], [0, 0, 0.785]);
  }
  const mesh = new THREE.Mesh(k.build(), tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { key: 'town' }));
  mesh.castShadow = mesh.receiveShadow = true;
  const g = new THREE.Group(); g.add(mesh); g.position.set(h.x, 0, h.z); g.rotation.y = h.dir;
  // Flags over the towers.
  const flagG = new THREE.PlaneGeometry(6, 3, 14, 4).translate(3, 0, 0);
  for (const t of tops) {
    const flag = new THREE.Mesh(flagG, tint(env, new THREE.MeshStandardMaterial({ color: f.primary, side: THREE.DoubleSide, roughness: 0.8 }), { key: 'flag', vertex: 'float fw = position.x / 6.; transformed.z += sin(position.x * 1.3 - uTime * 7.) * .55 * fw; transformed.y += sin(position.x * .9 - uTime * 5.) * .2 * fw;' }));
    flag.position.set(t.x, t.y + 6.6, t.z); flag.userData.flag = true; flag.castShadow = true;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 8.6, 6), mesh.material as THREE.Material); pole.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pole.geometry.attributes.position.count * 3).fill(0.3), 3)); pole.position.set(t.x, t.y + 4, t.z);
    g.add(flag, pole);
  }
  return g;
}
