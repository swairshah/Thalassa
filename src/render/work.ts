import * as THREE from 'three';
import { CLASSES } from '../sim/defs';
import { slipway } from '../sim/berths';
import type { World } from '../sim/world';
import type { Harbour, Role, Ship } from '../sim/types';
import { clamp } from '../sim/types';
import { tint, type Env } from './env';
import { Kit } from './kit';
import { ShipView, type Crowd } from './ships';

const LOAD = { fish: 0x9fc4cc, amber: 0xff9a1c, trade: 0xb58a4a, plank: 0x8d6f4c };
const MEN = [0xd8432a, 0xf6ead2, 0x7a94a8];

interface Site { job: object; ship: ShipView; frame: THREE.Mesh; props: THREE.Mesh; at: ReturnType<typeof slipway>; y: number; land: boolean; L: number; staging: number }
interface Pier { a: THREE.Vector2; b: THREE.Vector2; c: THREE.Vector2 }

/** People at work: shipwrights on the slip, and porters between a moored ship and the quay. */
export class Work {
  boxes: THREE.InstancedMesh; private n = 0; private sites = new Map<number, Site>(); private piers = new Map<number, Pier | null>(); private shape = -1;
  private wood: THREE.Material; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color(); private up = new THREE.Vector3(0, 1, 0);

  constructor(private env: Env, private scene: THREE.Scene, private crowd: Crowd) {
    this.wood = tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { key: 'work' });
    this.boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), tint(env, new THREE.MeshStandardMaterial({ roughness: 0.7 }), { key: 'load' }), 400); this.boxes.setColorAt(0, new THREE.Color(1, 1, 1)); this.boxes.frustumCulled = false; this.boxes.castShadow = true; scene.add(this.boxes);
  }
  begin() { this.n = 0; }
  end() { this.boxes.count = this.n; this.boxes.instanceMatrix.needsUpdate = true; if (this.boxes.instanceColor) this.boxes.instanceColor.needsUpdate = true; }
  private box(x: number, y: number, z: number, w: number, h: number, d: number, turn: number, col: number) { if (this.n >= 400) return; this.boxes.setMatrixAt(this.n, this.m.compose(this.p.set(x, y, z), this.q.setFromAxisAngle(this.up, turn), this.s.set(w, h, d))); this.boxes.setColorAt(this.n++, this.c.setHex(col)); }

  /** The ship on the slip: keel and ribs first, then planks from the keel up, then mast and sail. */
  build(w: World, h: Harbour, t: number, chips: (x: number, y: number, z: number) => void) {
    const job = w.visible(w.me, h.x, h.z) ? h.queue[0] : undefined; let v = this.sites.get(h.id);
    if (v && v.job !== job) { v.ship.dispose(); v.frame.removeFromParent(); v.props.removeFromParent(); v.frame.geometry.dispose(); v.props.geometry.dispose(); this.sites.delete(h.id); v = undefined; }
    if (!job) return; if (!v) { v = this.lay(w, h, job.cls); v.job = job; this.sites.set(h.id, v); }
    const u = clamp(1 - job.t / CLASSES[job.cls].time, 0, 1), { at, L } = v;
    v.ship.built.value = u < 0.18 ? -9 : u < 0.68 ? -1.2 + ((u - 0.18) / 0.5) * 4.4 : u < 0.84 ? 3.2 + ((u - 0.68) / 0.16) * 16 : 99;
    v.frame.visible = u < 0.6; v.frame.geometry.setDrawRange(0, Math.ceil((v.frame.geometry.attributes.position.count / 3) * clamp(0.12 + u / 0.2, 0, 1)) * 3);
    for (const g of v.ship.sails) { g.visible = u > 0.8; g.scale.y = clamp((u - 0.8) / 0.15, 0.05, 1); } for (const g of v.ship.arms) g.visible = u > 0.75;
    const men = job.cls === 'boat' ? 3 : 6, cs = Math.cos(at.r), sn = Math.sin(at.r);
    for (let i = 0; i < men; i++) { const side = i % 2 ? 1 : -1, a = side * v.staging, d = (Math.floor(i / 2) - (Math.ceil(men / 2) - 1) / 2) * L * 0.24 + Math.sin(t * 0.35 + i) * 0.95, x = at.x + a * cs + d * sn, z = at.z - a * sn + d * cs, y = v.land ? Math.max(0.3, w.map.h(x, z)) : 1.1, hit = Math.max(0, Math.sin(t * 6 + i * 2)); this.crowd.man(x, y + hit * 0.022, z, at.r - side * 1.57 + Math.sin(t * 6 + i * 2) * 0.075, MEN[i % 3]); if (hit > 0.98 && Math.random() < 0.3) chips(x - side * cs * 0.8, y + 1.2, z + side * sn * 0.8); }
  }
  private lay(w: World, h: Harbour, role: Role): Site {
    const L = CLASSES[role].length, at = slipway(h, role, L), land = role === 'boat' || !h.plots.some((q) => q.what === 'yard'), y = land ? Math.max(0.4, w.map.h(at.x, at.z)) + 0.55 : 1.5;
    const ship = new ShipView(this.env, { role, faction: h.faction, cls: CLASSES[role], id: 0 } as Ship);
    const { beam: B, keels, Z, half, top } = ship.model!.form;
    ship.root.position.set(at.x, y, at.z); ship.root.rotation.y = at.r; this.scene.add(ship.root);
    const k = new Kit(), n = Math.round(L*.75);
    for (const x of keels) {
      k.rod([x,-.75,Z(.08)],[x,-.75,Z(.92)],.17,0x7a5836);
      for (const t of [0,1]) k.rod([x,-.75,Z(t ? .92 : .08)],[x,top(t),Z(t)],.15,0x7a5836);
      for (let i=0; i<n; i++) {
        const t = .08+(i+.5)/n*.84, z = Z(t), width = half(t)-Math.abs(x);
        for (const e of [-1,1]) {
          k.rod([x,-.75,z],[x+e*width*.7,-.35,z],.1,0xb58a58);
          k.rod([x+e*width*.7,-.35,z],[x+e*width,top(t),z],.1,0xb58a58,.07);
        }
      }
    }
    const f = new THREE.Mesh(k.build(), this.wood); f.position.set(at.x, y, at.z); f.rotation.y = at.r; f.castShadow = true;
    // Shores and a staging of planks hold the hull up while it is worked on.
    const c = new Kit(), D = B + .95, base = land ? -1.4 : -4.5; if (!land) { c.box(D * 2 + 1.6, 0.22, L * 0.9, 0x8d6f4c, [0, -0.5, -L * 0.04]); for (let i = 0; i < 5; i++) for (const e of [-1, 1]) c.rod([e * D, base, (i / 4 - 0.5) * L * 0.82], [e * D, -0.5, (i / 4 - 0.5) * L * 0.82], 0.2, 0x5a4632); }
    for (let i = 0; i < 4; i++) for (const e of [-1, 1]) c.rod([e * (D - 0.2), -0.5, (i / 3 - 0.5) * L * 0.6], [e * B * 0.44, 0.7, (i / 3 - 0.5) * L * 0.6], 0.09, 0x94714a); for (let i = 0; i < 5; i++) c.box(0.3, 0.2, L * 0.3, 0xb58a58, [D + 0.5 - i * 0.02, -0.3 + (i % 3) * 0.22, -L * 0.2 + (i > 2 ? 0.4 : 0)]);
    const p = new THREE.Mesh(c.build(), this.wood); p.position.copy(f.position); p.rotation.y = at.r; p.castShadow = p.receiveShadow = true; this.scene.add(f, p);
    return { job: {}, ship, frame: f, props: p, at, y, land, L, staging: D };
  }

  /** The way from a berth onto its pier and along to the quay. */
  private pier(w: World, s: Ship): Pier | null {
    if (this.shape !== w.map.version) { this.shape = w.map.version; this.piers.clear(); } const b = s.berth!.b, old = this.piers.get(b.key); if (old !== undefined) return old; let out: Pier | null = null;
    for (const side of [-1, 1]) for (const d of [3.6, 5.2, 6.6]) { const nx = Math.cos(b.r) * side, nz = -Math.sin(b.r) * side, x = b.x + nx * d, z = b.z + nz * d; if (out || !w.map.inside(x, z, 0)) continue; const dx = b.small ? nx : Math.sin(b.r), dz = b.small ? nz : Math.cos(b.r), run = b.small ? 19 : 13; const mid = b.small ? d + 1.4 : 6.6, a = new THREE.Vector2(b.x + nx * mid, b.z + nz * mid); out = { a: new THREE.Vector2(b.x + nx * 1.1, b.z + nz * 1.1), b: a, c: new THREE.Vector2(a.x + dx * run, a.y + dz * run) }; }
    this.piers.set(b.key, out); return out;
  }
  /** Mooring lines, a gangplank, and whoever has work to do between ship and shore. */
  moor(w: World, s: Ship, y: number, t: number, near: boolean, rope: (a: THREE.Vector3, b: THREE.Vector3) => void) {
    const P = this.pier(w, s); if (!P) return; const { a, b, c } = P, L = s.cls.length * 0.36, sx = Math.sin(s.h), sz = Math.cos(s.h), top = 1.92;
    for (const e of [-1, 1]) rope(new THREE.Vector3(s.x + sx * L * e, y + 1.5, s.z + sz * L * e), new THREE.Vector3(b.x + sx * L * e * 0.55, top + 0.2, b.y + sz * L * e * 0.55));
    if (!near) return; const gap = a.distanceTo(b), turn = Math.atan2(b.x - a.x, b.y - a.y); this.box((a.x + b.x) / 2, top + 0.12, (a.y + b.y) / 2, 0.9, 0.12, gap, turn, LOAD.plank);
    const manual = s.handling && s.handling.until > w.time && s.handling.harbour === s.berth?.b.harbour ? s.handling : null;
    const auto = s.helm?.v.k === 'dock' && s.orders[0]?.k !== 'dock';
    const kind = manual?.kind ?? s.cargo?.kind, out = (auto || manual) && (kind === 'fish' || kind === 'amber');
    const trade = !!manual || (s.role === 'trader' && auto && s.orders[0]?.k === 'trade');
    const mend = !w.harbours[s.berth!.b.harbour].outpost && (s.hull < s.maxHull * 0.99 || !!s.refit);
    if (!out && !trade && !mend) return;
    const men = out || trade ? 5 : 3, run = b.distanceTo(c), all = gap + run, col = out ? LOAD[kind as 'fish' | 'amber'] : trade ? LOAD.trade : LOAD.plank, inward = manual?.load ?? (!out && (mend || !kind));
    for (let i = 0; i < men; i++) { const u = (t * 0.95 / Math.max(1, all) + i / men) % 1, go = u < 0.5, d = (go ? u * 2 : 2 - u * 2) * all, k = d < gap ? d / gap : (d - gap) / run, A = d < gap ? a : b, B = d < gap ? b : c, off = 0.42, h = Math.atan2(B.x - A.x, B.y - A.y) + (go ? 0 : Math.PI), x = A.x + (B.x - A.x) * k + Math.cos(h) * off, z = A.y + (B.y - A.y) * k - Math.sin(h) * off, yy = top + (d < gap ? 0.2 : 0.05) + Math.abs(Math.sin(t * 6 + i)) * 0.035; this.crowd.man(x, yy, z, h, MEN[(i + 1) % 3]); if (go !== inward) this.box(x + Math.sin(h) * 0.35, yy + 0.95, z + Math.cos(h) * 0.35, col === LOAD.plank ? 0.25 : 0.62, col === LOAD.plank ? 0.12 : 0.5, col === LOAD.plank ? 1.9 : 0.62, h, col); }
    // What has been landed piles up at the end of the pier until the hold is empty.
    if (out) { const n = Math.min(9, Math.floor(Number(s.mem.landed ?? 0) / 5)); for (let i = 0; i < n; i++) this.box(c.x + ((i % 3) - 1) * 0.8, 2.6 + Math.floor(i / 6) * 0.6, c.y + (Math.floor(i / 3) % 2) * 0.8, 0.7, 0.6, 0.7, i * 0.2, col); }
  }
}

/** Fish you can see: backs breaking the surface, and now and then a leap. */
export class Shoals {
  mesh: THREE.InstancedMesh; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1);
  constructor(env: Env) {
    const k = new Kit(); k.add(new THREE.SphereGeometry(0.5, 10, 7), (_, y) => new THREE.Color(y > 0.08 ? 0x2f5f78 : 0xdfeaf0), [0, 0, 0], [0, 0, 0], [0.62, 1, 3]);
    const tail = new THREE.BufferGeometry(); tail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -1.25, 0, 0.75, -2.2, 0, -0.75, -2.2, 0, 0, -1.25, 0, -0.75, -2.2, 0, 0.75, -2.2, 0, 0.42, 0.5, 0, 0.95, -0.35, 0, 0.42, -0.5, 0, 0.42, 0.5, 0, 0.42, -0.5, 0, 0.95, -0.35], 3)); tail.computeVertexNormals(); k.add(tail, 0x274c60);
    this.mesh = new THREE.InstancedMesh(k.build(), tint(env, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.35 }), { key: 'fish' }), 420); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.count = 0;
  }
  update(w: World, t: number, wave: (x: number, z: number) => number, splash: (x: number, z: number) => void) {
    let n = 0; for (const b of w.shoals) { if (b.kind !== 'fish' || !b.fish || !w.known(w.me, b)) continue; const all = Math.ceil(34 * clamp(b.fish / b.capacity, 0.1, 1));
      for (let i = 0; i < all && n < 420; i++) { const ring = 3.5 + ((i * 7.3) % 13), dir = i % 9 === 0 ? -1 : 1, a = i * 2.4 + (t * dir * 2.6) / ring, x = b.x + Math.sin(a) * ring, z = b.z + Math.cos(a) * ring, k = (t * 0.22 + i * 0.137) % 1, leap = i % 3 === 0 && k < 0.2 ? Math.sin((k / 0.2) * Math.PI) : 0, tilt = leap ? -Math.cos((k / 0.2) * Math.PI) * 0.9 : 0;
        if (w.map.h(x,z) >= 0) continue;
        if (leap && (k < 0.012 || k > 0.19) && Math.random() < 0.3) splash(x, z);
        this.e.set(tilt, a + dir * 1.57 + Math.sin(t * 5 + i) * 0.16, 0); this.mesh.setMatrixAt(n++, this.m.compose(this.p.set(x, wave(x, z) + 0.045 + Math.sin(t * 1.3 + i * 2) * 0.07 + leap * 1.1, z), this.q.setFromEuler(this.e), this.s.setScalar(0.31 + (i % 4) * 0.045))); } }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
