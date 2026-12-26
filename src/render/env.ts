import * as THREE from 'three';
import { fbm, Rng } from '../sim/rng';
import { HCELL, HN, WORLD, type GameMap } from '../sim/map';
import { VIS, type World } from '../sim/world';
import type { Sky } from '../sim/missions';

interface SkyDef {
  sun: [elevation: number, azimuth: number]; sunCol: number; sunPow: number; zenith: number; horizon: number; ambient: number; ground: number; ambPow: number;
  deep: number; shallow: number; haze: number; sea: number; cloud: number; cloudShade: number; glow: number; exposure: number; overcast: number; fire: number;
}
export const SKIES: Record<Sky, SkyDef> = {
  morning: { sun: [30, 2.2], sunCol: 0xffe2b8, sunPow: 3.6, zenith: 0x2f74b8, horizon: 0xc9dde2, ambient: 0xa9cbe8, ground: 0x6a6a58, ambPow: 1.25, deep: 0x04304a, shallow: 0x23a79c, haze: 0.00062, sea: 0.8, cloud: 0xfff4e4, cloudShade: 0x7f9ab4, glow: 1, exposure: 0.95, overcast: 0.3, fire: 0.22 },
  noon: { sun: [55, 0.8], sunCol: 0xfff3dc, sunPow: 4, zenith: 0x1f66b4, horizon: 0xbcd9e6, ambient: 0xb4d4ee, ground: 0x77725c, ambPow: 1.2, deep: 0x03344f, shallow: 0x2cb8a8, haze: 0.0005, sea: 0.65, cloud: 0xffffff, cloudShade: 0x8aa6c0, glow: 0.7, exposure: 0.7, overcast: 0.25, fire: 0.14 },
  dusk: { sun: [9, 2.75], sunCol: 0xff9a4a, sunPow: 4.6, zenith: 0x2a3a70, horizon: 0xe8925c, ambient: 0x8a86c0, ground: 0x5a4048, ambPow: 1.7, deep: 0x0c2a50, shallow: 0x2a7c88, haze: 0.0008, sea: 0.9, cloud: 0xffb98a, cloudShade: 0x4c4a78, glow: 2.2, exposure: 1.15, overcast: 0.34, fire: 1 },
  storm: { sun: [34, -2.4], sunCol: 0xc8d8dc, sunPow: 1.5, zenith: 0x26343e, horizon: 0x7d9094, ambient: 0x8ea6b0, ground: 0x3c4444, ambPow: 1.15, deep: 0x06222b, shallow: 0x2c7470, haze: 0.0013, sea: 1.75, cloud: 0x9fb0b4, cloudShade: 0x36454e, glow: 0.4, exposure: 1.1, overcast: 0.85, fire: 0.75 },
};

const at = (base: Sky, o: Partial<SkyDef>): SkyDef => ({ ...SKIES[base], ...o });
const NIGHT = at('dusk', { sun: [42, 1.9], sunCol: 0xa9c0ff, sunPow: 2.3, zenith: 0x070d24, horizon: 0x22335a, ambient: 0x7c96d4, ground: 0x2b2e48, ambPow: 1.9, deep: 0x06183a, shallow: 0x135468, haze: 0.0007, sea: 0.7, cloud: 0x66749c, cloudShade: 0x1b2342, glow: 0.7, exposure: 1.25, overcast: 0.25, fire: 1 });
/** The day, hour by hour. The sun fades out before the moon takes its place, so shadows never swing. */
const DAY: [number, SkyDef][] = [
  [4.4, { ...NIGHT, sun: [48, 0.9], sunPow: 0 }], [4.5, at('dusk', { sun: [3, -0.3], sunPow: 0, zenith: 0x1c2c5c, horizon: 0x7a6d86 })], [6, at('dusk', { sun: [9, 0], sunCol: 0xffb27a, zenith: 0x35589a, horizon: 0xf0b48e, deep: 0x08304e, fire: 0.7 })],
  [8.5, at('morning', { sun: [30, 0.45] })], [12, at('noon', { sun: [55, 1.1] })], [15.5, at('noon', { sun: [42, 1.9] })], [18.2, at('dusk', {})], [19.4, at('dusk', { sun: [3, 2.9], sunPow: 0, zenith: 0x141d46, horizon: 0x6a4a66, exposure: 1.2 })],
  [19.5, { ...NIGHT, sun: [36, 2.6], sunPow: 0 }], [20.6, NIGHT], [27.4, { ...NIGHT, sun: [48, 0.9] }],
];
/** Seconds of play in a full day. */
export const DAY_LENGTH = 1080;
const FIRST: Record<Sky, number> = { morning: 7.5, noon: 10.5, dusk: 17.6, storm: 11 };
export const hourAt = (sky: Sky, t: number) => (FIRST[sky] + (t * 24) / DAY_LENGTH) % 24;
const COLOURS = new Set(['sunCol', 'zenith', 'horizon', 'ambient', 'ground', 'deep', 'shallow', 'cloud', 'cloudShade']);
const ca = new THREE.Color(), cb = new THREE.Color();
function blend(a: SkyDef, b: SkyDef, k: number): SkyDef {
  const o: Record<string, unknown> = {};
  for (const [n, v] of Object.entries(a)) {
    const w = (b as unknown as Record<string, unknown>)[n];
    o[n] = n === 'sun' ? [0, 1].map((i) => a.sun[i] + (b.sun[i] - a.sun[i]) * k) : COLOURS.has(n) ? ca.setHex(v as number).lerp(cb.setHex(w as number), k).getHex() : (v as number) + ((w as number) - (v as number)) * k;
  }
  return o as unknown as SkyDef;
}
export function skyAt(sky: Sky, hour: number): SkyDef {
  const h = hour < 4.4 ? hour + 24 : hour, next = DAY.findIndex(([q]) => q > h), i = next < 0 ? DAY.length - 1 : next - 1, a = DAY[i], b = DAY[i + 1] ?? [28.4, DAY[0][1]], d = blend(a[1], b[1], (h - a[0]) / (b[0] - a[0]));
  return sky === 'storm' ? { ...blend(SKIES.storm, d, 0.55 * nightAt(hour)), sun: SKIES.storm.sun } : d;
}
const ramp = (a: number, b: number, v: number) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
export const nightAt = (h: number) => (h > 12 ? ramp(18.6, 20.4, h) : 1 - ramp(4.2, 6, h));
export const duskAt = (h: number) => (h > 12 ? ramp(15.8, 18, h) * (1 - ramp(18.8, 20.4, h)) : ramp(4.2, 5.4, h) * (1 - ramp(6.4, 8.5, h)));

const WAVES = 6;
export const FIRES = 8;
const LEN = [118, 71, 43, 27, 17, 11];
const AMP = [0.55, 0.42, 0.3, 0.2, 0.12, 0.07];

const col = (h: number) => new THREE.Color(h);
const tex = (data: BufferSource, n: number, f: THREE.PixelFormat, t: THREE.TextureDataType, repeat = false) => {
  const q = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, n, n, f, t);
  q.minFilter = repeat ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; q.magFilter = THREE.LinearFilter; q.generateMipmaps = repeat;
  q.wrapS = q.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; q.anisotropy = repeat ? 8 : 1; q.needsUpdate = true;
  return q;
};

let shared: { noise: THREE.DataTexture; ripple: THREE.DataTexture } | null = null;
function textures() {
  if (shared) return shared;
  const n = 256, noise = new Uint8Array(n * n * 4);
  const tiled = (x: number, y: number, s: number, f: number, o: number) => {
    const u = x / n, v = y / n, at = (a: number, b: number) => fbm((u + a) * f + s, (v + b) * f + s, o);
    const wu = Math.max(0, (u - 0.75) * 4), wv = Math.max(0, (v - 0.75) * 4);
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    return mix(mix(at(0, 0), at(-1, 0), wu), mix(at(0, -1), at(-1, -1), wu), wv);
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (y * n + x) * 4;
    noise[k] = tiled(x, y, 11, 6, 6) * 255; noise[k + 1] = tiled(x, y, 71, 14, 4) * 255; noise[k + 2] = tiled(x, y, 131, 30, 3) * 255; noise[k + 3] = tiled(x, y, 191, 3, 3) * 255;
  }
  const m = 512, rng = new Rng(9), dx = new Float32Array(m * m), dy = new Float32Array(m * m), h = new Float32Array(m * m);
  for (let w = 0; w < 44; w++) {
    const k = 3 + Math.pow(rng.next(), 1.5) * 42, a = rng.range(-1.25, 1.25), kx = Math.round(Math.sin(a) * k), ky = Math.round(Math.cos(a) * k), p = rng.range(0, 6.28), amp = 1 / Math.pow(Math.hypot(kx, ky) || 1, 1.15);
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
      const q = ((kx * x + ky * y) / m) * 6.28318 + p, i = y * m + x, c = Math.cos(q) * amp;
      h[i] += Math.sin(q) * amp; dx[i] += c * kx; dy[i] += c * ky;
    }
  }
  const ripple = new Uint8Array(m * m * 4);
  for (let i = 0; i < m * m; i++) { ripple[i * 4] = 128 + Math.max(-127, Math.min(127, dx[i] * 22)); ripple[i * 4 + 1] = 128 + Math.max(-127, Math.min(127, dy[i] * 22)); ripple[i * 4 + 2] = 128 + Math.max(-127, Math.min(127, h[i] * 90)); ripple[i * 4 + 3] = 255; }
  return (shared = { noise: tex(noise, n, THREE.RGBAFormat, THREE.UnsignedByteType, true), ripple: tex(ripple, m, THREE.RGBAFormat, THREE.UnsignedByteType, true) });
}

/** Everything the shaders share: light, sea state, terrain depth, fog of war. */
export class Env {
  def: SkyDef;
  u: Record<string, THREE.IUniform>;
  waves: THREE.Vector4[] = [];
  private fog = new Uint8Array(VIS * VIS * 4);
  private fogF = new Float32Array(VIS * VIS * 2);
  flash = 0;
  hour = 12; night = 0;

  constructor(public sky: Sky, map: GameMap, wind: number, /** Plain shading for machines without a graphics card. */ public low = false) {
    const d = (this.def = skyAt(sky, (this.hour = hourAt(sky, 0)))); this.night = nightAt(this.hour);
    const e = (d.sun[0] * Math.PI) / 180;
    const sun = new THREE.Vector3(Math.cos(e) * Math.sin(d.sun[1]), Math.sin(e), Math.cos(e) * Math.cos(d.sun[1]));
    const rng = new Rng(4);
    for (let i = 0; i < WAVES; i++) {
      const a = wind + rng.range(-0.75, 0.75), k = 6.28318 / LEN[i];
      this.waves.push(new THREE.Vector4(Math.sin(a) * k, Math.cos(a) * k, Math.sqrt(9.8 * k) * 0.8, AMP[i] * d.sea));
    }
    const height = new Float32Array(map.height);
    const t = textures();
    this.u = {
      uTime: { value: 0 }, uSun: { value: sun }, uSunCol: { value: col(d.sunCol).multiplyScalar(d.sunPow) }, uZenith: { value: col(d.zenith) }, uHorizon: { value: col(d.horizon) },
      uAmb: { value: col(d.ambient).multiplyScalar(d.ambPow) }, uDeep: { value: col(d.deep) }, uShallow: { value: col(d.shallow) }, uCloud: { value: col(d.cloud) }, uCloudShade: { value: col(d.cloudShade) },
      uHaze: { value: d.haze }, uGlow: { value: d.glow }, uSea: { value: d.sea }, uOvercast: { value: d.overcast }, uFlash: { value: 0 }, uWind: { value: new THREE.Vector2(Math.sin(wind), Math.cos(wind)) },
      uWaves: { value: this.waves }, uNoise: { value: t.noise }, uRipple: { value: t.ripple },
      uHeight: { value: tex(height, HN, THREE.RedFormat, THREE.FloatType) }, uFog: { value: tex(this.fog, VIS, THREE.RGBAFormat, THREE.UnsignedByteType) }, uFogOn: { value: 1 }, uNight: { value: this.night },
      uFires: { value: Array.from({ length: FIRES }, () => new THREE.Vector4(0, 0, 0, 0)) },
    };
  }

  update(t: number, dt: number, w: World, instant = false) {
    this.u.uTime.value = t; this.hour = hourAt(this.sky, w.time); this.u.uNight.value = this.night = nightAt(this.hour);
    const d = (this.def = skyAt(this.sky, this.hour)), u = this.u, e = (d.sun[0] * Math.PI) / 180;
    u.uSun.value.set(Math.cos(e) * Math.sin(d.sun[1]), Math.sin(e), Math.cos(e) * Math.cos(d.sun[1]));
    u.uSunCol.value.setHex(d.sunCol).multiplyScalar(d.sunPow); u.uAmb.value.setHex(d.ambient).multiplyScalar(d.ambPow);
    u.uZenith.value.setHex(d.zenith); u.uHorizon.value.setHex(d.horizon); u.uDeep.value.setHex(d.deep); u.uShallow.value.setHex(d.shallow); u.uCloud.value.setHex(d.cloud); u.uCloudShade.value.setHex(d.cloudShade);
    u.uHaze.value = d.haze; u.uGlow.value = d.glow; u.uOvercast.value = d.overcast;
    this.flash *= Math.exp(-dt * 7);
    this.u.uFlash.value = this.flash;
    const r = w.realms[w.me], k = instant ? 1 : 1 - Math.exp(-dt * 2.2), F = this.fogF, B = this.fog;
    for (let i = 0; i < VIS * VIS; i++) {
      F[i * 2] += (r.visible[i] - F[i * 2]) * k; F[i * 2 + 1] += (w.clearAt(i) - F[i * 2 + 1]) * k * (instant ? 1 : 0.6);
      B[i * 4] = F[i * 2] * 255; B[i * 4 + 1] = F[i * 2 + 1] * 255;
    }
    (this.u.uFog.value as THREE.DataTexture).needsUpdate = true;
  }

  /** Same wave field as the vertex shader, so ships ride what you see. */
  wave(x: number, z: number) {
    const t = this.u.uTime.value as number;
    let h = 0;
    for (const w of this.waves) { const s = 0.5 + 0.5 * Math.sin(w.x * x + w.y * z - w.z * t); h += w.w * (2 * s * s - 0.75); }
    return h;
  }
  /** Takes up a change in the land. */
  relief(map: GameMap) { const t = this.u.uHeight.value as THREE.DataTexture; (t.image.data as unknown as Float32Array).set(map.height); t.needsUpdate = true; }
  dispose() { this.u.uHeight.value.dispose(); this.u.uFog.value.dispose(); }
}

export const COMMON = /* glsl */ `
uniform float uTime, uHaze, uGlow, uSea, uOvercast, uFlash, uFogOn, uNight;
uniform vec3 uSun, uSunCol, uZenith, uHorizon, uAmb, uDeep, uShallow, uCloud, uCloudShade;
uniform vec2 uWind;
uniform sampler2D uNoise, uRipple, uHeight, uFog;
uniform vec4 uFires[${FIRES}];
float ground(vec2 p){ return texture2D(uHeight, (clamp(p, vec2(-500.), vec2(500.)) + ${WORLD / 2}.) / ${HCELL.toFixed(1)} / ${HN}. + .5 / ${HN}.).r; }
vec2 fow(vec2 p){
  vec2 q = p + (texture2D(uNoise, p * .011).rg - .5) * 26.;
  vec2 uv = (q + ${WORLD / 2}.) / ${WORLD}.;
  vec2 o = vec2(1.1 / ${VIS}., 0.);
  vec2 f = (texture2D(uFog, uv).rg * 2. + texture2D(uFog, uv + o.xy).rg + texture2D(uFog, uv - o.xy).rg + texture2D(uFog, uv + o.yx).rg + texture2D(uFog, uv - o.yx).rg) / 6.;
  vec2 e = abs(uv - .5);
  return mix(vec2(1.), f * (1. - smoothstep(.478, .5, max(e.x, e.y))), uFogOn);
}
float cloudShadow(vec2 p){ return 1. - smoothstep(.62 - uOvercast * .3, .85, texture2D(uNoise, p * .00125 + uWind * uTime * .0022).r + .12) * .5; }
vec3 skyColor(vec3 d){
  float h = max(d.y, 0.);
  vec3 c = mix(uHorizon, uZenith, 1. - exp(-h * 3.4));
  float s = max(dot(normalize(vec3(d.x, h, d.z)), uSun), 0.);
  c += uSunCol * uGlow * (pow(s, 6.) * .05 + pow(s, 40.) * .12);
  return c + uFlash * vec3(.5, .6, .8);
}
vec3 haze(vec3 c, vec3 world, vec3 eye){
  vec3 v = world - eye; float d = length(v); v /= d;
  float f = 1. - exp(-pow(max(0., d - eye.y) * uHaze * 90. / (90. + max(0., eye.y - 60.)), 1.35));
  return mix(c, skyColor(normalize(vec3(v.x, .03, v.z))), clamp(f, 0., 1.));
}
vec3 shroud(vec3 c, vec2 p){
  vec2 f = fow(p);
  float g = dot(c, vec3(.3, .59, .11));
  return mix(mix(c, vec3(g) * vec3(.9, .98, 1.06), .22) * .84, c, smoothstep(.15, .85, f.x));
}
`;

/** The same helpers for low detail: fewer lookups, no cloud shadows, and flat cloud instead of the ray-marched bank. */
export const LEAN = COMMON.slice(0, COMMON.indexOf('vec2 fow(')) + /* glsl */ `
float cloudShadow(vec2 p){ return 1.; }
vec3 skyColor(vec3 d){ return mix(uHorizon, uZenith, clamp(d.y * 2.2, 0., 1.)) + uFlash * vec3(.5, .6, .8); }
vec3 haze(vec3 c, vec3 world, vec3 eye){ float d = length(world - eye), f = clamp((d - eye.y) * uHaze * 90. / (90. + max(0., eye.y - 60.)), 0., 1.); return mix(c, uHorizon, f * f * .8); }
vec3 shroud(vec3 c, vec2 p){
  vec2 n = texture2D(uNoise, p * .0055 + uWind * uTime * .0006).rg, uv = (p + (n - .5) * 26. + ${WORLD / 2}.) / ${WORLD}., e = abs(uv - .5), f = mix(vec2(1.), texture2D(uFog, uv).rg * (1. - smoothstep(.478, .5, max(e.x, e.y))), uFogOn);
  c = mix(c * .8, c, smoothstep(.15, .85, f.x));
  return mix(mix(uCloudShade, uCloud, clamp(n.r * 1.5 - .2, 0., 1.)) * .85, c, smoothstep(.12, .7, f.y));
}
`;
const PLAIN = ['color', 'map', 'emissive', 'emissiveMap', 'emissiveIntensity', 'vertexColors', 'side', 'flatShading', 'transparent', 'depthWrite'] as const;
const plain = (m: THREE.MeshStandardMaterial) => { const q = new THREE.MeshLambertMaterial(); for (const k of PLAIN) (q as unknown as Record<string, unknown>)[k] = m[k]; m.dispose(); return q; };

/** Patches a built-in material with atmospheric haze, drifting cloud shadow and fog of war. */
export function tint<T extends THREE.Material>(env: Env, m: T, o: { vertex?: string; vertexHead?: string; color?: string; head?: string; uniforms?: Record<string, THREE.IUniform>; key?: string; shroud?: boolean; bump?: string; glow?: string } = {}): T {
  if (env.low && m instanceof THREE.MeshStandardMaterial) m = plain(m) as unknown as T;
  const common = env.low ? LEAN : COMMON, bump = env.low ? undefined : o.bump;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, env.u, o.uniforms ?? {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform float uTime;\n${o.vertexHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertex ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wpq = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wpq = instanceMatrix * wpq;
        #endif
        vWp = (modelMatrix * wpq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp;\n${common}\n${o.head ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.color ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${bump ? `{ float bh = ${bump}; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(bh) * r1 + dFdy(bh) * r2)); }` : ''}`)
      .replace('#include <opaque_fragment>', `
        outgoingLight *= mix(1., cloudShadow(vWp.xz), .7);
        ${o.glow ? `outgoingLight += ${o.glow};` : ''}
        ${o.shroud === false ? '' : 'outgoingLight = shroud(outgoingLight, vWp.xz);'}
        outgoingLight = haze(outgoingLight, vWp, cameraPosition);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (env.low ? 'low-' : '') + (o.key ?? 'tint');
  return m;
}
