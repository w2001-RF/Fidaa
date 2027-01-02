import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { LAKE, zone } from '../world/layout';
import { CLOUD_FIELD_GLSL, SKY_SAMPLE_GLSL, type Atmosphere } from './Atmosphere';
import { WAVE_GLSL } from './water';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Position reconstruction from the scene's depth buffer. View space is right-handed, looking down -z. */
const DEPTH_GLSL = /* glsl */ `
  uniform sampler2D uDepth; uniform vec2 uTan; uniform float uNear, uFar; uniform mat4 uCamWorld;
  float viewDepth(vec2 uv){ float d = texture2D(uDepth, uv).r; return uNear * uFar / (uFar - d * (uFar - uNear)); }
  vec3 viewPos(vec2 uv){ return vec3((uv * 2.0 - 1.0) * uTan, -1.0) * viewDepth(uv); }
  vec2 project(vec3 v){ return v.xy / (-v.z * uTan) * 0.5 + 0.5; }
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** March the camera ray through the shadow map: dust and haze glow where the sun reaches them. */
const VOLUME_FRAG = /* glsl */ `varying vec2 vUv; ${DEPTH_GLSL}
  uniform highp sampler2DShadow uShadow; uniform mat4 uShadowMatrix; uniform bool uHasShadow;
  uniform vec3 uKeyDir, uKeyColor, uAmbient; uniform float uDensity, uBase, uReach; uniform int uSteps;
  void main(){
    vec3 v = viewPos(vUv); float dist = length(v);
    vec3 o = uCamWorld[3].xyz, d = normalize(mat3(uCamWorld) * v);
    float len = min(dist, uReach); float dt = len / float(uSteps);
    float t = dt * ign(gl_FragCoord.xy);
    float mu = dot(d, uKeyDir);
    float phase = mix(0.0796, 0.0796 * (1.0 - 0.5184) / pow(1.5184 - 1.44 * mu, 1.5), 0.75);
    vec3 sum = vec3(0.0); float trans = 1.0;
    for (int i = 0; i < 48; i++){
      if (i >= uSteps) break;
      vec3 p = o + d * t;
      float dens = uDensity * exp(-max(p.y - uBase, 0.0) * 0.045);
      float lit = 1.0;
      if (uHasShadow){
        vec4 s = uShadowMatrix * vec4(p, 1.0); s.xyz /= s.w;
        if (all(greaterThan(s.xyz, vec3(0.0))) && all(lessThan(s.xyz, vec3(1.0)))) lit = texture(uShadow, vec3(s.xy, s.z - 0.0008));
      }
      float a = 1.0 - exp(-dens * dt);
      sum += trans * a * (uKeyColor * lit * phase * 6.0 + uAmbient);
      trans *= 1.0 - a; t += dt;
    }
    gl_FragColor = vec4(sum, trans);
  }`;

/**
 * Short rays traced against the depth buffer. R: how much of the sky a point
 * sees (ambient occlusion); G: whether something small stands between it and
 * the sun, finer than the shadow map can resolve.
 */
const RAYS_FRAG = /* glsl */ `varying vec2 vUv; ${DEPTH_GLSL}
  uniform vec3 uKeyView; uniform vec2 uTexel;
  void main(){
    vec3 p = viewPos(vUv); float z = -p.z;
    if (z > 90.0) { gl_FragColor = vec4(1.0); return; }
    // the nearer neighbour on each axis, so normals do not smear across edges
    vec3 l = viewPos(vUv - vec2(uTexel.x, 0.0)), r = viewPos(vUv + vec2(uTexel.x, 0.0));
    vec3 b = viewPos(vUv - vec2(0.0, uTexel.y)), u = viewPos(vUv + vec2(0.0, uTexel.y));
    vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p;
    vec3 dy = abs(b.z - p.z) < abs(u.z - p.z) ? p - b : u - p;
    vec3 n = normalize(cross(dx, dy));
    float j = ign(gl_FragCoord.xy), j2 = ign(gl_FragCoord.yx + 17.0);
    vec3 o = p + n * (0.015 + z * 0.003);
    vec3 t1 = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))), t2 = cross(n, t1);
    float occ = 0.0;
    for (int i = 0; i < 8; i++){
      float a = (float(i) + j) * 2.3999632, q = (float(i) + 0.5) / 8.0, s = sqrt(q);
      vec3 d = normalize(t1 * cos(a) * s + t2 * sin(a) * s + n * sqrt(1.0 - q));
      for (int k = 0; k < 4; k++){
        float t = 0.9 * pow((float(k) + 0.35 + 0.65 * j2) / 4.0, 1.6);
        vec3 h = o + d * t; float gap = viewDepth(project(h)) + h.z;
        if (gap < -0.01 && gap > -0.8) { occ += 1.0 - t / 1.1; break; }
      }
    }
    float sun = 1.0;
    if (z < 40.0){
      for (int k = 0; k < 10; k++){
        float t = 0.55 * (float(k) + j) / 10.0; vec3 h = o + uKeyView * t; float gap = viewDepth(project(h)) + h.z;
        if (gap < -0.02 && gap > -0.25) { sun = t / 0.55 * 0.4; break; }
      }
      sun = mix(sun, 1.0, smoothstep(24.0, 40.0, z));
    }
    gl_FragColor = vec4(mix(1.0 - occ / 8.0, 1.0, smoothstep(50.0, 90.0, z)), sun, 0.0, 1.0);
  }`;

/** 4x4 box that undoes the jitter pattern without crossing depth edges. */
const BLUR_FRAG = /* glsl */ `varying vec2 vUv; ${DEPTH_GLSL}
  uniform sampler2D uSource; uniform vec2 uTexel;
  void main(){
    float z = viewDepth(vUv); vec4 sum = vec4(0.0); float w = 0.0;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++){
      vec2 uv = vUv + (vec2(x, y) - 1.5) * uTexel;
      float k = max(0.002, 1.0 - abs(viewDepth(uv) - z) / (0.12 + z * 0.06));
      sum += texture2D(uSource, uv) * k; w += k;
    }
    gl_FragColor = sum / w;
  }`;

/** Brings everything together, and traces the reflections in the lake and the oasis pond. */
const COMPOSE_FRAG = /* glsl */ `varying vec2 vUv; ${DEPTH_GLSL}
  uniform sampler2D uScene, uVolume, uRays; uniform bool uUseVolume, uUseRays;
  uniform vec4 uWater[2]; uniform mat4 uViewM; uniform float uTime, uCloudShade; uniform vec3 uKeyDir;
  ${SKY_SAMPLE_GLSL}
  ${CLOUD_FIELD_GLSL}
  ${WAVE_GLSL}
  vec3 reflection(vec3 wp, vec3 dir){
    vec3 vp = (uViewM * vec4(wp, 1.0)).xyz, vd = mat3(uViewM) * dir;
    float t = 0.15, prev = 0.0;
    for (int i = 0; i < 40; i++){
      vec3 h = vp + vd * t; if (h.z > -uNear) break;
      vec2 uv = project(h);
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float gap = viewDepth(uv) + h.z;
      if (gap < 0.0 && gap > -(0.6 + t * 0.12)){
        for (int k = 0; k < 5; k++){ float m = 0.5 * (prev + t); vec3 q = vp + vd * m; if (viewDepth(project(q)) + q.z < 0.0) t = m; else prev = m; }
        uv = project(vp + vd * t);
        vec2 e = smoothstep(vec2(0.0), vec2(0.08), uv) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - uv);
        return mix(skyColor(normalize(dir)), texture2D(uScene, uv).rgb, e.x * e.y);
      }
      prev = t; t = t * 1.14 + 0.12;
    }
    return skyColor(normalize(vec3(dir.x, max(dir.y, 0.02), dir.z)));
  }
  void main(){
    vec3 c = texture2D(uScene, vUv).rgb;
    // one invalid pixel would go on to black out the whole bloom
    if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
    float raw = texture2D(uDepth, vUv).r;
    vec3 v = viewPos(vUv); vec3 wp = (uCamWorld * vec4(v, 1.0)).xyz; float dist = length(v);
    if (raw < 1.0){
      if (uUseRays){ vec2 r = texture2D(uRays, vUv).rg; c *= mix(0.5, 1.0, smoothstep(0.1, 0.95, r.r)) * mix(0.62, 1.0, r.g); }
      if (uCloudShade > 0.0){
        vec2 km = (wp.xz + uKeyDir.xz / max(uKeyDir.y, 0.15) * 1600.0) * 0.001;
        float shade = 1.0 - 0.42 * uCloudShade * smoothstep(0.05, 0.6, cloudDensity(vec3(km.x, 1.6, km.y), false));
        c *= mix(vec3(shade), vec3(shade, mix(shade, 1.0, 0.06), mix(shade, 1.0, 0.16)), 0.8);
      }
      if (uUseRays) for (int i = 0; i < 2; i++){
        vec4 w = uWater[i]; vec2 q = wp.xz - w.xy;
        if (dot(q, q) > w.z * w.z || uCamWorld[3].y < w.w) continue;
        float off = abs(wp.y - w.w - waveHeight(wp.xz, uTime));
        float tol = 0.05 + dist * 0.0012;
        if (off > tol) continue;
        vec3 d = normalize(wp - uCamWorld[3].xyz), n = waveNormal(wp.xz, uTime);
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(10.0, 90.0, dist) * 0.7));
        float f = 0.02 + 0.98 * pow(1.0 - max(dot(-d, n), 0.0), 5.0);
        vec3 rd = reflect(d, n); rd.y = abs(rd.y);
        c = mix(c, reflection(wp + vec3(0.0, 0.02, 0.0), rd), f * smoothstep(tol, tol * 0.6, off));
      }
    }
    if (uUseVolume){ vec4 f = texture2D(uVolume, vUv); c = c * f.a + f.rgb; }
    gl_FragColor = vec4(c, 1.0);
  }`;

/** Camera motion blur: smear each pixel along the path its world point took across the screen this frame. */
const MOTION_FRAG = /* glsl */ `varying vec2 vUv; ${DEPTH_GLSL}
  uniform sampler2D tDiffuse; uniform mat4 uPrevViewProj; uniform float uShutter;
  void main(){
    vec3 v = viewPos(vUv);
    vec4 p = uPrevViewProj * (uCamWorld * vec4(v, 1.0));
    vec2 vel = (vUv - (p.xy / p.w * 0.5 + 0.5)) * uShutter;
    // the fidai rides with the camera and stays sharp
    vel *= smoothstep(4.5, 8.0, -v.z);
    float l = length(vel); if (l > 0.03) vel *= 0.03 / l;
    vec3 sum = texture2D(tDiffuse, vUv).rgb; float w = 1.0;
    if (l > 0.0008) for (int i = 0; i < 8; i++){
      vec2 uv = vUv + vel * ((float(i) + ign(gl_FragCoord.xy)) / 8.0 - 0.5);
      float k = smoothstep(4.0, 7.0, viewDepth(uv));
      sum += texture2D(tDiffuse, uv).rgb * k; w += k;
    }
    gl_FragColor = vec4(sum / w, 1.0);
  }`;

export type WorldPassOptions = { samples: number; volumeSteps: number; rays: boolean; motionBlur: boolean };

/** What the passes need to know about the light this frame. */
export type LightState = { key: THREE.DirectionalLight; hemi: THREE.HemisphereLight; atmosphere: Atmosphere; night: number; hour: number; time: number; ground: number };

/**
 * Renders the scene with a readable depth buffer, then adds what only makes
 * sense once the whole picture exists: volumetric light, ray-traced occlusion
 * and contact shadows, cloud shadows, water reflections and motion blur.
 */
export class WorldPass extends Pass {
  options: WorldPassOptions = { samples: 4, volumeSteps: 24, rays: true, motionBlur: true };
  /** off while the picture must be still (reduced motion, screenshots) */
  motion = true;
  private scenes: THREE.WebGLRenderTarget;
  private readonly half: THREE.WebGLRenderTarget[];
  private readonly rays: THREE.WebGLRenderTarget[];
  private readonly composed: THREE.WebGLRenderTarget;
  private readonly quad = new FullScreenQuad();
  private readonly common = {
    uDepth: { value: null as THREE.Texture | null },
    uTan: { value: new THREE.Vector2() },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
    uCamWorld: { value: new THREE.Matrix4() },
  };
  private readonly keyDir = { value: new THREE.Vector3(0, 1, 0) };
  private readonly volume: THREE.ShaderMaterial;
  private readonly ray: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly compose: THREE.ShaderMaterial;
  private readonly smear: THREE.ShaderMaterial;
  private readonly prev = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly lastPos = new THREE.Vector3(1e9, 0, 0);
  private width = 1;
  private height = 1;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly light: LightState,
  ) {
    super();
    const rt = (type: THREE.TextureDataType = THREE.HalfFloatType) => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    this.scenes = this.sceneTarget(4);
    this.composed = rt();
    this.half = [rt(), rt()];
    this.rays = [rt(THREE.UnsignedByteType), rt(THREE.UnsignedByteType)];
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms: { ...this.common, ...uniforms }, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    this.volume = mat(VOLUME_FRAG, {
      uShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() }, uHasShadow: { value: false },
      uKeyDir: this.keyDir, uKeyColor: { value: new THREE.Color() }, uAmbient: { value: new THREE.Color() },
      uDensity: { value: 0.002 }, uBase: { value: 0 }, uReach: { value: 110 }, uSteps: { value: 24 },
    });
    this.ray = mat(RAYS_FRAG, { uKeyView: { value: new THREE.Vector3() }, uTexel: { value: new THREE.Vector2() } });
    this.blur = mat(BLUR_FRAG, { uSource: { value: null }, uTexel: { value: new THREE.Vector2() } });
    const oasis = zone('oasis');
    this.compose = mat(COMPOSE_FRAG, {
      ...light.atmosphere.uniforms,
      uScene: { value: null }, uVolume: { value: null }, uRays: { value: null }, uUseVolume: { value: true }, uUseRays: { value: true },
      uWater: { value: [new THREE.Vector4(LAKE.x, LAKE.z, LAKE.r + 4, LAKE.level), new THREE.Vector4(oasis.x, oasis.z, 10.5, oasis.height - 2.1)] },
      uViewM: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uCloudShade: { value: 0 }, uKeyDir: this.keyDir,
    });
    this.smear = mat(MOTION_FRAG, { tDiffuse: { value: null }, uPrevViewProj: { value: this.prev }, uShutter: { value: 0.5 } });
  }

  private sceneTarget(samples: number): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(this.width, this.height, { type: THREE.HalfFloatType, samples });
    t.depthTexture = new THREE.DepthTexture(this.width, this.height, THREE.UnsignedIntType);
    return t;
  }

  configure(o: WorldPassOptions): void {
    if (o.samples !== this.scenes.samples) {
      this.scenes.dispose();
      this.scenes = this.sceneTarget(o.samples);
    }
    this.options = o;
  }

  override setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.scenes.setSize(width, height);
    this.composed.setSize(width, height);
    const w = Math.ceil(width / 2);
    const h = Math.ceil(height / 2);
    for (const t of [...this.half, ...this.rays]) t.setSize(w, h);
    this.ray.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.blur.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    const cam = this.camera;
    const { key, hemi, atmosphere, night, hour, time, ground } = this.light;
    renderer.setRenderTarget(this.scenes);
    renderer.clear();
    renderer.render(this.scene, cam);

    const c = this.common;
    c.uDepth.value = this.scenes.depthTexture;
    c.uNear.value = cam.near;
    c.uFar.value = cam.far;
    c.uCamWorld.value.copy(cam.matrixWorld);
    const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    c.uTan.value.set(tan * cam.aspect, tan);
    this.keyDir.value.subVectors(key.position, key.target.position).normalize();

    const o = this.options;
    const u = this.compose.uniforms;
    u.uUseVolume.value = o.volumeSteps > 0;
    if (o.volumeSteps > 0) {
      const v = this.volume.uniforms;
      const map = key.shadow.map?.depthTexture ?? null;
      v.uShadow.value = map;
      v.uHasShadow.value = Boolean(map) && renderer.shadowMap.enabled;
      v.uShadowMatrix.value.copy(key.shadow.matrix);
      v.uKeyColor.value.copy(key.color).multiplyScalar(key.intensity * 0.2);
      v.uAmbient.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.16);
      // dust hangs at first and last light; midday air is clear
      const low = Math.max(Math.exp(-((hour - 6.8) ** 2) / 2.2), Math.exp(-((hour - 17.9) ** 2) / 3));
      v.uDensity.value = 0.0016 + 0.0042 * low + night * 0.0016;
      v.uBase.value = ground;
      v.uSteps.value = o.volumeSteps;
      this.pass(renderer, this.volume, this.half[0]);
      this.blur.uniforms.uSource.value = this.half[0].texture;
      this.pass(renderer, this.blur, this.half[1]);
      u.uVolume.value = this.half[1].texture;
    }
    u.uUseRays.value = o.rays;
    if (o.rays) {
      this.ray.uniforms.uKeyView.value.copy(this.keyDir.value).transformDirection(cam.matrixWorldInverse);
      this.pass(renderer, this.ray, this.rays[0]);
      this.blur.uniforms.uSource.value = this.rays[0].texture;
      this.pass(renderer, this.blur, this.rays[1]);
      u.uRays.value = this.rays[1].texture;
    }

    this.now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    // a cut (teleport, view switch) is not motion
    const cut = this.lastPos.distanceTo(cam.position) > 4;
    const smear = o.motionBlur && this.motion && !cut;
    this.lastPos.copy(cam.position);

    u.uScene.value = this.scenes.texture;
    u.uViewM.value.copy(cam.matrixWorldInverse);
    u.uTime.value = time;
    u.uCloudShade.value = (1 - night) * THREE.MathUtils.smoothstep(atmosphere.uniforms.uSunDir.value.y, 0.12, 0.35);
    const out = this.renderToScreen ? null : writeBuffer;
    this.pass(renderer, this.compose, smear ? this.composed : out);
    if (smear) {
      this.smear.uniforms.tDiffuse.value = this.composed.texture;
      this.pass(renderer, this.smear, out);
    }
    this.prev.copy(this.now);
  }

  private pass(renderer: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }
}
