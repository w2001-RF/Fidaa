import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Quality } from '../core/Renderer';
import { cloudNoiseTexture } from './noise3d';

/** Cloud layer in kilometres above the valley. */
const CLOUD_BOTTOM = 1.1;
const CLOUD_TOP = 2.5;

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Cloud density field, shared by the cloud march and the shadows clouds cast on the ground. */
export const CLOUD_FIELD_GLSL = /* glsl */ `
  uniform sampler3D uNoise;
  uniform float uCoverage;
  uniform vec2 uCloudWind;
  float cloudField(vec2 km){
    vec2 q = km + uCloudWind;
    float patchy = texture(uNoise, vec3(q * 0.03, 0.37)).r;
    return patchy;
  }
  float cloudDensity(vec3 p, bool fine){
    float h = clamp((p.y - ${CLOUD_BOTTOM.toFixed(2)}) / ${(CLOUD_TOP - CLOUD_BOTTOM).toFixed(2)}, 0.0, 1.0);
    vec3 q = p; q.xz += uCloudWind;
    // flat bottoms, tops that thin out higher up
    float shape = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.35, 1.0, h));
    float base = texture(uNoise, q * vec3(0.085, 0.14, 0.085)).r;
    float d = base * 0.62 + cloudField(p.xz) * 0.62 - (0.86 - uCoverage * 0.42) - (1.0 - shape) * 0.3;
    if (fine && d > 0.0) d -= texture(uNoise, q * 0.47 + vec3(0.0, uCloudWind.x * 0.2, 0.0)).g * 0.2 * (1.0 - clamp(d * 3.0, 0.0, 1.0));
    return clamp(d * 5.0, 0.0, 1.0) * smoothstep(0.0, 0.06, h);
  }`;

/** Sampling of the baked sky: scattering table plus the cloud dome (two bakes cross-faded). */
export const SKY_SAMPLE_GLSL = /* glsl */ `
  uniform sampler2D uSkyLut, uCloudA, uCloudB;
  uniform float uCloudMix;
  vec3 skyScatter(vec3 d){
    float el = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
    return texture2D(uSkyLut, vec2(atan(d.z, d.x) * 0.15915494 + 0.5, 0.5 + 0.5 * sign(el) * sqrt(abs(el)))).rgb;
  }
  vec4 cloudDome(vec3 d){
    if (d.y < 0.012) return vec4(0.0, 0.0, 0.0, 1.0);
    vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z));
    vec2 uv = vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
    vec4 c = mix(texture2D(uCloudA, uv), texture2D(uCloudB, uv), uCloudMix);
    float f = smoothstep(0.012, 0.09, d.y);
    return vec4(c.rgb * f, mix(1.0, c.a, f));
  }
  vec3 skyColor(vec3 d){
    vec4 c = cloudDome(d);
    return skyScatter(d) * c.a + c.rgb;
  }`;

/** Single scattering through a Rayleigh + Mie atmosphere, graded toward the game's palette. */
const SCATTER_FRAG = /* glsl */ `varying vec2 vUv;
  uniform vec3 uSunDir, uTop, uHorizon, uSunColor; uniform float uNight;
  const float RE = 6360.0, RA = 6420.0;
  const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3);
  const float BM = 9.0e-3;
  float toShell(vec3 o, vec3 d, float r){ float b = dot(o, d); return -b + sqrt(max(0.0, b * b - dot(o, o) + r * r)); }
  vec2 depthTo(vec3 o, vec3 d){
    float len = toShell(o, d, RA) / 6.0; vec2 s = vec2(0.0);
    for (int i = 0; i < 6; i++){ float h = max(0.0, length(o + d * (float(i) + 0.5) * len) - RE); s += vec2(exp(-h / 8.0), exp(-h / 1.2)) * len; }
    return s;
  }
  void main(){
    float phi = (vUv.x - 0.5) * 6.2831853; float v = vUv.y * 2.0 - 1.0; float el = sign(v) * v * v * 1.5707963;
    vec3 d = vec3(cos(el) * cos(phi), sin(el), cos(el) * sin(phi));
    vec3 up = d; up.y = max(up.y, 0.004); up = normalize(up);
    vec3 sun = normalize(uSunDir);
    vec3 o = vec3(0.0, RE + 0.4, 0.0);
    float len = toShell(o, up, RA) / 16.0;
    vec2 opt = vec2(0.0); vec3 sr = vec3(0.0), sm = vec3(0.0);
    for (int i = 0; i < 16; i++){
      vec3 p = o + up * (float(i) + 0.5) * len;
      float h = length(p) - RE;
      vec2 dens = vec2(exp(-h / 8.0), exp(-h / 1.2)) * len;
      opt += dens;
      // the planet's own shadow at dusk
      float b = dot(p, sun); float lit = smoothstep(-40.0, 60.0, b < 0.0 ? sqrt(max(0.0, dot(p, p) - b * b)) - RE : 60.0);
      vec2 l = depthTo(p, sun);
      vec3 t = exp(-(BR * (opt.x + l.x) + BM * 1.1 * (opt.y + l.y))) * lit;
      sr += dens.x * t; sm += dens.y * t;
    }
    float mu = dot(up, sun);
    float pr = 0.0596831 * (1.0 + mu * mu);
    const float g = 0.76;
    float pm = 0.1193662 * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
    vec3 physical = 11.0 * (sr * BR * pr + sm * BM * pm);
    // golden hour is the game's signature: keep its palette, let physics shape the gradients
    float h = max(d.y, 0.0);
    vec3 palette = mix(uHorizon, uTop, pow(h, 0.5));
    float s = max(mu, 0.0);
    palette += uSunColor * (pow(s, 12.0) * 0.22 + pow(s, 3.0) * 0.08) * (1.0 - uNight);
    vec3 col = mix(palette, physical, 0.55 * (1.0 - uNight));
    if (d.y < 0.0) col = mix(col, uHorizon * 0.5, smoothstep(0.0, -0.25, d.y));
    gl_FragColor = vec4(col, 1.0);
  }`;

const CLOUD_FRAG = /* glsl */ `varying vec2 vUv;
  uniform vec3 uLightDir, uLightColor, uTop, uHorizon; uniform int uSteps;
  ${CLOUD_FIELD_GLSL}
  float hash(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main(){
    vec2 q = vUv * 2.0 - 1.0; vec2 p = vec2(q.x + q.y, q.x - q.y) * 0.5;
    vec3 d = vec3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y);
    if (d.y <= 0.004) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    d = normalize(d);
    // the layer curves away with the planet, so rays near the horizon leave it
    float y = d.y + 0.03;
    float t0 = ${CLOUD_BOTTOM.toFixed(2)} / y, t1 = min(${CLOUD_TOP.toFixed(2)} / y, t0 + 14.0);
    float dt = (t1 - t0) / float(uSteps);
    float t = t0 + dt * hash(gl_FragCoord.xy);
    float mu = dot(d, uLightDir);
    // two-lobed phase: silver lining toward the sun, soft fill away from it
    float phase = mix(0.5 * (1.0 - 0.49) / pow(1.49 - 1.4 * mu, 1.5), 0.72, 0.62);
    vec3 ambTop = uTop * 0.75 + uHorizon * 0.35, ambLow = uHorizon * 0.42 + uTop * 0.12;
    vec3 col = vec3(0.0); float trans = 1.0;
    for (int i = 0; i < 64; i++){
      if (i >= uSteps || trans < 0.02) break;
      vec3 pos = vec3(d.x * t, y * t, d.z * t);
      float dens = cloudDensity(pos, true);
      if (dens > 0.004){
        float od = 0.0; float s = 0.07;
        for (int k = 0; k < 5; k++){ od += cloudDensity(pos + uLightDir * s, false) * s; s *= 1.75; }
        float h = clamp((pos.y - ${CLOUD_BOTTOM.toFixed(2)}) / ${(CLOUD_TOP - CLOUD_BOTTOM).toFixed(2)}, 0.0, 1.0);
        // Beer's law with a slower second term standing in for multiple scattering
        float beer = max(exp(-od * 9.0), 0.35 * exp(-od * 2.2));
        vec3 light = uLightColor * beer * phase + mix(ambLow, ambTop, h);
        float a = 1.0 - exp(-dens * dt * 7.5);
        col += trans * a * light; trans *= 1.0 - a;
      }
      t += dt;
    }
    // aerial perspective: far clouds sink into the haze
    float haze = 1.0 - exp(-t0 * 0.055);
    col = mix(col, uHorizon * (1.0 - trans), haze);
    gl_FragColor = vec4(col, trans);
  }`;

const ENV_FRAG = /* glsl */ `varying vec2 vUv; uniform vec3 uGround;
  ${SKY_SAMPLE_GLSL}
  void main(){
    float phi = (vUv.x - 0.5) * 6.2831853; float el = (vUv.y - 0.5) * 3.14159265;
    vec3 d = vec3(cos(el) * cos(phi), sin(el), cos(el) * sin(phi));
    vec3 c = d.y > 0.0 ? skyColor(d) : mix(skyScatter(vec3(d.x, 0.01, d.z)), uGround, smoothstep(0.0, -0.12, d.y));
    gl_FragColor = vec4(min(c, vec3(8.0)), 1.0);
  }`;

const target = (w: number, h: number) =>
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });

/**
 * The sky, baked on the GPU a little per frame:
 *  - an HDR table of Rayleigh/Mie single scattering for the current sun;
 *  - a dome of ray-marched volumetric clouds, one tile per frame into a back
 *    buffer while the two finished bakes cross-fade;
 *  - the two composed into an HDR panorama, prefiltered (PMREM) as the scene's
 *    image-based light, so shade is blue at noon and copper at dusk.
 */
export class Atmosphere {
  /** Shared by the dome, the fog/reflection passes and the cloud shadows. */
  readonly uniforms = {
    uSkyLut: { value: null as THREE.Texture | null },
    uCloudA: { value: null as THREE.Texture | null },
    uCloudB: { value: null as THREE.Texture | null },
    uCloudMix: { value: 0 },
    uNoise: { value: null as THREE.Texture | null },
    uCoverage: { value: 0.5 },
    uCloudWind: { value: new THREE.Vector2() },
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uNight: { value: 0 },
  };
  readonly lightDir = new THREE.Vector3(0, 1, 0);
  readonly lightColor = new THREE.Color();
  readonly ground = new THREE.Color();
  environment: THREE.Texture | null = null;

  private readonly lut = target(192, 128);
  private readonly env = target(256, 128);
  private clouds: THREE.WebGLRenderTarget[] = [];
  private readonly quad = new FullScreenQuad();
  private readonly scatterMat: THREE.ShaderMaterial;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly envMat: THREE.ShaderMaterial;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private tiles = 6;
  private tile = 0;
  private bakedHour = -99;
  private envHour = -99;
  private frame = 0;

  constructor() {
    const u = this.uniforms;
    u.uNoise.value = cloudNoiseTexture();
    u.uSkyLut.value = this.lut.texture;
    this.lut.texture.wrapS = THREE.RepeatWrapping;
    this.env.texture.mapping = THREE.EquirectangularReflectionMapping;
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    this.scatterMat = mat(SCATTER_FRAG, u);
    this.cloudMat = mat(CLOUD_FRAG, { ...u, uLightDir: { value: this.lightDir }, uLightColor: { value: this.lightColor }, uSteps: { value: 36 } });
    this.envMat = mat(ENV_FRAG, { ...u, uGround: { value: this.ground } });
    this.setQuality('high', false);
  }

  setQuality(q: Quality, software: boolean): void {
    const size = q === 'high' ? 1280 : q === 'medium' ? 896 : 512;
    this.tiles = software ? 8 : 6;
    this.cloudMat.uniforms.uSteps.value = q === 'high' ? 44 : q === 'medium' ? 30 : 18;
    if (this.clouds[0]?.width === size) return;
    for (const c of this.clouds) c.dispose();
    this.clouds = [target(size, size), target(size, size), target(size, size)];
    this.bakedHour = -99;
  }

  /** Bake what this frame owes. `hour` detects jumps (sleep, load) that need a whole new sky at once. */
  render(renderer: THREE.WebGLRenderer, hour: number, dt: number): void {
    const gap = Math.abs(hour - this.bakedHour);
    const jump = this.bakedHour < 0 || Math.min(gap, 24 - gap) > 0.2;
    const keepTarget = renderer.getRenderTarget();
    const keepClear = renderer.autoClear;
    renderer.autoClear = false;
    this.uniforms.uCloudWind.value.x = (this.uniforms.uCloudWind.value.x + dt * 0.006) % 1000;
    this.uniforms.uCloudWind.value.y = (this.uniforms.uCloudWind.value.y + dt * 0.0025) % 1000;

    if (jump || this.frame % 12 === 0) this.draw(renderer, this.scatterMat, this.lut);

    const count = this.tiles * this.tiles;
    if (jump) {
      for (const c of this.clouds) c.scissorTest = false;
      this.draw(renderer, this.cloudMat, this.clouds[0]);
      this.draw(renderer, this.cloudMat, this.clouds[1]);
      this.tile = 0;
    } else {
      const back = this.clouds[2];
      const s = Math.ceil(back.width / this.tiles);
      back.scissorTest = true;
      back.scissor.set((this.tile % this.tiles) * s, Math.floor(this.tile / this.tiles) * s, s, s);
      this.draw(renderer, this.cloudMat, back);
      this.tile += 1;
      if (this.tile >= count) {
        this.tile = 0;
        const [a, b, c] = this.clouds;
        this.clouds = [b, c, a];
      }
    }
    this.uniforms.uCloudA.value = this.clouds[0].texture;
    this.uniforms.uCloudB.value = this.clouds[1].texture;
    this.uniforms.uCloudMix.value = this.tile / count;
    this.bakedHour = hour;

    const egap = Math.abs(hour - this.envHour);
    if (jump || Math.min(egap, 24 - egap) > 0.12) {
      this.envHour = hour;
      this.draw(renderer, this.envMat, this.env);
      this.pmrem ??= new THREE.PMREMGenerator(renderer);
      this.envTarget = this.pmrem.fromEquirectangular(this.env.texture, this.envTarget);
      this.environment = this.envTarget.texture;
    }
    this.frame += 1;
    renderer.autoClear = keepClear;
    renderer.setRenderTarget(keepTarget);
  }

  private draw(renderer: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.quad.material = mat;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }
}
