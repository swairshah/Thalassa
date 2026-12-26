import type { Building, Harbour } from '../sim/types';
import { lowStock } from '../sim/supplies';
import { BUILDING_LIST } from '../sim/defs';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Sky } from '../sim/missions';
import { TOWER_DOWN, type World } from '../sim/world';
import { clamp, lerp, wrap, type SimEvent, type Vec } from '../sim/types';
import { Env, FIRES, tint } from './env';
import { Debris, Particles } from './fx';
import { Kit } from './kit';
import { makeHarbour, makeLand } from './land';
import { makeOcean, makeShroud, makeSky, Wake } from './ocean';
import { Crowd, ShipView } from './ships';
import { slipway } from '../sim/berths';
import { Shoals, Work } from './work';

/** A mark on the water. `hull` hugs a ship's waterline, `ghost` previews one, `star` marks a place. */
export interface Mark { k: 'hull' | 'ghost' | 'star'; x: number; z: number; h: number; w: number; l: number; color: string; a?: number; /** Hull condition, 0 to 1. */ v?: number }

const w0 = (p: string) => (p === 'mending' ? [1, 6, 4] : p === 'fury' ? [8, 1.4, 0.6] : [4, 5, 7]);

export class View {
  r: THREE.WebGLRenderer; cam = new THREE.PerspectiveCamera(38, 1, 1, 9000); scene = new THREE.Scene();
  env!: Env; w!: World; fx!: Particles; ships = new Map<number, ShipView>();
  /** Camera rig: focus point, distance, yaw. Goals are chased smoothly. */
  at = { x: 0, z: 0, d: 170, yaw: 0 }; goal = { x: 0, z: 0, d: 170, yaw: 0 };
  tiltBias = 0; shake = 0; rings: Mark[] = []; t = 0; fps = 60; follow: number | null = null;
  private composer!: EffectComposer; private bloom!: UnrealBloomPass; private grade!: ShaderPass; private shroud!: ShaderPass; private sun!: THREE.DirectionalLight; private wake!: Wake; private crowd!: Crowd; private debris!: Debris;
  low = false; private scale = 0.75; private since = 0;
  private work!: Work; private fish!: Shoals; private launches = new Map<number, { x: number; z: number; t: number }>();
  private isle!: THREE.Object3D; private shape = 0;
  private towns: { key: string; g: THREE.Group }[] = []; private stones!: THREE.InstancedMesh; private shafts!: THREE.InstancedMesh; private ropes!: THREE.InstancedMesh; private ringMesh!: THREE.InstancedMesh; private ringCol!: THREE.InstancedBufferAttribute; private ringDim!: THREE.InstancedBufferAttribute;
  private chests!: THREE.InstancedMesh; private lumps!: THREE.InstancedMesh; private gulls!: THREE.InstancedMesh; private rain: THREE.LineSegments | null = null; private lights: THREE.PointLight[] = []; private nextBolt = 4; private sky!: THREE.HemisphereLight; private dome!: THREE.Object3D; private sheen: THREE.WebGLRenderTarget | null = null; private taken = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private up = new THREE.Vector3(0, 1, 0);

  constructor(public canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false });
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.toneMapping = THREE.ACESFilmicToneMapping;
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight, pr = this.low ? this.scale : Math.min(devicePixelRatio, 2);
    this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    if (!this.low) { this.composer?.setPixelRatio(pr); this.composer?.setSize(w, h); }
  }

  /** Low detail draws straight to the screen at reduced size, with no shadows, bloom or ray-marched cloud. */
  setLow(low: boolean) { if (low === this.low) return; this.low = low; if (this.w) this.start(this.w, this.env.sky); }
  /** In low detail, trades sharpness for a steady picture. */
  private pace(real: number) {
    if (!this.low || (this.since += real) < 1.5) return; this.since = 0; const to = clamp(this.scale * (this.fps < 26 ? 0.86 : this.fps > 48 ? 1.08 : 1), 0.4, 1);
    if (Math.abs(to - this.scale) > 0.01) { this.scale = to; this.resize(); }
  }

  /** The sky as the materials reflect it. Taken again as the hours pass. */
  private reflect() {
    if (this.low) { this.scene.environment = null; return; }
    const S = this.scene, pm = new THREE.PMREMGenerator(this.r), only = new THREE.Scene(), old = this.sheen; only.add(this.dome);
    this.sheen = pm.fromScene(only, 0.02, 1, 300); S.environment = this.sheen.texture; S.environmentIntensity = 0.55; S.add(this.dome); pm.dispose(); old?.dispose(); this.taken = this.env.hour;
  }

  start(w: World, sky: Sky) {
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { if (!(o.material as THREE.Material).userData.keep) (o.material as THREE.Material).dispose(); } });
    this.scene.clear(); this.ships.clear(); this.towns = []; this.lights = []; this.wake?.dispose(); this.env?.dispose(); this.follow = null; this.rain = null;
    this.shape = w.map.version; this.w = w; const env = (this.env = new Env(sky, w.map, w.wind.dir, this.low)), d = env.def, S = this.scene;
    this.r.toneMappingExposure = d.exposure;
    const dome = makeSky(env); S.add(dome);
    this.dome = dome; this.reflect();
    const sun = (this.sun = new THREE.DirectionalLight(d.sunCol, d.sunPow)); sun.castShadow = !this.low; this.r.shadowMap.enabled = !this.low; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.35; S.add(sun, sun.target);
    this.sky = new THREE.HemisphereLight(d.ambient, d.ground, d.ambPow * 0.75); S.add(this.sky);
    this.wake = new Wake(this.low ? 512 : 2048); this.fx = new Particles(env); this.crowd = new Crowd(env); this.work = new Work(env, S, this.crowd); this.fish = new Shoals(env); S.add(this.fish.mesh); this.launches.clear();
    const std = (o: THREE.MeshStandardMaterialParameters, key: string) => tint(env, new THREE.MeshStandardMaterial(o), { key });
    this.debris = new Debris(std({ color: 0x6b4c30, roughness: 0.9 }, 'debris'));
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const q = new THREE.InstancedMesh(g, m, n); q.count = 0; q.frustumCulled = false; q.castShadow = true; S.add(q); return q; };
    this.stones = inst(new THREE.IcosahedronGeometry(0.6, 1), std({ color: 0x6d675c, roughness: 0.95 }, 'stone'), 256);
    this.lumps = inst(new THREE.OctahedronGeometry(1), std({ color: 0xffc95a, roughness: 0.35, metalness: 0.2, emissive: 0xd8760a, emissiveIntensity: 0.42 }, 'amber'), 4096);
    this.lumps.castShadow = false;
    this.shafts = inst(new THREE.BoxGeometry(0.09, 0.09, 1), std({ color: 0x3b2c1c }, 'shaft'), 2000);
    this.ropes = inst(new THREE.CylinderGeometry(0.06, 0.06, 1, 4).rotateX(Math.PI / 2), std({ color: 0xc8b48a }, 'rope'), 256);
    this.chests = inst(new Kit().box(1.8, 1.1, 1.2, 0x8a5a2c, [0, 0.2, 0]).box(1.9, 0.18, 1.3, 0xffc83a, [0, 0.75, 0]).add(new THREE.SphereGeometry(0.7, 8, 5, 0, 7, 0, 1.57), 0xffc83a, [0, 0.75, 0], [0, 0, 0], [1, 0.6, 0.7]).build(), std({ vertexColors: true, roughness: 0.4, metalness: 0.4, emissive: 0x6a4200, emissiveIntensity: 0.8 }, 'chest'), 128);
    const gull = new Kit().add(new THREE.SphereGeometry(1, 8, 5), 0xe8e4db, [0, 0, 0], [0, 0, 0], [0.106, 0.1, 0.38])
      .add(new THREE.SphereGeometry(0.1, 7, 5), 0xfff9ee, [0, 0.05, 0.32])
      .rod([0, 0.04, 0.37], [0, 0.02, 0.55], 0.045, 0xc79846, 0.01);
    for (const e of [-1, 1]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([
        0,0,.16, e*.55,.14,.12, 0,0,-.16, 0,0,-.16, e*.55,.14,.12, e*.63,.13,-.12,
        e*.55,.14,.12, e*.63,.13,-.12, e*1.02,.06,-.19
      ], 3));
      g.computeVertexNormals(); gull.add(g, 0xbac2c9);
      gull.rod([e * .93, .075, -.15], [e * 1.16, .02, -.29], .047, 0x37434b, .008);
    }
    this.gulls = inst(gull.build(), std({ vertexColors: true, side: THREE.DoubleSide }, 'gull'), 60);
    const rg = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); this.ringCol = new THREE.InstancedBufferAttribute(new Float32Array(400 * 4), 4); this.ringDim = new THREE.InstancedBufferAttribute(new Float32Array(400 * 4), 4); rg.setAttribute('rc', this.ringCol); rg.setAttribute('rd', this.ringDim);
    this.ringMesh = new THREE.InstancedMesh(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: env.u,
      vertexShader: 'attribute vec4 rc, rd; varying vec4 c, d; varying vec2 p; void main(){ c = rc; d = rd; p = position.xz * rd.xy; vec4 v = modelViewMatrix * instanceMatrix * vec4(position, 1.); v.xyz *= rd.z == 1. ? .94 : 1.; gl_Position = projectionMatrix * v; }', // Previews are pulled toward the eye so wave crests cannot cut them.
      fragmentShader: `varying vec4 c, d; varying vec2 p; uniform float uTime; uniform sampler2D uNoise;
        // Signed distance to a hull seen from above: two arcs meeting at bow and stern.
        float hull(vec2 q, float w, float l){ q = abs(q); float k = .5 * (l * l - w * w) / w; return (q.y - l) * k > q.x * l ? length(q - vec2(0., l)) : length(q + vec2(k, 0.)) - k - w; }
        void main(){ float a; vec3 col = c.rgb * (d.z < .5 ? .8 : 1.25); float n = texture2D(uNoise, p * .06 + uTime * .03).g;
          if (d.z > 1.5) { vec2 q = abs(p) / d.x; float s = 1. - pow(pow(q.x, .55) + pow(q.y, .55), 1.8); a = smoothstep(0., .18, s); }
          else { float M = 3.4, w = d.x - M, l = d.y - M, e = hull(p, w, l);
            if (d.z > .5) { float px = fwidth(e), keel = (1. - smoothstep(.06, .06 + px, abs(p.x))) * step(abs(p.y), l * .55), bow = 1. - smoothstep(.1, .1 + px, abs(abs(p.x) * .8 + p.y - l * .55)); bow *= step(abs(p.x), w * .45);
              a = (1. - smoothstep(.09, .09 + px, abs(e))) * .75 + step(e, 0.) * (.07 + .4 * max(keel, bow)); }
            else { // A brushed line from the prow aft, as long as the hull is sound. Dots mark what is lost.
              float px = fwidth(e), t = (l - p.y) / (2. * l), th = max(mix(.3, .1, clamp(t, 0., 1.)) * (.6 + n * .8), px * .8), k = abs(e - 1.) - th; vec2 o = vec2(mod(p.y, 2.) - 1., e - 1.); k = t < d.w ? k : length(o) - max(.19, px);
              vec2 b = p - vec2(0., l + 1.9); k = min(k, max(-.7 - b.y + abs(b.x) * .6, abs(b.x) - (1.1 - b.y) * .42)); float ink = 1. - smoothstep(0., px, k);
              a = .7 * (1. - smoothstep(.12, .12 + px * 1.5, k)); col = mix(vec3(.006, .003, .008), col, ink); a = max(a, ink); } }
          if (a < .01) discard; gl_FragColor = vec4(col, a * c.a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }), 400);
    this.ringMesh.frustumCulled = false; this.ringMesh.renderOrder = 5; this.ringMesh.count = 0;
    for (let i = 0; i < (this.low ? 0 : 5); i++) { const l = new THREE.PointLight(0xff7a2a, 0, 70, 1.6); this.lights.push(l); S.add(l); }
    S.add(makeOcean(env, this.wake), (this.isle = makeLand(env, w.map)), this.fx.mesh, this.crowd.oars, this.crowd.crew, this.debris.mesh, this.ringMesh);
    if (sky === 'storm') {
      const n = 5000, p = new Float32Array(n * 6); for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1, y = Math.random(), z = Math.random() * 2 - 1; p.set([x, y, z, x, y, z], i * 6); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, i) => i % 2), 1));
      this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: env.u, vertexShader: 'attribute float e; uniform float uTime; uniform vec2 uWind; void main(){ vec3 p = position; p.y = fract(p.y - uTime * 1.5); vec3 q = cameraPosition + vec3(p.x * 90., p.y * 90. - 60., p.z * 90.); q.xz -= uWind * (p.y * 26.); q += vec3(uWind.x * .5, -2.2, uWind.y * .5) * e; gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.); }', fragmentShader: 'void main(){ gl_FragColor = vec4(.75, .85, .9, .2); }' }));
      this.rain.frustumCulled = false; this.rain.renderOrder = 30; S.add(this.rain);
    }
    for (const _ of w.harbours) this.towns.push({ key: '', g: new THREE.Group() });
    env.update(0, 0, w, true);

    this.composer?.dispose(); if (this.low) return this.resize();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
    this.composer = new EffectComposer(this.r, rt); this.composer.addPass(new RenderPass(S, this.cam)); this.shroud = makeShroud(env, this.cam); const draw = this.shroud.render.bind(this.shroud); this.shroud.render = (r, w2, rb, ...q) => { this.shroud.uniforms.tDepth.value = rb.depthTexture; this.shroud.uniforms.uFrame.value = (this.shroud.uniforms.uFrame.value + 1) % 64; draw(r, w2, rb, ...q); }; this.composer.addPass(this.shroud);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.5, 1.2); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: { value: 0 } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'varying vec2 v; uniform sampler2D tDiffuse; uniform float t; void main(){ vec3 c = texture2D(tDiffuse, v).rgb; float l = dot(c, vec3(.3, .59, .11)); c = mix(vec3(l), c, 1.1); c = mix(c, c * c * (3. - 2. * c), .28); c += mix(vec3(-.004, .006, .014), vec3(.014, .005, -.012), l); vec2 q = v - .5; c *= 1. - dot(q, q) * .5; c += (fract(sin(dot(v * 917. + t, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .016; gl_FragColor = vec4(c, 1.); }' });
    this.composer.addPass(this.grade); this.resize();
  }

  look(x: number, z: number, d = this.goal.d, yaw = this.goal.yaw, snap = false) { Object.assign(this.goal, { x, z, d, yaw }); if (snap) Object.assign(this.at, this.goal); }
  pitch(d: number) { return clamp(lerp(0.3, 0.98, Math.pow(clamp((d - 30) / 430, 0, 1), 0.55)) + this.tiltBias, 0.12, 1.5); }
  project(x: number, y: number, z: number) { this.p.set(x, y, z).project(this.cam); return { x: (this.p.x * 0.5 + 0.5) * innerWidth, y: (-this.p.y * 0.5 + 0.5) * innerHeight, on: this.p.z < 1 && Math.abs(this.p.x) < 1.15 && Math.abs(this.p.y) < 1.2 }; }
  ground(px: number, py: number): Vec {
    const v = new THREE.Vector3((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2, 0.5).unproject(this.cam).sub(this.cam.position).normalize(), o = this.cam.position, t = v.y < -0.01 ? -o.y / v.y : 2000;
    return { x: clamp(o.x + v.x * t, -495, 495), z: clamp(o.z + v.z * t, -495, 495) };
  }
  /** The spot under a screen point, on the hillside where there is one. */
  land(px: number, py: number): Vec {
    const v = new THREE.Vector3((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2, 0.5).unproject(this.cam).sub(this.cam.position).normalize(), o = this.cam.position;
    if (v.y < -0.01) for (let t = Math.max(0, (60 - o.y) / v.y), end = -o.y / v.y; t < end; t += 0.8) { const x = o.x + v.x * t, z = o.z + v.z * t; if (this.w.map.h(x, z) >= o.y + v.y * t) return { x, z }; }
    return this.ground(px, py);
  }
  /** Where each building of a harbour stands. */
  sites(h: Harbour): [Building, { x: number; y: number; z: number }][] {
    return h.plots.map((q) => [q.what, { x: q.x, y: Math.max(1, this.w.map.h(q.x, q.z)), z: q.z }]);
  }
  /** Half-width of a ship including its oars' inner sweep, for waterline marks. */
  beamOf(id: number) { return this.ships.get(id)?.model?.form.beam ?? 6; }
  heightOf(id: number) { return this.ships.get(id)?.root.position.y ?? 0; }

  event(e: SimEvent) {
    const see = (x: number, z: number) => this.w.visible(this.w.me, x, z), fx = this.fx, near = (x: number, z: number, p: number) => { const d = Math.hypot(x - this.at.x, z - this.at.z); this.shake = Math.min(1.6, this.shake + p * clamp(1 - d / 220, 0, 1) * clamp(130 / this.at.d, 0, 1.4)); };
    const R = Math.random;
    if (e.k === 'shot' && see(e.x, e.z)) {
      const v = [...this.ships.values()].find((q) => Math.hypot(q.ship.x - e.x, q.ship.z - e.z) < 0.01);
      if (e.kind === 'stone' || e.kind === 'fire' || e.kind === 'lime') { if (v) v.recoil = 1; }
      if (e.kind === 'flame') { const L = v?.ship.cls.length ?? 10, x = e.x + Math.sin(e.h) * (L / 2 + 2), z = e.z + Math.cos(e.h) * (L / 2 + 2), d = Math.hypot(e.tx - x, e.tz - z) || 1; for (let i = 0; i < 9; i++) { const sp = 20 + R() * 12; fx.add(x, 3.5 + this.env.wave(x, z), z, { vx: ((e.tx - x) / d) * sp + (R() - 0.5) * 5, vy: 2 - R() * 3, vz: ((e.tz - z) / d) * sp + (R() - 0.5) * 5, life: 0.55 + R() * 0.4, s0: 1, s1: 5.5, r: 1.5, g: 1.1, b: 0.7, a: 0.5, add: 0.8, kind: 1, drag: 0.9 }); } if (R() < 0.6) fx.smoke(e.tx, 3, e.tz, 1.1, 0.06, 0.6); }
      if (e.kind === 'slam') { fx.splash(e.tx, e.tz, 2.4); this.debris.burst(e.tx, 3, e.tz, 14, 1.2); near(e.tx, e.tz, 0.7); }
    }
    if (e.k === 'impact' && see(e.x, e.z)) {
      if (e.kind === 'arrows' || e.kind === 'bolt') { if (!e.hit) { fx.splash(e.x, e.z, 0.25); } else if (e.kind === 'bolt') this.debris.burst(e.x, 2.5, e.z, 3, 0.5); return; }
      const land = this.w.map.h(e.x, e.z) > 0;
      if (e.hit || land) { this.debris.burst(e.x, 3, e.z, 11); for (let i = 0; i < 6; i++) fx.smoke(e.x, 2, e.z, 0.7, 0.5, 0.4); near(e.x, e.z, 0.35); } else { fx.splash(e.x, e.z, 1.35); this.wake.stamp(e.x, e.z, 0, 9, 9, 1); }
      if (e.kind === 'fire') fx.blast(e.x, 2, e.z, 1);
      if (e.kind === 'lime') for (let i = 0; i < 26; i++) { const q = R() * 6.3, v = 2 + R() * 7; fx.add(e.x, 2 + R() * 2, e.z, { vx: Math.sin(q) * v, vy: 1 + R() * 3, vz: Math.cos(q) * v, life: 2 + R() * 2, s0: 1.2, s1: 6, r: 1.6, g: 1.65, b: 1.4, a: 0.34 }); }
    }
    if (e.k === 'ram' && see(e.x, e.z)) { this.debris.burst(e.x, 2, e.z, 34, 1.2); fx.splash(e.x, e.z, 1.9); near(e.x, e.z, 1.1); const v = this.ships.get(e.target); if (v) v.heel += 0.35 * v.roll; }
    if (e.k === 'sunk' && see(e.x, e.z)) { fx.splash(e.x, e.z, 1.8); this.debris.burst(e.x, 2, e.z, 26); near(e.x, e.z, 0.5); if (this.w.byId.get(e.ship)?.burning) fx.blast(e.x, 3, e.z, 1.4); }
    if (e.k === 'towerDown') { const h = this.w.harbours[e.harbour]; for (let i = 0; i < 26; i++) fx.smoke(h.x + (R() - 0.5) * 24, 4 + R() * 9, h.z + (R() - 0.5) * 16, 1.6, 0.5, 0.6); this.debris.burst(h.x, 14, h.z, 40, 1.5); near(h.x, h.z, 1.2); }
    if (e.k === 'power') {
      const own = w0(e.what), n = 34;
      if (e.what === 'wrath') { for (let i = 0; i < n; i++) { const q = (i / n) * 6.283 * 3, r = 5 + (i / n) * 38; fx.splash(e.x + Math.sin(q) * r, e.z + Math.cos(q) * r, 0.9 + R() * 0.7); this.wake.stamp(e.x + Math.sin(q) * r, e.z + Math.cos(q) * r, 0, 15, 15, 1); } this.env.flash = 0.7; near(e.x, e.z, 1.6); }
      else for (const s of this.w.fleet(e.faction)) { if (e.what === 'mending' && Math.hypot(s.x - e.x, s.z - e.z) > 55) continue; for (let i = 0; i < 18; i++) { const q = R() * 6.3; fx.add(s.x + Math.sin(q) * s.cls.length * 0.4, 1, s.z + Math.cos(q) * s.cls.length * 0.4, { vy: 3 + R() * 6, life: 1.2 + R(), s0: 0.9, s1: 0.2, r: own[0], g: own[1], b: own[2], add: 1, kind: 2 }); } }
    }
    if (e.k === 'built') { const s = this.w.get(e.ship), h = this.w.harbours[e.harbour]; if (s) { const p = slipway(h, s.role, s.cls.length); if (Math.hypot(p.x - s.x, p.z - s.z) < 40) this.launches.set(s.id, { x: p.x - s.x, z: p.z - s.z, t: 0 }); if (see(s.x, s.z)) fx.splash(s.x, s.z, 1.2); } }
    if (e.k === 'treasure' && e.faction === this.w.me) for (let i = 0; i < 26; i++) fx.add(e.x, 1, e.z, { vx: (R() - 0.5) * 7, vy: 5 + R() * 7, vz: (R() - 0.5) * 7, life: 1 + R(), s0: 0.5, s1: 0.2, r: 7, g: 4.6, b: 1, add: 1, kind: 2, grav: 9 });
  }

  /** `a` is how far we are between two simulation ticks; `dt` is game time, `real` is wall time. */
  frame(a: number, dt: number, real: number) {
    const { w, env, fx, at, goal, cam } = this;
    this.t += dt; this.fps = this.fps * 0.95 + (1 / Math.max(real, 0.001)) * 0.05;
    if (this.follow !== null) { const s = w.get(this.follow); if (s) { goal.x = s.x; goal.z = s.z; } else this.follow = null; }
    goal.x = clamp(goal.x, -480, 480); goal.z = clamp(goal.z, -480, 480); goal.d = clamp(goal.d, 32, 620);
    const k = 1 - Math.exp(-real * 9); at.x += (goal.x - at.x) * k; at.z += (goal.z - at.z) * k; at.d += (goal.d - at.d) * k; at.yaw += wrap(goal.yaw - at.yaw) * k;
    const pitch = this.pitch(at.d), hz = Math.cos(pitch) * at.d; this.shake *= Math.exp(-real * 4.5);
    const sh = this.shake * this.shake * 0.12, j = (n: number) => Math.sin(performance.now() * 0.031 * n + n) * sh;
    cam.position.set(at.x + Math.sin(at.yaw) * hz + j(1), Math.sin(pitch) * at.d + j(1.7), at.z + Math.cos(at.yaw) * hz + j(2.3));
    cam.position.y = Math.max(cam.position.y, w.map.h(clamp(cam.position.x, -499, 499), clamp(cam.position.z, -499, 499)) + 7);
    cam.lookAt(at.x + j(1.3) * 0.4, 1.5, at.z); cam.updateMatrixWorld();
    env.update(this.t, dt, w);
    if (env.sky === 'storm' && (this.nextBolt -= dt) < 0) { this.nextBolt = 5 + Math.random() * 12; env.flash = 1.1; this.onThunder?.(); }

    // Light follows the camera so shadow detail is spent where you look.
    const span = clamp(at.d * 0.95, 60, 420), o = this.sun.shadow.camera, snap = (span * 2) / 4096;
    if (Math.abs(o.right - span) > span * 0.06) { o.left = o.bottom = -span; o.right = o.top = span; o.near = 1; o.far = 1400; o.updateProjectionMatrix(); }
    const fxx = Math.round((at.x - Math.sin(at.yaw) * span * 0.25) / snap / 8) * snap * 8, fz = Math.round((at.z - Math.cos(at.yaw) * span * 0.25) / snap / 8) * snap * 8;
    this.sun.target.position.set(fxx, 0, fz); this.sun.position.copy(this.sun.target.position).addScaledVector(env.u.uSun.value, 600);
    this.sun.intensity = env.def.sunPow + env.flash * 5; this.sun.color.setHex(env.def.sunCol); this.sky.color.setHex(env.def.ambient); this.sky.groundColor.setHex(env.def.ground); this.sky.intensity = env.def.ambPow * (this.low ? 1.25 : 0.75); this.r.toneMappingExposure = env.def.exposure;
    if (Math.abs(env.hour - this.taken) > 0.7) this.reflect();

    const fires: { x: number; y: number; z: number; p: number }[] = [];
    this.stepShips(a, dt, fires); this.stepProjectiles(a, dt, fires); this.stepTowns(dt, fires); this.stepProps(); this.stepRings();
    fires.sort((p, q) => q.p / (60 + Math.hypot(q.x - at.x, q.z - at.z)) - p.p / (60 + Math.hypot(p.x - at.x, p.z - at.z)));
    const F = env.u.uFires.value as THREE.Vector4[], day = env.def.fire; for (let i = 0; i < FIRES; i++) { const f = fires[i], fl = f ? f.p * day * (0.8 + 0.2 * Math.sin(this.t * 17 + i * 3)) : 0; F[i].set(f?.x ?? 0, f?.y ?? 0, f?.z ?? 0, fl); if (i < this.lights.length) { this.lights[i].position.set(f?.x ?? 0, (f?.y ?? 0) + 2, f?.z ?? 0); this.lights[i].intensity = fl * 130; } }
    const ws = 1.5 + w.wind.strength * 5; fx.update(dt, Math.sin(w.wind.dir) * ws, Math.cos(w.wind.dir) * ws);
    this.debris.update(dt, (x, z) => env.wave(x, z), (x, z) => { if (Math.random() < 0.3) fx.splash(x, z, 0.15); });
    this.wake.render(this.r, dt);
    this.pace(real); if (this.low) { this.r.setRenderTarget(null); this.r.render(this.scene, cam); return; }
    this.grade.uniforms.t.value = (performance.now() * 0.001) % 10;
    this.composer.render();
  }
  onThunder: (() => void) | null = null;

  private stepShips(a: number, dt: number, fires: { x: number; y: number; z: number; p: number }[]) {
    const { w, env, fx, at } = this, R = Math.random; let rope = 0; this.crowd.begin(); this.work.begin();
    const tie = (A: THREE.Vector3, B: THREE.Vector3) => { if (rope >= 256) return; const M = A.clone().add(B).multiplyScalar(0.5); this.q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), B.clone().sub(A).normalize()); this.ropes.setMatrixAt(rope++, this.m.compose(M, this.q, this.s.set(1, 1, A.distanceTo(B)))); this.s.set(1, 1, 1); };
    for (const h of w.harbours) this.work.build(w, h, this.t, (cx, cy, cz) => fx.add(cx, cy, cz, { vx: (R() - 0.5) * 3, vy: 1 + R() * 2, vz: (R() - 0.5) * 3, life: 0.6, s0: 0.25, s1: 0.1, r: 0.8, g: 0.6, b: 0.35, a: 0.9, grav: 9 }));
    const seen = new Set<number>(), taken = new Map(w.ships.filter((s) => s.alive && s.grapple).map((s) => [s.grapple, s]));
    for (const s of w.ships) {
      let v = this.ships.get(s.id); seen.add(s.id);
      if (v && v.faction !== s.faction) { const o = v; v.dispose(); v = undefined; const n = new ShipView(env, s); n.phase = o.phase; this.ships.set(s.id, n); this.scene.add(n.root); v = n; }
      if (!v) { v = new ShipView(env, s); this.ships.set(s.id, v); this.scene.add(v.root); }
      // A new ship runs down the slip and into the water.
      let ox = 0, oz = 0; const go = this.launches.get(s.id); if (go) { go.t += dt / 2.6; const u = 1 - Math.min(1, go.t) ** 2; ox = go.x * u; oz = go.z * u; if (go.t >= 1) { this.launches.delete(s.id); fx.splash(s.x, s.z, 1.1); } }
      const x = lerp(s.px, s.x, a) + ox, z = lerp(s.pz, s.z, a) + oz, h = s.ph + wrap(s.h - s.ph) * a, L = s.cls.length, sx = Math.sin(h), sz = Math.cos(h);
      const shown = s.role === 'monster' ? w.visible(w.me, s.x, s.z) : w.sees(w.me, s); v.root.visible = shown;
      if (!shown) continue;
      const hy = env.wave(x, z), bow = env.wave(x + sx * L * 0.35, z + sz * L * 0.35), st = env.wave(x - sx * L * 0.35, z - sz * L * 0.35), pt = env.wave(x + sz * 2.5, z - sx * 2.5), sb = env.wave(x - sz * 2.5, z + sx * 2.5);
      const hp = s.hull / s.maxHull;
      if (s.role === 'monster') {
        const up = s.alive && w.sees(w.me, s) ? 1 : 0; v.rise += (up - v.rise) * (1 - Math.exp(-dt * 1.8)); v.thrash.value = v.rise;
        v.root.position.set(x, hy - 30 * (1 - v.rise) + (s.alive ? 0 : -(w.time - s.sinkAt) * 3), z); v.root.rotation.y = h;
        if (R() < dt * (4 + v.rise * 30)) { const q = R() * 6.3; fx.splash(x + Math.sin(q) * 9, z + Math.cos(q) * 9, 0.4 + v.rise * 0.4); this.wake.stamp(x, z, 0, 26, 26, 0.75); }
        continue;
      }
      v.heel *= Math.exp(-dt * 1.4);
      let y = (hy + bow + st) / 3 - (1 - hp) * 0.55, px = -Math.atan2(bow - st, L * 0.7), rz = Math.atan2(pt - sb, 5) * 0.7 + v.heel + (1 - hp) * 0.09 * v.roll + Math.sin(this.t * 0.9 + s.id) * 0.025 * env.def.sea;
      if (!s.alive) {
        const t = w.time - s.sinkAt; v.sink = t; const e = Math.min(1, t / 9);
        y -= e * e * (L * 0.75 + 5) + t * 0.12; px += (s.id % 2 ? 1 : -1) * e * 0.95; rz += v.roll * Math.min(1, t / 4) * 0.55;
        if (R() < dt * 14 && t < 11) { fx.splash(x + (R() - 0.5) * L * 0.7, z + (R() - 0.5) * L * 0.7, 0.35); this.wake.stamp(x, z, h, 10, L, 0.9); }
      } else if (s.speed > 0.4 && dt > 0) {
        const p = clamp(s.speed / 11, 0, 1.35);
        this.wake.stamp(x - sx * L * 0.42, z - sz * L * 0.42, h, 3.4 + p * 1.6, 5.5, 0.25 + p * 0.75);
        for (const e of [-1, 1]) this.wake.stamp(x + sx * L * 0.2 + sz * e * (2 + p), z + sz * L * 0.2 - sx * e * (2 + p), h + e * -0.32, 1.7, L * 0.5, 0.18 + p * 0.5);
        if (R() < dt * p * p * 26 && at.d < 330) for (const e of [-1, 1]) fx.add(x + sx * L * 0.48, y + 0.4, z + sz * L * 0.48, { vx: sx * s.speed * 0.6 + sz * e * (2 + R() * 3), vy: 2 + R() * 3.5 * p, vz: sz * s.speed * 0.6 - sx * e * (2 + R() * 3), life: 0.7 + R() * 0.5, s0: 0.7, s1: 2.4, r: 1.5, g: 1.6, b: 1.65, a: 0.4, grav: 9 });
      }
      const distant = clamp((at.d - 165) / 350, 0, 1);
      v.body.scale.set(s.docked ? 1 : 1 + .34 * distant, 1 + .18 * distant, 1);
      if (v.plates) v.plates.visible = w.realms[s.faction].craft.armour > 0;
      if (v.flame) {
        v.flame.visible = s.alive;
        v.flame.scale.set(1, 1.15 + .28 * Math.sin(this.t * 11 + s.id) + .72 * distant, 1);
        v.flame.rotation.x = -.18 + .11 * Math.sin(this.t * 8 + s.id);
      }
      v.root.position.set(x, y, z); v.root.rotation.set(px, h, rz); v.root.updateMatrixWorld();
      v.damage.value = 1 - hp; v.char.value = clamp(v.char.value + (s.burning > 0 ? dt * 0.05 : -dt * 0.02), 0, 0.85) || 0;
      // Sails brace toward the wind; oars row harder when sprinting.
      const rel = wrap(w.wind.dir - h), brace = clamp(rel * 0.4, -0.7, 0.7), full = clamp(0.35 + Math.cos(rel) * 0.65, 0.1, 1) * (0.45 + w.wind.strength * 0.55) * (s.docked ? 0.2 : 1);
      v.fill.value += (full - v.fill.value) * Math.min(1, dt);
      for (const g of v.sails) {
        g.rotation.y += (brace - g.rotation.y) * Math.min(1, dt);
        g.rotation.x = -.32 * clamp((at.d - 120)/210, 0, 1);
        g.scale.z = 1 + distant * .65;
      }
      const pull = s.alive && !s.grapple && !s.docked && s.speed > 0.5 ? (s.sprinting ? 1.25 : 0.9) : 0; v.row += (pull - v.row) * Math.min(1, dt * 3); v.phase += dt * (s.sprinting ? 7.5 : 1.6 + s.speed * 0.22);
      v.recoil = Math.max(0, v.recoil - dt * 0.45); for (const g of v.arms) g.rotation.x = v.recoil > 0.93 ? ((1 - v.recoil) / 0.07) * 1.5 : 1.5 * v.recoil;
      let side = 0; const foe = s.grapple ? w.byId.get(s.grapple) : taken.get(s.id);
      if (foe?.alive && s.alive) {
        side = Math.sign((foe.x - x) * sz - (foe.z - z) * sx) || 1;
        const q = this.ships.get(foe.id); if (q && s.grapple) for (let i = -2; i <= 2 && rope < 256; i++) { const A = v.body.localToWorld(new THREE.Vector3(side * 1.5, 2.4, i * L * 0.13)), B = q.root.position.clone().add(new THREE.Vector3(sx * i * 2.3, 2.6, sz * i * 2.3)), M = A.clone().add(B).multiplyScalar(0.5); this.q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), B.clone().sub(A).normalize()); this.ropes.setMatrixAt(rope++, this.m.compose(M, this.q, this.s.set(1, 1, A.distanceTo(B)))); }
        this.s.set(1, 1, 1);
      }
      if (v.sink < 7 && at.d < (this.low ? 210 : 420)) this.crowd.add(v, this.t, side);
      if (s.alive && s.docked && s.berth && at.d < 420) this.work.moor(w, s, y, this.t, at.d < 260, tie);
      // Fire and smoke.
      const local = (u: number, up2: number, c = 0) => v!.body.localToWorld(this.p.set(c, up2, (u - 0.5) * L));
      if (s.burning > 0 && v.sink < 5) {
        const n = 2 + Math.ceil(s.burning * 0.45); fires.push({ x, y: y + 3.5, z, p: 0.6 + s.burning * 0.12 });
        for (let i = 0; i < n; i++) if (R() < dt * 24) { const q = local(0.2 + ((i * 0.37 + s.id * 0.13) % 0.65), 2 + R() * 1.2, (R() - 0.5) * 2); fx.flame(q.x, q.y, q.z, 0.9 + s.burning * 0.08); }
        if (R() < dt * 11) { const q = local(0.25 + R() * 0.5, 4.5); fx.smoke(q.x, q.y, q.z, 1.15, 0.05, 0.62); }
      } else if (hp < 0.5 && s.alive && R() < dt * (0.55 - hp) * 9) { const q = local(0.3 + R() * 0.4, 3); fx.smoke(q.x, q.y, q.z, 0.8, 0.16, 0.4); }
    }
    for (const [id, v] of this.ships) if (!seen.has(id)) { v.dispose(); this.ships.delete(id); }
    this.ropes.count = rope; this.ropes.instanceMatrix.needsUpdate = true; this.crowd.end(); this.work.end();
  }

  private stepProjectiles(a: number, dt: number, fires: { x: number; y: number; z: number; p: number }[]) {
    let ns = 0, na = 0; const R = Math.random, dir = new THREE.Vector3(), Zp = new THREE.Vector3(0, 0, 1);
    for (const p of this.w.projectiles) {
      const u = clamp((p.t + (a - 1) * 0.05) / p.dur, 0, 1), x = lerp(p.x0, p.x1, u), z = lerp(p.z0, p.z1, u), y = p.y0 * (1 - u) + 1.5 * u + p.apex * 4 * u * (1 - u);
      if (!this.w.visible(this.w.me, x, z)) continue;
      if (p.kind === 'stone' || p.kind === 'fire' || p.kind === 'lime') {
        if (ns < 256) this.stones.setMatrixAt(ns++, this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(new THREE.Euler(p.t * 6, p.t * 4, 0)), this.s.set(1.1, 1.1, 1.1)));
        if (p.kind === 'fire') { fires.push({ x, y, z, p: 0.8 }); if (dt > 0) for (let i = 0; i < 2; i++) fx1(this.fx, x, y, z, R); } else if (p.kind === 'lime') { if (dt > 0) this.fx.add(x, y, z, { life: 1.3, s0: 0.8, s1: 3, r: 1.5, g: 1.55, b: 1.35, a: 0.4 }); } else if (R() < dt * 16) this.fx.add(x, y, z, { life: 0.7, s0: 0.7, s1: 1.8, r: 0.7, g: 0.7, b: 0.7, a: 0.14 });
      } else {
        dir.set((p.x1 - p.x0), p.apex * 4 * (1 - 2 * u) - p.y0, (p.z1 - p.z0)).normalize(); this.q.setFromUnitVectors(Zp, dir); const n = p.kind === 'bolt' ? 1 : p.volley, big = p.kind === 'bolt' ? 1.8 : 1;
        for (let i = 0; i < n && na < 2000; i++) { const o = i * 2.4 + p.id, rr = n > 1 ? 0.7 + (i % 4) * 0.8 : 0; this.shafts.setMatrixAt(na++, this.m.compose(this.p.set(x + Math.sin(o) * rr, y + Math.cos(o * 1.7) * rr * 0.6, z + Math.cos(o) * rr), this.q, this.s.set(big, big, 1.5 * big))); }
      }
    }
    this.s.set(1, 1, 1); this.stones.count = ns; this.shafts.count = na; this.stones.instanceMatrix.needsUpdate = this.shafts.instanceMatrix.needsUpdate = true;
  }

  private stepTowns(dt: number, fires: { x: number; y: number; z: number; p: number }[]) {
    if (this.shape !== this.w.map.version) { this.shape = this.w.map.version; this.env.relief(this.w.map); this.scene.remove(this.isle); this.isle.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); this.scene.add((this.isle = makeLand(this.env, this.w.map))); }
    while (this.towns.length < this.w.harbours.length) this.towns.push({ key: '', g: new THREE.Group() });
    this.w.harbours.forEach((h, i) => {
      const ruined = h.hp <= h.maxHp * TOWER_DOWN, t = this.towns[i];
      const key = [h.faction, ...BUILDING_LIST.map(b => h[b]), h.works?.what,
        h.plots.map(q => `${q.id}:${q.fortHp === 0}:${q.battery?.size ?? 0}:${q.battery?.mounts.length === 0}`).join('.'),
        ruined, lowStock(h) || h.hp < h.maxHp*.5].join();
      if (t.key !== key) {
        t.g.removeFromParent();
        t.g.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
        t.g = makeHarbour(this.env, this.w.map, h, ruined); t.key = key; this.scene.add(t.g);
      }
      t.g.traverse((o) => { if (o.userData.flag) o.rotation.y = this.w.wind.dir - h.dir - Math.PI / 2; });
      const bc = t.g.userData.beacon as THREE.Vector3 | undefined; if (bc && this.w.visible(this.w.me, h.x, h.z)) { if (this.env.def.fire > 0.5) fires.push({ x: bc.x, y: bc.y, z: bc.z, p: 1 }); if (Math.random() < dt * 22) this.fx.flame(bc.x, bc.y, bc.z, 0.75); }
      if (!this.w.visible(this.w.me, h.x, h.z)) return;
      const hp = h.hp / h.maxHp;
      if (hp < 0.6) { const n = Math.ceil((0.65 - hp) * 6); for (let q = 0; q < n; q++) { const a = q * 2.1 + i, x = h.x + Math.sin(a) * 13 - Math.sin(h.dir) * 14, z = h.z + Math.cos(a) * 13 - Math.cos(h.dir) * 14, y = this.w.map.h(x, z) + 4; if (Math.random() < dt * 22) this.fx.flame(x + Math.random() * 2, y, z, 1.7); if (Math.random() < dt * 5) this.fx.smoke(x, y + 3, z, 1.9, 0.07, 0.6); if (q < 2) fires.push({ x, y: y + 3, z, p: 1.6 }); } }
      else if (Math.random() < dt * 1.4) this.fx.smoke(h.x - Math.sin(h.dir) * 24, this.w.map.h(h.x - Math.sin(h.dir) * 24, h.z - Math.cos(h.dir) * 24) + 6, h.z - Math.cos(h.dir) * 24, 0.35, 0.6, 0.25);
    });
  }
  private stepProps() {
    const { w, env, t } = this; let n = 0;
    for (const c of w.treasures) if (n < 128 && w.visible(w.me, c.x, c.z)) this.chests.setMatrixAt(n++, this.m.compose(this.p.set(c.x, env.wave(c.x, c.z) + 0.2, c.z), this.q.setFromEuler(new THREE.Euler(Math.sin(t + c.id) * 0.2, c.id + t * 0.2, Math.cos(t * 1.2) * 0.2)), this.s.set(1.5, 1.5, 1.5)));
    this.chests.count = n; this.chests.instanceMatrix.needsUpdate = true; n = 0;
    for (const s of w.shoals) {
      if (s.kind !== 'fish' || !s.fish || !w.visible(w.me, s.x, s.z)) continue;
      for (let i = 0; i < 4 && n < 60; i++) {
        const phase = s.id * 1.83 + i * 2.4, a = t * (.21 + i * .022) + phase;
        const r = 12 + i * 2 + Math.sin(a * .52) * 4, y = 7 + i * 1.6 + Math.sin(t * .54 + phase) * 1.7;
        this.q.setFromEuler(new THREE.Euler(-.08 * Math.cos(t * .54 + phase), a + Math.PI / 2, -.24 + .14 * Math.sin(a), 'YXZ'));
        this.gulls.setMatrixAt(n++, this.m.compose(this.p.set(s.x + Math.sin(a) * r, y, s.z + Math.cos(a) * r), this.q, this.s.setScalar(.88)));
      }
    }
    this.fish.update(w, t, (x, z) => env.wave(x, z), (x, z) => { this.fx.splash(x, z, 0.14); this.wake.stamp(x, z, 0, 2.6, 2.6, 0.45); });
    this.lumps.count = 0;
    for (const s of w.shoals) if (s.kind === 'amber' && s.fish > 0 && w.known(w.me,s)) {
      const count = Math.min(this.lumps.instanceMatrix.count - this.lumps.count, Math.ceil(256 * Math.min(1,s.fish / s.capacity)));
      for (let i = 0; i < count; i++) {
        const q = i * 2.4, r = Math.sqrt(i) * 0.53 * (0.82 + 0.17 * Math.sin(i * 4));
        const x = s.x + Math.sin(q) * r, z = s.z + Math.cos(q) * r, y = w.map.h(x,z);
        if (y < 0) continue;
        const glint = Math.max(0, Math.cos(t * 2.2 + i * 7)) ** 18;
        const size = 0.13 + (i % 4) * 0.038 + 0.11 * glint;
        this.lumps.setMatrixAt(this.lumps.count++, this.m.compose(this.p.set(x, y + 0.06, z), this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, q), this.s.set(size, 0.06 + glint * 0.06, size * 0.8)));
      }
    }
    this.lumps.instanceMatrix.needsUpdate = true; this.s.set(1, 1, 1);
    this.s.set(1, 1, 1); this.gulls.count = n; this.gulls.instanceMatrix.needsUpdate = true;
  }
  private stepRings() {
    const c = new THREE.Color(); let n = 0;
    for (const r of this.rings) { if (n >= 400) break; this.ringMesh.setMatrixAt(n, this.m.compose(this.p.set(r.x, this.env.wave(r.x, r.z) + 0.75, r.z), this.q.setFromAxisAngle(this.up, r.h), this.s.set(r.w, 1, r.l))); c.set(r.color); this.ringCol.setXYZW(n, c.r, c.g, c.b, r.a ?? 1); this.ringDim.setXYZW(n++, r.w, r.l, r.k === 'hull' ? 0 : r.k === 'ghost' ? 1 : 2, r.v ?? 1); }
    this.s.set(1, 1, 1); this.ringMesh.count = n; this.ringMesh.instanceMatrix.needsUpdate = this.ringCol.needsUpdate = this.ringDim.needsUpdate = true;
  }
}
const fx1 = (f: Particles, x: number, y: number, z: number, R: () => number) => { f.flame(x, y, z, 0.8); if (R() < 0.4) f.smoke(x, y, z, 0.35, 0.1, 0.35); };
