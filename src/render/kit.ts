import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Collects simple shapes into a single vertex-coloured mesh. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  /** Surface written to the `surf` attribute: 0 plain, 1 plaster, 2 roof tile, 3 cut stone, 4 timber. */
  surface = 0;
  add(g: THREE.BufferGeometry, color: number | ((x: number, y: number, z: number) => THREE.Color), at: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: number | [number, number, number] = 1) {
    let q = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal' && !(k === 'uv' && g.userData.keepUv)) q.deleteAttribute(k);
    const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
    if (this.surface) {
      const P = q.attributes.position, n = q.attributes.normal, u = q.attributes.uv, f = new Float32Array(P.count * 4); let lo = Infinity; for (let i = 0; i < P.count; i++) lo = Math.min(lo, P.getY(i) * s.y);
      for (let i = 0; i < P.count; i++) { const x = P.getX(i) * s.x, y = P.getY(i) * s.y, z = P.getZ(i) * s.z, a = Math.abs(n.getX(i)), b = Math.abs(n.getY(i)), c = Math.abs(n.getZ(i)); f.set([u ? u.getX(i) : b > 0.8 ? x : a > c ? z : x, u ? u.getY(i) : b > 0.8 ? z : y - lo, this.surface, y - lo], i * 4); }
      q.setAttribute('surf', new THREE.BufferAttribute(f, 4));
    }
    q.deleteAttribute('uv');
    q.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot, 'YXZ')), s));
    if (s.x * s.y * s.z < 0) { const p = q.attributes.position, n = q.attributes.normal; for (let i = 0; i < p.count; i += 3) for (const a of [p, n]) { const t = [a.getX(i), a.getY(i), a.getZ(i)]; a.setXYZ(i, a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)); a.setXYZ(i + 1, t[0], t[1], t[2]); } }
    const p = q.attributes.position, c = new Float32Array(p.count * 3), k = new THREE.Color(typeof color === 'number' ? color : 0);
    for (let i = 0; i < p.count; i++) { const v = typeof color === 'number' ? k : color(p.getX(i), p.getY(i), p.getZ(i)); c.set([v.r, v.g, v.b], i * 3); }
    q.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.parts.push(q);
    return this;
  }
  box(w: number, h: number, d: number, c: number, at: [number, number, number], rot?: [number, number, number]) { return this.add(new THREE.BoxGeometry(w, h, d), c, at, rot); }
  rod(a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r: number, c: number, r2 = r, n = 6) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
    const g = new THREE.CylinderGeometry(r2, r, len, n, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return this.add(g, c, A.add(B).multiplyScalar(0.5).toArray());
  }
  tube(pts: THREE.Vector3Tuple[], r: number, c: number, n = 16) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, 6), c); }
  /** Pitched roof with eaves. `hip` pulls the ridge ends in. */
  roof(w: number, d: number, rise: number, hip: number, c: number, at: [number, number, number], r = 0, over = 0.4) {
    const W = w / 2 + over, D = d / 2 + over, e = D - hip * W, sl = Math.hypot(W, rise), hs = Math.hypot(hip * W, rise) || rise, p: number[] = [], u: number[] = [];
    const tri = (...q: [number, number, number, number, number][]) => q.forEach((v) => { p.push(v[0], v[1], v[2]); u.push(v[3], v[4]); });
    for (const s of [-1, 1]) {
      const a: [number, number, number, number, number] = [s * W, 0, -D, -D, 0], b: typeof a = [s * W, 0, D, D, 0], g: typeof a = [0, rise, -e, -e, sl], h: typeof a = [0, rise, e, e, sl]; s > 0 ? tri(a, g, b, b, g, h) : tri(a, b, g, b, h, g);
      if (hip) { const f: typeof a = [-W, 0, s * D, -W, 0], k: typeof a = [W, 0, s * D, W, 0], t: typeof a = [0, rise, s * e, 0, hs]; s > 0 ? tri(f, k, t) : tri(k, f, t); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.computeVertexNormals(); g.userData.keepUv = true;
    this.surface = 2; this.add(g, c, at, [0, r, 0]); this.surface = 4;
    const o = (x: number, y: number, z: number): [number, number, number] => [at[0] + x * Math.cos(r) + z * Math.sin(r), at[1] + y, at[2] - x * Math.sin(r) + z * Math.cos(r)];
    this.box(W * 2 - 0.12, 0.16, D * 2 - 0.12, 0x6a4a34, o(0, -0.08, 0), [0, r, 0]); this.rod(o(0, rise + 0.03, -e), o(0, rise + 0.03, e), 0.13, 0x9c4a30, 0.13, 6);
    if (hip) for (const x of [-1, 1]) for (const z of [-1, 1]) this.rod(o(x * W, 0.03, z * D), o(0, rise + 0.03, z * e), 0.09, 0x9c4a30, 0.09, 5);
    return this;
  }
  build() {
    if (this.parts.some((p) => p.attributes.surf)) for (const p of this.parts) if (!p.attributes.surf) p.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(p.attributes.position.count * 4), 4));
    const g = mergeGeometries(this.parts)!; this.parts.forEach((p) => p.dispose()); this.parts = []; return g; }
}
