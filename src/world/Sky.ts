import * as THREE from 'three';
import { clamp, smoothstep } from '../utils/noise';
import { Atmosphere, SKY_SAMPLE_GLSL } from '../render/Atmosphere';
import type { LightState } from '../render/WorldPass';

type Key = { h: number; top: string; horizon: string; fog: string; key: string; keyI: number; hemiSky: string; hemiGround: string; hemiI: number; exposure: number };

// Time-of-day palette keys (hour → colours). Golden hour is deliberately long: it is the game's signature look.
const KEYS: Key[] = [
  { h: 0, top: '#03060f', horizon: '#141b30', fog: '#121827', key: '#8fa6d8', keyI: 1.5, hemiSky: '#4d5f92', hemiGround: '#24242e', hemiI: 0.62, exposure: 1.05 },
  { h: 4.8, top: '#070b1a', horizon: '#1f2540', fog: '#1a1f33', key: '#8fa6d8', keyI: 1.4, hemiSky: '#4d5f92', hemiGround: '#24242e', hemiI: 0.6, exposure: 1.05 },
  { h: 6.0, top: '#2b3a63', horizon: '#e0895a', fog: '#b58572', key: '#ffb27a', keyI: 1.2, hemiSky: '#8c96b8', hemiGround: '#5a3a28', hemiI: 0.7, exposure: 1.0 },
  { h: 8.0, top: '#4b79b8', horizon: '#f0cfa6', fog: '#d9c0a0', key: '#fff0d6', keyI: 2.6, hemiSky: '#bcd2ef', hemiGround: '#7a5a3e', hemiI: 1.0, exposure: 0.95 },
  { h: 12.5, top: '#3a6fbf', horizon: '#d3e2ee', fog: '#d8d5c8', key: '#fff7e8', keyI: 3.1, hemiSky: '#c6dcf5', hemiGround: '#8a6444', hemiI: 1.1, exposure: 0.9 },
  { h: 16.0, top: '#4570b0', horizon: '#f1d09a', fog: '#e2c49a', key: '#ffe2b0', keyI: 2.8, hemiSky: '#b8cbe6', hemiGround: '#8a5a3a', hemiI: 1.0, exposure: 0.95 },
  { h: 18.2, top: '#3d5684', horizon: '#f08a4a', fog: '#cf9f7c', key: '#ffc08c', keyI: 2.1, hemiSky: '#9aa2c8', hemiGround: '#6a4a34', hemiI: 0.85, exposure: 1.0 },
  { h: 19.4, top: '#141c3c', horizon: '#8a5f58', fog: '#4c4148', key: '#d0a08a', keyI: 1.0, hemiSky: '#4a4e78', hemiGround: '#2a1a14', hemiI: 0.6, exposure: 1.1 },
  { h: 20.6, top: '#05081a', horizon: '#1d2040', fog: '#161a2c', key: '#8fa6d8', keyI: 1.5, hemiSky: '#4d5f92', hemiGround: '#24242e', hemiI: 0.62, exposure: 1.05 },
  { h: 24, top: '#03060f', horizon: '#141b30', fog: '#121827', key: '#8fa6d8', keyI: 1.5, hemiSky: '#4d5f92', hemiGround: '#24242e', hemiI: 0.62, exposure: 1.05 },
];

const HOURS_PER_SECOND = 24 / 480; // 8-minute day

/**
 * Day/night cycle: sun & moon (one shadow-casting key light that swaps role at
 * the horizon), hemisphere fill, fog, and the dome that shows the baked
 * atmosphere (scattering and volumetric clouds), the sun, the moon and the stars.
 */
export class Sky {
  hour = 16.5;
  readonly key = new THREE.DirectionalLight('#ffffff', 2);
  readonly hemi = new THREE.HemisphereLight('#ffffff', '#444444', 1);
  readonly group = new THREE.Group();
  readonly sunDir = new THREE.Vector3();
  night = 0;
  exposure = 1;
  private readonly dome: THREE.Mesh;
  readonly atmosphere = new Atmosphere();
  /** what the post passes read about the light */
  readonly light: LightState = { key: this.key, hemi: this.hemi, atmosphere: this.atmosphere, night: 0, hour: this.hour, time: 0, ground: 0 };
  private readonly uFog = { value: new THREE.Color() };
  private readonly uMoonDir = { value: new THREE.Vector3(0, 1, 0) };
  private readonly uTime = { value: 0 };
  private readonly fog: THREE.Fog;
  private readonly tmpA = new THREE.Color();
  private readonly tmpB = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {
    this.fog = new THREE.Fog('#d8c0a0', 60, 520);
    scene.fog = this.fog;

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1400, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { ...this.atmosphere.uniforms, uFog: this.uFog, uMoonDir: this.uMoonDir, uTime: this.uTime },
        vertexShader: `varying vec3 vDir;
          void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
        fragmentShader: `varying vec3 vDir;
          uniform vec3 uFog, uSunDir, uSunColor, uMoonDir; uniform float uNight, uTime;
          ${SKY_SAMPLE_GLSL}
          float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
          vec3 stars(vec3 d){
            vec3 g = d * 190.0; vec3 id = floor(g); float r = h31(id);
            if (r < 0.9965) return vec3(0.0);
            float k = smoothstep(0.42, 0.0, length(fract(g) - 0.5));
            float tw = 0.75 + 0.25 * sin(uTime * (2.0 + r * 900.0) + r * 5000.0);
            return mix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.86, 0.68), h31(id + 7.0)) * k * tw * (0.35 + 2.6 * pow(h31(id + 3.0), 5.0));
          }
          void main(){
            vec3 d = normalize(vDir);
            vec3 col = skyScatter(d);
            float s = max(dot(d, normalize(uSunDir)), 0.0);
            col += uSunColor * (smoothstep(0.99985, 0.99993, s) * 14.0 + pow(s, 1400.0) * 1.6) * (1.0 - uNight);
            if (uNight > 0.01 && d.y > 0.0) {
              float milky = exp(-pow(dot(d, normalize(vec3(0.62, 0.35, -0.7))) * 4.2, 2.0));
              col += (stars(d) + vec3(0.016, 0.018, 0.028) * milky) * uNight * smoothstep(0.0, 0.2, d.y);
              vec3 m = normalize(uMoonDir); float a = length(cross(d, m));
              if (dot(d, m) > 0.0 && a < 0.06) {
                float disc = smoothstep(0.0205, 0.0195, a);
                // maria: a few broad dark patches on the disc
                vec3 l = (d - m) * 95.0;
                float maria = 0.72 + 0.28 * smoothstep(-0.4, 0.5, sin(l.x * 2.1 + l.y) * sin(l.y * 2.7 - 0.6) + sin(l.z * 3.3) * 0.4);
                col = mix(col, vec3(1.25, 1.22, 1.1) * maria, disc * uNight);
                col += vec3(0.1, 0.12, 0.17) * exp(-a * 70.0) * uNight;
              }
            }
            vec4 c = cloudDome(d);
            col = col * c.a + c.rgb;
            // the horizon dissolves into the same haze as the far hills
            col = mix(col, uFog, exp(-max(d.y, 0.0) * 15.0) * 0.9);
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const cam = this.key.shadow.camera;
    cam.left = -62;
    cam.right = 62;
    cam.top = 62;
    cam.bottom = -62;
    cam.near = 1;
    cam.far = 400;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.04;
    scene.add(this.key, this.key.target, this.hemi, this.group);
  }

  get fogColor(): THREE.Color {
    return this.fog.color;
  }

  advance(dt: number): void {
    this.hour = (this.hour + dt * HOURS_PER_SECOND) % 24;
  }

  setHour(h: number): void {
    this.hour = ((h % 24) + 24) % 24;
  }

  isNight(): boolean {
    return this.night > 0.5;
  }

  update(focus: THREE.Vector3, camera: THREE.Camera, elapsed = 0): void {
    const uniforms = this.atmosphere.uniforms;
    this.uTime.value = elapsed;
    const h = this.hour;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i += 1;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const t = clamp((h - a.h) / (b.h - a.h), 0, 1);
    const mix = (x: string, y: string) => this.tmpA.set(x).lerp(this.tmpB.set(y), t);

    uniforms.uTop.value.copy(mix(a.top, b.top));
    uniforms.uHorizon.value.copy(mix(a.horizon, b.horizon));
    this.fog.color.copy(mix(a.fog, b.fog));
    this.scene.background = null;

    // Sun path: rises in the east (+x), sets in the west (-x), slightly south.
    const dayT = (h - 6) / 12; // 0 at 6h, 1 at 18h
    const el = Math.sin(dayT * Math.PI) * 1.05;
    const az = dayT * Math.PI;
    this.sunDir.set(Math.cos(az), Math.sin(el) * 0.95 + 0.02, 0.35).normalize();
    uniforms.uSunDir.value.copy(this.sunDir);
    this.night = 1 - smoothstep(-0.12, 0.1, this.sunDir.y);
    uniforms.uNight.value = this.night;
    uniforms.uSunColor.value.set(mix(a.key, b.key));

    // Moon opposite-ish the sun, high in the night sky
    const moonDir = new THREE.Vector3(-this.sunDir.x * 0.6, Math.max(0.35, -this.sunDir.y + 0.3), -0.45).normalize();
    this.uMoonDir.value.copy(moonDir);
    this.dome.position.copy(camera.position);

    // Key light: sun by day, moon by night (never below horizon)
    const lightDir = this.night > 0.5 ? moonDir : this.sunDir.clone().setY(Math.max(this.sunDir.y, 0.08)).normalize();
    this.key.color.copy(mix(a.key, b.key));
    this.key.intensity = THREE.MathUtils.lerp(a.keyI, b.keyI, t);
    this.key.position.copy(focus).addScaledVector(lightDir, 160);
    this.key.target.position.copy(focus);
    this.key.target.updateMatrixWorld();

    this.hemi.color.copy(mix(a.hemiSky, b.hemiSky));
    this.hemi.groundColor.copy(mix(a.hemiGround, b.hemiGround));
    this.hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, t);
    this.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, t);

    this.uFog.value.copy(this.fog.color);
    // fair-weather cumulus that build through the day, breaking up at night
    uniforms.uCoverage.value = 0.52 + 0.13 * Math.sin(((h - 9) / 24) * Math.PI * 2) + 0.05 * Math.sin(h * 1.7);
    this.atmosphere.lightDir.copy(lightDir);
    this.atmosphere.lightColor.copy(this.key.color).multiplyScalar(this.key.intensity * (this.night > 0.5 ? 0.1 : 0.62));
    this.atmosphere.ground.copy(this.hemi.groundColor).multiplyScalar(0.8);

    // image-based light from the baked sky replaces part of the flat hemisphere fill
    this.scene.environment = this.atmosphere.environment;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(1.7, 4, this.night);
    this.hemi.intensity *= THREE.MathUtils.lerp(1.75, 5, this.night);
    this.light.night = this.night;
    this.light.hour = h;
    this.light.time = elapsed;
    this.light.ground = focus.y;

    this.fog.near = THREE.MathUtils.lerp(70, 30, this.night);
    this.fog.far = THREE.MathUtils.lerp(560, 260, this.night);
  }

  /** "16:45" */
  clock(): string {
    const hh = Math.floor(this.hour);
    const mm = Math.floor((this.hour - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
}
