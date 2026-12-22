import * as THREE from 'three';
import { COMMON, type Env } from './env';

const MAX = 9000;
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; age: number; s0: number; s1: number; r: number; g: number; b: number; a: number; add: number; grav: number; drag: number; rot: number; spin: number; kind: number }

/** Smoke, flame, spray and sparks in one premultiplied-alpha draw call. */
export class Particles {
  mesh: THREE.InstancedMesh; private list: P[] = []; private pool: P[] = [];
  private A = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private B = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private D = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  constructor(env: Env) {
    const g = new THREE.PlaneGeometry(1, 1); g.setAttribute('pa', this.A); g.setAttribute('pb', this.B); g.setAttribute('pc', this.D);
    for (const a of [this.A, this.B, this.D]) a.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: env.u,
      vertexShader: `attribute vec4 pa, pb, pc; varying vec2 v; varying vec4 c; varying vec4 k; varying vec3 vP;
        void main(){ v = uv; c = pb; k = pc; vec4 w = viewMatrix * vec4(pa.xyz, 1.); float s = sin(pc.y), q = cos(pc.y); vec2 o = position.xy; w.xy += mat2(q, s, -s, q) * o * pa.w; w.z += pa.w * .25; vP = pa.xyz; gl_Position = projectionMatrix * w; }`,
      fragmentShader: `#include <common>
        ${COMMON} varying vec2 v; varying vec4 c; varying vec4 k; varying vec3 vP;
        void main(){ vec2 p = v * 2. - 1.; float r = length(p); if (r > 1.) discard; float a, n = texture2D(uNoise, v * .28 + k.z).g; vec3 col = c.rgb;
          if (k.w > 1.5) a = pow(1. - r, 2.5) * 2.;
          else if (k.w > .5) { float n2 = texture2D(uNoise, v * .4 + k.z * 3. - vec2(0., uTime * .22)).g; a = smoothstep(.5, .85, n2 + (1. - r) * .75 - .12); col *= mix(vec3(1., .28, .06), vec3(1.4, 1., .45), a * a); }
          else { a = smoothstep(.36, .8, n + (1. - r) * .75 - .15) * (1. - r * r); vec3 light = uAmb * .5 + uSunCol * max(uSun.y, .2) * .3; col *= light * (.7 + .5 * v.y + (n - .5)); }
          a *= c.a; if (a < .003) discard; col = k.x > .5 ? col : haze(shroud(col, vP.xz), vP, cameraPosition);
          gl_FragColor = vec4(col * a, a * (1. - k.x)); }`,
    });
    this.mesh = new THREE.InstancedMesh(g, m, MAX); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
  }
  add(x: number, y: number, z: number, o: Partial<P>) {
    if (this.list.length >= MAX) return;
    const p = this.pool.pop() ?? ({} as P);
    Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0, life: 1, age: 0, s0: 1, s1: 2, r: 1, g: 1, b: 1, a: 1, add: 0, grav: 0, drag: 0.5, rot: Math.random() * 6.3, spin: (Math.random() - 0.5) * 1.2, kind: 0 }, o);
    this.list.push(p);
  }
  update(dt: number, wx: number, wz: number) {
    let n = 0; const { A, B, D } = this;
    for (const p of this.list) {
      p.age += dt;
      if (p.age >= p.life || p.y < -1.5) { this.pool.push(p); continue; }
      const d = Math.exp(-p.drag * dt), w = p.grav > 2 ? 0 : (1 - d);
      p.vx = p.vx * d + wx * w; p.vz = p.vz * d + wz * w; p.vy = p.vy * d - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      const t = p.age / p.life, i = n * 4, fade = Math.min(1, t * 9) * (1 - t * t);
      A.array[i] = p.x; A.array[i + 1] = p.y; A.array[i + 2] = p.z; A.array[i + 3] = p.s0 + (p.s1 - p.s0) * Math.sqrt(t);
      B.array[i] = p.r; B.array[i + 1] = p.g; B.array[i + 2] = p.b; B.array[i + 3] = p.a * fade;
      D.array[i] = p.add; D.array[i + 1] = p.kind === 1 ? p.rot * 0.08 : p.rot; D.array[i + 2] = (p.life * 91.7) % 1; D.array[i + 3] = p.kind;
      this.list[n++] = p;
    }
    this.list.length = n; this.mesh.count = n;
    for (const a of [A, B, D]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }

  smoke(x: number, y: number, z: number, s = 1, dark = 0.12, a = 0.5) { const R = Math.random; this.add(x + R() - 0.5, y, z + R() - 0.5, { vx: R() - 0.5, vy: 2.2 + R() * 2, vz: R() - 0.5, life: 4 + R() * 4.5, s0: 1.6 * s, s1: (8 + R() * 6) * s, r: dark, g: dark * 0.97, b: dark * 0.95, a, drag: 0.35 }); }
  flame(x: number, y: number, z: number, s = 1) { const R = Math.random; this.add(x, y, z, { vx: (R() - 0.5) * 0.8, vy: 1.6 + R() * 2.4, vz: (R() - 0.5) * 0.8, life: 0.5 + R() * 0.6, s0: (2.4 + R() * 1.2) * s, s1: 0.9 * s, r: 1.15, g: 0.72, b: 0.4, a: 0.5, add: 0.7, kind: 1, drag: 0.4 }); if (R() < 0.12) this.ember(x, y, z); }
  ember(x: number, y: number, z: number, p = 3) { const R = Math.random; this.add(x, y, z, { vx: (R() - 0.5) * p, vy: 2 + R() * p * 1.3, vz: (R() - 0.5) * p, life: 1 + R() * 2, s0: 0.35, s1: 0.12, r: 9, g: 3.2, b: 0.6, add: 1, kind: 2, drag: 0.6, grav: 0.4 }); }
  splash(x: number, z: number, p = 1, y = 0) {
    const R = Math.random;
    for (let i = 0; i < 14 * p + 6; i++) { const a = R() * 6.3, q = R() * 3.4 * p; this.add(x + Math.sin(a) * q * 0.2, y, z + Math.cos(a) * q * 0.2, { vx: Math.sin(a) * q, vy: 5 + R() * 10 * Math.sqrt(p), vz: Math.cos(a) * q, life: 1 + R() * 1.1, s0: 0.8 + p * 0.6, s1: 2.2 + p * 1.8, r: 1.5, g: 1.6, b: 1.65, a: 0.55, grav: 11, drag: 0.3 }); }
    for (let i = 0; i < 6; i++) this.add(x, y + 0.6, z, { vx: (R() - 0.5) * 6, vy: 1, vz: (R() - 0.5) * 6, life: 1.5 + R(), s0: 2, s1: 7 * p, r: 1.3, g: 1.4, b: 1.45, a: 0.2, drag: 1 });
  }
  blast(x: number, y: number, z: number, p = 1) { const R = Math.random; for (let i = 0; i < 20 * p; i++) this.add(x, y, z, { vx: (R() - 0.5) * 12 * p, vy: R() * 9 * p, vz: (R() - 0.5) * 12 * p, life: 0.4 + R() * 0.5, s0: 2 * p, s1: 5 * p, r: 1.9, g: 1.3, b: 0.7, a: 0.55, add: 0.85, kind: 1, drag: 2.5 }); for (let i = 0; i < 16 * p; i++) this.ember(x, y, z, 9 * p); for (let i = 0; i < 5 * p; i++) this.smoke(x, y, z, 1.1 * p); }
}

/** Splintered timber that tumbles, falls, and floats for a while. */
export class Debris {
  mesh: THREE.InstancedMesh; private a: { p: THREE.Vector3; v: THREE.Vector3; e: THREE.Euler; w: THREE.Vector3; s: THREE.Vector3; t: number; c: number }[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion();
  constructor(m: THREE.Material) { this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m, 600); this.mesh.frustumCulled = false; this.mesh.castShadow = true; }
  burst(x: number, y: number, z: number, n: number, p = 1) { const R = () => Math.random() - 0.5; for (let i = 0; i < n && this.a.length < 600; i++) this.a.push({ p: new THREE.Vector3(x + R() * 3, y, z + R() * 3), v: new THREE.Vector3(R() * 12 * p, 4 + Math.random() * 8 * p, R() * 12 * p), e: new THREE.Euler(R() * 6, R() * 6, R() * 6), w: new THREE.Vector3(R() * 12, R() * 12, R() * 12), s: new THREE.Vector3(0.12 + Math.random() * 0.25, 0.12, 0.6 + Math.random() * 1.9), t: 9 + Math.random() * 9, c: 0 }); }
  update(dt: number, wave: (x: number, z: number) => number, wet: (x: number, z: number) => void) {
    let n = 0;
    for (const d of this.a) {
      d.t -= dt; if (d.t < 0) continue;
      const y = wave(d.p.x, d.p.z);
      if (d.p.y > y || d.v.y > 0) { d.v.y -= 14 * dt; d.p.addScaledVector(d.v, dt); d.e.x += d.w.x * dt; d.e.y += d.w.y * dt; } else { if (!d.c) { d.c = 1; wet(d.p.x, d.p.z); } d.v.set(0, 0, 0); d.e.x *= 1 - dt * 3; d.e.z *= 1 - dt * 3; d.p.y = y - Math.max(0, 2 - d.t); }
      this.mesh.setMatrixAt(n, this.m.compose(d.p, this.q.setFromEuler(d.e), d.s)); this.a[n++] = d;
    }
    this.a.length = n; this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
