import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { WORLD } from '../sim/map';
import { COMMON, FIRES, LEAN, type Env } from './env';


/** World-space foam map. Ships stamp into it; it spreads and fades like a real wake. */
export class Wake {
  private a: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-WORLD / 2, WORLD / 2, WORLD / 2, -WORLD / 2, -10, 10);
  private fade: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private fadeScene = new THREE.Scene(); private stampScene = new THREE.Scene();
  private stamps: THREE.InstancedMesh; private power: THREE.InstancedBufferAttribute; private n = 0; private acc = 0;
  private m = new THREE.Matrix4(); private e = new THREE.Euler(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  uniform = { value: null as THREE.Texture | null };

  constructor(N = 2048) {
    const o = { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false } as const;
    this.a = new THREE.WebGLRenderTarget(N, N, o); this.b = new THREE.WebGLRenderTarget(N, N, o);
    this.fade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, uniforms: { t: { value: null }, k: { value: 0.98 } },
      vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 v; uniform sampler2D t; uniform float k; void main(){ vec2 o = vec2(1.15 / ${N}., 0.);
        float c = texture2D(t, v).r, b = (texture2D(t, v + o.xy).r + texture2D(t, v - o.xy).r + texture2D(t, v + o.yx).r + texture2D(t, v - o.yx).r) * .25;
        gl_FragColor = vec4(max(0., mix(c, b, .2) * k - .0006)); }`,
    }));
    this.fade.frustumCulled = false; this.fadeScene.add(this.fade);
    const g = new THREE.PlaneGeometry(1, 1);
    this.power = new THREE.InstancedBufferAttribute(new Float32Array(1200), 1); g.setAttribute('pw', this.power);
    this.stamps = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'attribute float pw; varying vec2 v; varying float p; void main(){ v = uv * 2. - 1.; p = pw; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 v; varying float p; void main(){ float d = 1. - smoothstep(.2, 1., length(v)); gl_FragColor = vec4(d * p); }',
    }), 1200);
    this.stamps.frustumCulled = false; this.stampScene.add(this.stamps);
  }
  stamp(x: number, z: number, h: number, w: number, l: number, power: number) {
    if (this.n >= 1200) return;
    this.e.set(0, 0, -h); this.m.compose(this.p.set(x, z, 0), this.q.setFromEuler(this.e), this.s.set(w, l, 1));
    this.stamps.setMatrixAt(this.n, this.m); this.power.setX(this.n++, power);
  }
  render(r: THREE.WebGLRenderer, dt: number) {
    this.acc += dt;
    if (this.acc < 1 / 45) return;
    const auto = r.autoClear; r.autoClear = false;
    this.fade.material.uniforms.t.value = this.a.texture; this.fade.material.uniforms.k.value = Math.exp(-this.acc * 0.22); this.acc = 0;
    r.setRenderTarget(this.b); r.render(this.fadeScene, this.cam);
    this.stamps.count = this.n; this.stamps.instanceMatrix.needsUpdate = true; this.power.needsUpdate = true; this.n = 0;
    r.render(this.stampScene, this.cam);
    r.setRenderTarget(null); r.autoClear = auto;
    [this.a, this.b] = [this.b, this.a]; this.uniform.value = this.a.texture;
  }
  dispose() { this.a.dispose(); this.b.dispose(); }
}

export function makeOcean(env: Env, wake: Wake) {
  // Rings around the camera: dense near the viewer, stretching to the horizon.
  const A = env.low ? 90 : 300, R = env.low ? 70 : 260, pos: number[] = [0, 0, 0], idx: number[] = [];
  for (let r = 1; r <= R; r++) { const d = (416 / R) * r + Math.pow(r / R, 5.5) * 4200; for (let a = 0; a < A; a++) pos.push(Math.sin((a / A) * 6.28318) * d, 0, Math.cos((a / A) * 6.28318) * d); }
  for (let a = 0; a < A; a++) idx.push(0, 1 + a, 1 + ((a + 1) % A));
  for (let r = 0; r < R - 1; r++) for (let a = 0; a < A; a++) { const p = 1 + r * A + a, q = 1 + r * A + ((a + 1) % A); idx.push(p, p + A, q, q, p + A, q + A); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));

  const m = env.low ? new THREE.ShaderMaterial({
    uniforms: { ...env.u, uWake: wake.uniform },
    vertexShader: /* glsl */ `
      uniform vec4 uWaves[6]; uniform float uTime; uniform sampler2D uHeight; varying vec3 vP; varying float vH;
      void main(){ vec4 q = modelMatrix * vec4(position, 1.); float h = 0.; for (int i = 0; i < 6; i++) { vec4 w = uWaves[i]; float s = .5 + .5 * sin(dot(w.xy, q.xz) - w.z * uTime); h += w.w * (2. * s * s - .75); }
        h *= 1. - smoothstep(500., 1400., length(position.xz)); q.y += h * mix(1., .3, smoothstep(-7., 0., texture2D(uHeight, (q.xz + 500.) / 1002.).r)); vP = q.xyz; vH = h; gl_Position = projectionMatrix * viewMatrix * q; }`,
    fragmentShader: /* glsl */ `
      ${LEAN}
      uniform sampler2D uWake; varying vec3 vP; varying float vH;
      void main(){ vec2 p = vP.xz; vec3 V = normalize(cameraPosition - vP); float depth = max(0., vP.y - ground(p)), wk = clamp(texture2D(uWake, p / 1000. + .5).r, 0., 1.4) * (1. - smoothstep(480., 499., max(abs(p.x), abs(p.y))));
        float detail = 1. - smoothstep(100., 335., length(cameraPosition - vP));
        vec3 r = mix(vec3(.5), texture2D(uRipple, p * .024 - uWind * uTime * .03).rgb, mix(.28, 1., detail));
        float lace = texture2D(uNoise, p * .07 + uWind * uTime * .012).g; vec3 N = normalize(vec3((r.x - .5) * .5, 1., (r.y - .5) * .5));
        vec3 light = uSunCol * max(uSun.y, .12) * .3 + uAmb * .55, c = mix(mix(uDeep, uShallow, exp(-depth * .16)), vec3(.62, .53, .36), exp(-depth * .7) * .6) * light * .8;
        c += uShallow * light * (max(0., vH) * mix(.06, .14, detail) + (r.b - .5) * .16);
        float F = pow(1. - max(dot(N, V), 0.), 4.); c = mix(c, min(mix(uHorizon, uZenith, .45), vec3(1.)), .03 + F * .7); c += uSunCol * pow(max(dot(N, normalize(V + uSun)), 0.), 90.) * mix(.008, .12, detail);
        float surf = smoothstep(.45, .7, lace + (1. - smoothstep(0., 3.2, depth)) * (.42 + .14 * sin(depth * 2.1 + uTime * 1.15)) - .12) * step(depth, 4.);
        float foam = mix(.16 * (1. - smoothstep(0., 2., depth)), surf, detail);
        foam = max(foam, smoothstep(.95 - wk * .85, 1.12 - wk * .55, lace + .25) * min(1., wk * 1.6));
        c = mix(c, uShallow * light * 1.3, min(wk, 1.) * .28); c = mix(c, light * .95, clamp(foam, 0., 1.) * .8);
        gl_FragColor = vec4(haze(shroud(c, p), vP, cameraPosition), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }) : new THREE.ShaderMaterial({
    lights: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...env.u, uWake: wake.uniform },
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
      uniform vec4 uWaves[6]; uniform float uTime; uniform sampler2D uHeight; varying vec3 vP; varying float vH;
      void main(){
        vec3 objectNormal = vec3(0., 1., 0.); vec3 transformedNormal = normalMatrix * objectNormal;
        vec4 worldPosition = modelMatrix * vec4(position, 1.);
        float d = length(position.xz), h = 0.;
        for (int i = 0; i < 6; i++) { vec4 w = uWaves[i]; float s = .5 + .5 * sin(dot(w.xy, worldPosition.xz) - w.z * uTime); h += w.w * (2. * s * s - .75); }
        float g = texture2D(uHeight, (worldPosition.xz + 500.) / 1002.).r;
        h *= mix(1., .3, smoothstep(-7., 0., g)) * (1. - smoothstep(500., 1400., d));
        worldPosition.y += h; vP = worldPosition.xyz; vH = h;
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${COMMON}
      uniform vec4 uWaves[6]; uniform sampler2D uWake; varying vec3 vP; varying float vH;
      void main(){
        vec2 p = vP.xz; vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
        vec2 slope = vec2(0.);
        for (int i = 0; i < 6; i++) { vec4 w = uWaves[i]; float a = dot(w.xy, p) - w.z * uTime; slope += w.w * 2. * (.5 + .5 * sin(a)) * cos(a) * w.xy; }
        float gust = texture2D(uNoise, p * .0021 - uWind * uTime * .006).r;
        float lod = exp(-dist * .0021);
        float detail = 1. - smoothstep(100., 335., dist);
        mat2 rot = mat2(uWind.y, uWind.x, -uWind.x, uWind.y);
        vec2 q = p * rot;
        vec3 r1 = texture2D(uRipple, q * .021 - vec2(0., uTime * .035)).rgb, r2 = texture2D(uRipple, q.yx * .009 + vec2(uTime * .012, -uTime * .017)).rgb, r3 = texture2D(uRipple, q * .063 - vec2(uTime * .02, uTime * .07)).rgb;
        vec2 rip = (r1.xy - .502) * .55 + (r2.xy - .502) * .4 + (r3.xy - .502) * .32;
        slope += rip * rot * (.24 + gust * .5) * (.35 + .65 * lod) * (.55 + uSea * .4) * mix(.28, 1., detail);
        float wk = texture2D(uWake, vec2(p.x + 500., p.y + 500.) / 1000.).r;
        wk *= 1. - smoothstep(480., 499., max(abs(p.x), abs(p.y)));
        slope *= 1. - .5 * clamp(wk, 0., 1.);
        vec3 N = normalize(vec3(-slope.x, 1., -slope.y));

        float bed = ground(p);
        float depth = max(0., vP.y - bed);
        // Water scatters light into its own shade, so shadows on it stay faint.
        float sh = mix(.5, 1., getShadowMask()) * cloudShadow(p);
        float sunUp = max(uSun.y, .12);
        vec3 light = uSunCol * sunUp * mix(.35, 1., sh) * .3 + uAmb * .55;
        // Light falls through the water, picks up the sand, and is absorbed on the way back.
        float caust = pow(1. - abs(texture2D(uRipple, p * .035 + uTime * .02).b - texture2D(uRipple, p.yx * .041 - uTime * .017).b), 9.);
        // Keep the shallow channel readable without the moving lattice and dark seabed flecks.
        float patches = smoothstep(.5, .66, texture2D(uNoise, p * .02).g);
        vec3 sand = mix(vec3(.62, .53, .36), vec3(.16, .2, .13), mix(.3, patches, mix(.2, 1., detail)))
                    * (.75 + mix(.24, caust, mix(.12, 1., detail)) * .7);
        vec3 absorb = exp(-depth * vec3(.62, .17, .13));
        vec3 body = mix(uDeep, uShallow, exp(-depth * .16)) * .75;
        vec3 water = (sand * absorb * .8 + body * (1. - absorb.g * .7)) * light;
        // Sun shining through thin crests.
        float thin = clamp(vH / (uSea * 1.4) * .6 + .3, 0., 1.) * pow(max(0., dot(V, -normalize(vec3(uSun.x, -.15, uSun.z)))), 2.);
        water += uShallow * uSunCol * thin * .16 * sh * mix(.9, .4 + r1.b, detail);
        water += uShallow * light * max(0., vH) * mix(.05, .12, detail);

        float F = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        F *= mix(.62, 1., lod);
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 refl = skyColor(R); refl = min(refl, vec3(1.15)); float cl = texture2D(uNoise, R.xz / (R.y + .35) * .16 + uTime * .0007).r; refl = mix(refl, uCloud * .75, smoothstep(.55 - uOvercast * .3, .85, cl) * .45);
        vec3 c = mix(water, refl, F);
        vec3 H = normalize(V + uSun); float nh = max(dot(N, H), 0.);
        float high = smoothstep(.2, .5, uSun.y);
        vec3 glint = uSunCol * (pow(nh, 340.) * mix(7., 1.6, high) + pow(nh, 60.) * mix(.22, .012, high)) * sh * (.25 + F * 3.);
        c += glint * mix(.22, 1., detail) / (1. + dot(glint, vec3(.33)) * mix(.1, 1.3, high));

        // Burning ships light the water around them.
        for (int i = 0; i < ${FIRES}; i++) { vec4 f = uFires[i]; if (f.w <= 0.) continue; vec3 L = f.xyz - vP; float d2 = dot(L, L); L /= sqrt(d2);
          float s = pow(max(dot(N, normalize(L + V)), 0.), 50.); c += vec3(1., .36, .08) * f.w * (s * 16. + .3 * max(dot(N, L), 0.)) / (d2 * .09 + 9.); }

        // Foam: surf at the shore, whitecaps, wakes.
        float n1 = texture2D(uNoise, p * .06 + uWind * uTime * .012).g, n2 = texture2D(uNoise, p * .21 - uTime * .01).b, n3 = texture2D(uNoise, p * .013).r;
        float lace = n1 * .55 + n2 * .45;
        float surf = sin(depth * 2.1 + uTime * 1.15 + n3 * 9.) * .5 + .5;
        float shore = (1. - smoothstep(.1, 3.2 + n3 * 2.5, depth)) * (.35 + .65 * surf) + (1. - smoothstep(0., .8, depth)) * .8;
        float cap = smoothstep(.95, 2.1, vH / uSea + gust * .95 + (n3 - .5) * .6) * smoothstep(.45, 1.7, uSea);
        float foam = smoothstep(1. - clamp(shore, 0., 1.) * .75, 1.08 - clamp(shore, 0., 1.) * .5, lace + .22) * smoothstep(0.02, .3, shore);
        foam = max(foam, smoothstep(.62, .8, lace + cap * .3) * cap * mix(.23, .9, detail));
        float w = clamp(wk, 0., 1.4);
        foam = max(foam, smoothstep(.95 - w * .85, 1.12 - w * .55, lace + .25) * min(1., w * 1.6));
        vec3 foamCol = (uSunCol * sunUp * mix(.3, 1., sh) * .32 + uAmb * .62) * .95;
        c = mix(c, uShallow * light * 1.3, clamp(w, 0., 1.) * .28);
        c = mix(c, foamCol, clamp(foam, 0., 1.) * .88);

        c = shroud(c, p); c = haze(c, vP, cameraPosition);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  return mesh;
}

export function makeSky(env: Env) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: env.u,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `#include <common>
      ${COMMON} varying vec3 d;
      void main(){ vec3 v = normalize(d); vec3 c = skyColor(v); float s = max(dot(v, uSun), 0.);
        c += uSunCol * smoothstep(.99965, .9999, s) * 14.;
        vec2 p = v.xz / (max(v.y, 0.) + .12) * .09 + uWind * uTime * .0009;
        float n = texture2D(uNoise, p).r * .65 + texture2D(uNoise, p * 3.1 + .3).g * .35, l = texture2D(uNoise, p + uSun.xz * .012).r * .65 + texture2D(uNoise, p * 3.1 + .3 + uSun.xz * .03).g * .35;
        float k = smoothstep(.56 - uOvercast * .3, .8 - uOvercast * .15, n) * smoothstep(.0, .16, v.y);
        vec3 cc = mix(uCloudShade, uCloud, clamp(.55 + (n - l) * 5., 0., 1.)) + uSunCol * pow(s, 8.) * .16 * uGlow + uFlash;
        c = mix(c, cc, k * .85);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), m); mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}

/** Unexplored water lies under a bank of cloud, ray-marched against the scene depth. */
export function makeShroud(env: Env, cam: THREE.PerspectiveCamera) {
  const pass = new ShaderPass(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
    uniforms: { ...env.u, tDiffuse: { value: null }, tDepth: { value: null }, uInvP: { value: cam.projectionMatrixInverse }, uCamW: { value: cam.matrixWorld }, uFrame: { value: 0 }, uEye: { value: cam.position } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `#include <common>
      ${COMMON} varying vec2 vUv; uniform sampler2D tDiffuse, tDepth; uniform mat4 uInvP, uCamW; uniform float uFrame; uniform vec3 uEye;
      const float LO = 1.5, HI = 34.;
      float hidden(vec2 p){ vec2 q = p + (texture2D(uNoise, p * .0055).rg - .5) * 26.; vec2 uv = q / 1000. + .5, e = abs(uv - .5); return max(1. - texture2D(uFog, uv).g, smoothstep(.478, .5, max(e.x, e.y))); }
      // Banks lie flatter from high up, so they never lean over water you can see.
      float squat(){ return mix(1., .35, smoothstep(90., 320., uEye.y)); }
      float crest(vec2 p, float e){ vec2 w = uWind * uTime * .0007; float n = texture2D(uNoise, p * .0016 + w).r * .7 + texture2D(uNoise, p * .0044 - w * 1.7).g * .24 + texture2D(uNoise, p * .015 + w * 3.).g * .06;
        return -6. + smoothstep(.3, .68, n) * 38. * squat() * smoothstep(.1, .75, e) + e * 7.; }
      void main(){
        vec4 base = texture2D(tDiffuse, vUv); gl_FragColor = base; if (uFogOn < .5) return;
        float z = texture2D(tDepth, vUv).r; vec4 v = uInvP * vec4(vUv * 2. - 1., z * 2. - 1., 1.); v.xyz /= v.w; vec3 far = (uCamW * vec4(v.xyz, 1.)).xyz, d = far - uEye; float L = length(d); d /= L;
        float t0 = uEye.y > HI ? (HI - uEye.y) / d.y : 0., t1 = d.y < 0. ? (LO - uEye.y) / d.y : uEye.y < HI ? (HI - uEye.y) / max(d.y, .001) : 0.;
        if (d.y >= 0. && uEye.y > HI) return; t1 = min(min(t1, L), t0 + 520.); if (t1 <= t0) return;
        float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + uFrame * .618); const int N = 48; float dt = (t1 - t0) / float(N), T = 1.; vec3 C = vec3(0.);
        for (int i = 0; i < N; i++) { vec3 p = uEye + d * (t0 + (float(i) + jit) * dt); float e = hidden(p.xz); if (e < .14) continue; float top = crest(p.xz, e) - texture2D(uNoise, p.xz * .011 + p.y * vec2(.012, .009)).g * 13. - texture2D(uNoise, p.xz * .034 - p.y * vec2(.021, .027)).b * 5. + 8., a = clamp((top - p.y) * .16, 0., 1.); if (a < .01) continue;
          float l = clamp(.16 + (top - crest(p.xz + uSun.xz * 16., e)) * .06 + (p.y - LO) / (HI - LO) * .72, 0., 1.); vec3 c = mix(uCloudShade * .55, uCloud * .9, l) + uFlash * .7; float k = 1. - exp(-a * dt * .3); C += T * k * haze(c, p, uEye); T *= 1. - k; if (T < .02) { T = 0.; break; } }
        gl_FragColor = vec4(base.rgb * T + C, 1.); }`,
  }));
  return pass;
}
