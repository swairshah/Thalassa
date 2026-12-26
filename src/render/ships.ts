import * as THREE from 'three';
import { FACTIONS } from '../sim/defs';
import { fitDeck, hullForm, plankHull } from './hulls';
import type { FactionId, Role, Ship } from '../sim/types';
import { tint, type Env } from './env';
import { Kit } from './kit';

type V3 = THREE.Vector3Tuple;
interface Model {
  hull: THREE.BufferGeometry;
  plates: THREE.BufferGeometry;
  masts: { at: V3; w: number; h: number }[];
  oars: { x: number; y: number; z: number; side: number; len: number }[];
  crew: V3[];
  arms: V3[];
  form: ReturnType<typeof hullForm>;
  outline: THREE.Vector3[];
}

type Hull = Exclude<Role, 'monster'>;
// Sail station, width and mast height as fractions of overall length.
const SPEC: Record<Hull, { rig: V3; oars: number; rows: number; crew: number }> = {
  siege: { rig: [.46,.32,.37], oars: 12, rows: 1, crew: 10 },
  scout: { rig: [.46,.51,.62], oars: 10, rows: 1, crew: 6 },
  boarder: { rig: [.24,.38,.41], oars: 12, rows: 1, crew: 28 },
  ram: { rig: [.32,.34,.32], oars: 16, rows: 2, crew: 10 },
  bomber: { rig: [.22,.33,.35], oars: 7, rows: 1, crew: 6 },
  fire: { rig: [.17,.32,.38], oars: 8, rows: 1, crew: 4 },
  boat: { rig: [.58,.46,.42], oars: 2, rows: 1, crew: 2 },
  trader: { rig: [.57,.57,.58], oars: 0, rows: 0, crew: 4 },
  flagship: { rig: [.365,.43,.57], oars: 20, rows: 3, crew: 24 },
};
const cache = new Map<string, Model>();

// Cache support points for the selection brackets, including overhanging equipment.
function outline(hull: THREE.BufferGeometry) {
  const points = hull.attributes.position, p = new THREE.Vector3();
  const result = new Set<number>();
  for (const x of [-1,0,1]) for (const y of [-1,0,1]) for (const z of [-1,0,1]) {
    if (!x && !y && !z) continue;
    const direction = new THREE.Vector3(x,y,z);
    let best = -Infinity, index = 0;
    for (let i=0; i<points.count; i++) {
      const dot = p.fromBufferAttribute(points,i).dot(direction);
      if (dot > best) { best = dot; index = i; }
    }
    result.add(index);
  }
  return Array.from(result, i => new THREE.Vector3().fromBufferAttribute(points,i));
}

function model(role: Hull, faction: FactionId, L: number): Model {
  const key = role + faction;
  const hit = cache.get(key); if (hit) return hit;
  const s = SPEC[role], k = new Kit();
  const form = hullForm(role,L), { half, top, Z, deckY, beam } = form;
  plankHull(k,role,faction,form);
  const arms = fitDeck(k,role,faction,form);
  for (const e of [-1,1]) {
    const x = e * half(.13), z = Z(.13);
    k.rod([x,top(.13)+.54,z],[x+e*.58,-1.3,z-1.62],.11,0x5c4229);
    k.box(.14,1.62,.64,0x5c4229,[x+e*.5,-.56,z-1.38],[.3,0,0]);
  }
  const masts: Model['masts'] = [];
  for (let i = 0; i < (role === 'flagship' ? 2 : 1); i++) {
    const t = i ? .89 : s.rig[0], z = Z(t), y = deckY(t), big = i === 0, h = (big ? s.rig[2] : .37) * L + 1.5;
    k.rod([0, y, z], [0, y + h, z + (big ? 0 : 1)], 0.2, 0x5f452c, 0.12);
    k.add(new THREE.SphereGeometry(0.2, 8, 6), 0xe2b254, [0, y + h + 0.1, z + (big ? 0 : 1)]);
    const w = (big ? s.rig[1] : .31) * L;
    masts.push({ at: [0, y + h - 0.7, z + (big ? 0.25 : 1.2)], w, h: h * 0.66 });
    if (big) { for (const e of [-1, 1]) for (const q of [-0.13, 0, 0.13]) k.rod([0, y + h - 0.4, z], [e * half(t + q) * 0.98, top(t + q), z + q * L], 0.028, 0x2e2418, 0.028, 3); k.rod([0, y + h - 0.3, z], [0, top(1) + 0.6, Z(1)], 0.03, 0x2e2418, 0.03, 3); k.rod([0, y + h - 0.3, z], [0, top(0) + 0.5, Z(0)], 0.03, 0x2e2418, 0.03, 3); }
  }
  const oars: Model['oars'] = [], crew: V3[] = [];
  for (let r=0; r<s.rows; r++) for (let i=0; i<s.oars; i++) for (const side of [-1,1]) {
    const t = role === 'boat' ? .14+.54*i : .2 + ((i + r*.33)/s.oars)*.6;
    oars.push({ x: half(t), y: Math.min(top(t)-.12,.94+r*.42), z: Z(t), side, len: beam*.6+2.1+r*.45 });
  }
  for (let i=0; i<s.crew; i++) {
    const u = Math.floor(i/2) / (s.crew/2);
    const t = role === 'fire' ? .11+.25*u : role === 'siege' ? .33+.3*u : role === 'trader' ? .58+.28*u : .21+.59*u;
    const x = half(t) * (role === 'boarder' && i%4 < 2 ? .28 : role === 'bomber' ? .83 : .74);
    crew.push([i%2 ? -x : x,deckY(t),Z(t)]);
  }
  const plates = new Kit(), span = .82 / Math.ceil(L / 2);
  for (let a = .09; a < .9; a += span) for (const side of [-1,1]) {
    const b = a + span, t = (a+b)/2;
    plates.box(.47, top(t) * .58, Math.hypot(half(a)-half(b), L * span) * .94, 0xedac51,
      [side * (half(t) + .12), top(t) - top(t) * .35, Z(t)],
      [0, side * Math.atan2(half(b)-half(a),L * span), -side * .32]);
  }
  const hull = k.build();
  const out: Model = { hull, plates: plates.build(), masts, oars, crew, arms, form, outline: outline(hull) };
  cache.set(key, out);
  return out;
}

const sailTex = new Map<FactionId, THREE.CanvasTexture>();
function sailTexture(f: FactionId) {
  const hit = sailTex.get(f); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!;
  const F = FACTIONS[f], hex = (n: number) => '#' + n.toString(16).padStart(6, '0'), base = f === 3 ? '#d9a520' : f === 2 ? '#e6d5a8' : '#fff2d2';
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  g.fillStyle = hex(F.primary); g.strokeStyle = hex(F.primary);
  if (f === 1) {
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
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; sailTex.set(f, t); return t;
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
const throwingArm = new Kit().rod([0,0,0],[0,1.3,-3.3],.25,0xcb9245)
  .add(new THREE.SphereGeometry(.82,9,6),0x343031,[0,1.63,-3.4]).build();
const recessedArm = new Kit().rod([0,0,0],[0,.29,-3.25],.22,0x754622,.15)
  .add(new THREE.CylinderGeometry(.54,.36,.32,10),0x423027,[0,.42,-3.26])
  .add(new THREE.TorusGeometry(.52,.06,4,10),0xc08c4b,[0,.59,-3.26],[Math.PI/2,0,0]).build();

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
    const mat = tint(env, new THREE.MeshStandardMaterial({ map: sailTexture(ship.faction), side: THREE.DoubleSide, roughness: 0.95 }), {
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
    for (const a of m.arms) {
      const arm = new THREE.Mesh(ship.role === 'bomber' ? recessedArm : throwingArm, wood);
      arm.position.set(...a); arm.castShadow = true;
      this.arms.push(arm); this.body.add(arm);
    }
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
    if (!s.docked) m.oars.forEach((o, i) => {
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
      this.l.compose(this.p.set(c[0] * (1 - rush) + foe * rush * m.form.beam * (0.4 + (i % 4) * 0.22), c[1], c[2] * (foe ? 0.75 : 1)), this.q.setFromEuler(this.e), this.s.set(1, 1, 1));
      this.crew.setMatrixAt(this.c, this.m.multiplyMatrices(W, this.l));
      this.crew.setColorAt(this.c++, this.col.setHex(i % 3 ? FACTIONS[f].primary : FACTIONS[f].secondary));
    }
  }
  /** One person on their own feet, away from any deck. */
  man(x: number, y: number, z: number, h: number, colour: number) { if (this.c >= CREW) return; this.e.set(0, h, 0); this.crew.setMatrixAt(this.c, this.l.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s.setScalar(1.04))); this.crew.setColorAt(this.c++, this.col.setHex(colour)); this.s.set(1, 1, 1); }
  end() { this.oars.count = this.o; this.crew.count = this.c; this.oars.instanceMatrix.needsUpdate = this.crew.instanceMatrix.needsUpdate = true; if (this.crew.instanceColor) this.crew.instanceColor.needsUpdate = true; }
}
