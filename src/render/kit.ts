import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Collects simple shapes into a single vertex-coloured mesh. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number | ((x: number, y: number, z: number) => THREE.Color), at: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: number | [number, number, number] = 1) {
    let q = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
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
  build() { const g = mergeGeometries(this.parts)!; this.parts.forEach((p) => p.dispose()); this.parts = []; return g; }
}
