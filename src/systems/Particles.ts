import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';

export type ParticleKind = 'dust' | 'blood' | 'spark' | 'smoke' | 'glint' | 'ember' | 'plaster' | 'powder' | 'splinter' | 'leaf' | 'drop' | 'chip' | 'shard' | 'thread';
const KIND: Record<ParticleKind, number> = { dust: 0, blood: 1, spark: 2, smoke: 3, glint: 4, ember: 5, plaster: 6, powder: 7, splinter: 8, leaf: 9, drop: 10, chip: 11, shard: 12, thread: 13 };
const CAPACITY = 4096;
const MOTES = 420;

const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

/**
 * Every particle in the game, moved by the graphics card. The CPU writes a
 * particle once, when it is born; the vertex shader then solves its flight
 * (drag, gravity, buoyancy, turbulence) from its age. One draw call for all.
 */
export class Particles {
  readonly mesh: THREE.Mesh;
  /** dust in the air round the camera */
  readonly motes: THREE.Mesh;
  private readonly birth: THREE.InstancedBufferAttribute;
  private readonly launch: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly uniforms = { uNow: { value: 0 }, uLight: { value: new THREE.Color(1, 1, 1) } };
  private next = 0;
  private dirtyFrom = CAPACITY;
  private dirtyTo = -1;
  private wrapped = false;
  private lastDeath = 0;
  private readonly rand = createSeededRandom(90125);

  constructor() {
    const g = quad();
    const attr = (name: string) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.birth = attr('aBirth');
    this.launch = attr('aLaunch');
    this.look = attr('aLook');
    this.birth.array.fill(-1000);
    g.instanceCount = CAPACITY;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute vec4 aBirth;  // place, time of birth
          attribute vec4 aLaunch; // velocity, life
          attribute vec4 aLook;   // size, growth, gravity, kind
          uniform float uNow; varying vec2 vP; flat varying float vAge, vKind, vSeed;
          void main(){
            float t = uNow - aBirth.w, life = aLaunch.w;
            vP = position.xy; vKind = aLook.w; vAge = t / max(life, 1e-3);
            vSeed = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
            if (t < 0.0 || t >= life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            // drag k and gravity g solved in closed form
            const float k = 1.5; float e = exp(-k * t); vec3 g = vec3(0.0, -aLook.z, 0.0);
            vec3 v = (aLaunch.xyz - g / k) * e + g / k;
            vec3 p = aBirth.xyz + (aLaunch.xyz - g / k) * (1.0 - e) / k + g * t / k;
            float drift = (vKind == 3.0 || vKind == 0.0 || vKind == 6.0 || vKind == 7.0) ? 0.22 : vKind == 9.0 || vKind == 13.0 ? 0.5 : vKind == 5.0 ? 0.35 : 0.0;
            p += drift * t * vec3(sin(t * 1.7 + vSeed * 40.0), 0.3 * sin(t * 2.3 + vSeed * 17.0), cos(t * 1.3 + vSeed * 29.0));
            vec4 mv = viewMatrix * vec4(p, 1.0);
            float s = aLook.x * (1.0 + vAge * aLook.y);
            vec2 q = position.xy;
            if (vKind == 2.0 || vKind == 4.0 || vKind == 1.0 || vKind == 5.0 || vKind == 10.0) {
              // fast ones are drawn out along their flight
              vec2 d = (viewMatrix * vec4(v, 0.0)).xy; float sp = length(d); d = sp > 1e-3 ? d / sp : vec2(0.0, 1.0);
              q = d * q.y * (1.0 + min(sp, 9.0) * 0.55) + vec2(d.y, -d.x) * q.x;
            } else if (vKind > 7.5) {
              // solid bits tumble
              float a = vSeed * 6.28 + t * (14.0 + 20.0 * vSeed);
              q.x *= vKind == 8.0 ? 0.2 : vKind == 13.0 ? 0.14 : vKind == 9.0 ? 0.5 : 0.75;
              q.y *= 0.45 + 0.55 * abs(cos(t * 11.0 + vSeed * 9.0)); q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
            } else { float a = vSeed * 6.28 + t * (vSeed - 0.5); q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q; }
            mv.xy += q * s; gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLight; varying vec2 vP; flat varying float vAge, vKind, vSeed;
          float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.0), f.x), f.y); }
          void main(){
            float r = length(vP); if (r > 1.0) discard;
            float fade = 1.0 - vAge; vec3 c; float a, glow = 0.0;
            if (vKind > 7.5 && vKind != 10.0) {
              a = smoothstep(1.0, 0.85, max(abs(vP.x) + 0.35 * abs(vP.y), abs(vP.y))) * min(1.0, fade * 4.0);
              c = vKind == 8.0 ? vec3(0.5, 0.31, 0.15) : vKind == 9.0 ? vec3(0.2, 0.3, 0.09) : vKind == 11.0 ? vec3(0.36, 0.33, 0.28) : vKind == 12.0 ? vec3(0.5, 0.21, 0.11) : vec3(0.6, 0.47, 0.24);
              c *= uLight * (0.6 + 0.6 * vSeed);
            } else if (vKind == 10.0) { a = smoothstep(1.0, 0.5, r) * min(1.0, fade * 3.0) * 0.55; c = vec3(0.5, 0.6, 0.62) * uLight;
            } else if (vKind == 0.0 || vKind == 3.0 || vKind == 6.0 || vKind == 7.0) {
              float n = n2(vP * 2.1 + vSeed * 50.0) * 0.65 + n2(vP * 5.3 + vSeed * 90.0) * 0.35;
              a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9) * fade * smoothstep(0.0, 0.06, vAge) * (vKind == 3.0 ? 0.3 : vKind == 0.0 ? 0.42 : 0.5);
              // the top of the puff catches the light
              c = (vKind == 0.0 ? vec3(0.58, 0.38, 0.2) : vKind == 6.0 ? vec3(0.66, 0.46, 0.31) : vKind == 7.0 ? vec3(0.56, 0.53, 0.48) : vec3(0.5, 0.47, 0.44)) * uLight * (0.7 + 0.45 * n + 0.2 * vP.y);
            } else if (vKind == 1.0) { a = smoothstep(1.0, 0.7, r) * min(1.0, fade * 3.0) * 0.9; c = vec3(0.16, 0.006, 0.006) * uLight; }
            else {
              float core = pow(1.0 - r, 2.0); a = core * fade; glow = 1.0;
              c = vKind == 4.0 ? vec3(1.6, 1.3, 0.55) : mix(vec3(2.4, 0.45, 0.06), vec3(5.0, 3.0, 1.2), fade) * (0.7 + 0.3 * sin(vAge * 60.0 + vSeed * 40.0));
            }
            gl_FragColor = vec4(c * a, a * (1.0 - glow));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.name = 'particles';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;

    const mg = quad();
    const seeds = new Float32Array(MOTES * 4);
    for (let i = 0; i < seeds.length; i += 1) seeds[i] = this.rand();
    mg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    mg.instanceCount = MOTES;
    this.motes = new THREE.Mesh(
      mg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uNow: this.uniforms.uNow, uLight: this.uniforms.uLight },
        // a box of motes that wraps round the camera, so it never runs out and never moves with it
        vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uNow; varying vec2 vP; varying float vA;
          void main(){
            const vec3 B = vec3(22.0, 9.0, 22.0);
            vec3 p = aSeed.xyz * B + vec3(0.55, 0.05, 0.3) * uNow + 0.5 * vec3(sin(uNow * 0.5 + aSeed.w * 40.0), sin(uNow * 0.7 + aSeed.x * 30.0), cos(uNow * 0.4 + aSeed.y * 50.0));
            p = mod(p - cameraPosition, B) - B * 0.5; float d = length(p);
            vA = smoothstep(1.0, 2.5, d) * (1.0 - smoothstep(6.0, 11.0, d)) * (0.5 + 0.5 * sin(uNow * (1.0 + aSeed.w) + aSeed.z * 60.0));
            vP = position.xy; vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
            mv.xy += position.xy * (0.004 + 0.006 * aSeed.w); gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `uniform vec3 uLight; varying vec2 vP; varying float vA;
          void main(){ gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * uLight, vA * 0.22 * smoothstep(1.0, 0.0, length(vP)));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.motes.name = 'dust-motes';
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 6;
  }

  spawn(kind: ParticleKind, at: THREE.Vector3, vx: number, vy: number, vz: number, life: number, size: number, growth: number, gravity: number): void {
    const i = this.next;
    this.birth.setXYZW(i, at.x, at.y, at.z, this.uniforms.uNow.value);
    this.launch.setXYZW(i, vx, vy, vz, life);
    this.look.setXYZW(i, size, growth, gravity, KIND[kind]);
    this.dirtyFrom = Math.min(this.dirtyFrom, i);
    this.dirtyTo = Math.max(this.dirtyTo, i);
    this.lastDeath = Math.max(this.lastDeath, this.uniforms.uNow.value + life);
    this.next = (i + 1) % CAPACITY;
    if (this.next === 0) this.wrapped = true;
  }

  /** `light`: how bright the air is; `still`: no drifting motes (reduced motion). */
  update(dt: number, light: number, still: boolean): void {
    this.uniforms.uNow.value += dt;
    this.uniforms.uLight.value.setScalar(light);
    this.mesh.visible = this.uniforms.uNow.value < this.lastDeath;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.wrapped ? CAPACITY : this.next;
    this.motes.visible = !still && light > 0.3;
    if (this.dirtyTo < 0) return;
    for (const a of [this.birth, this.launch, this.look]) {
      a.clearUpdateRanges();
      a.addUpdateRange(this.dirtyFrom * 4, (this.dirtyTo - this.dirtyFrom + 1) * 4);
      a.needsUpdate = true;
    }
    this.dirtyFrom = CAPACITY;
    this.dirtyTo = -1;
  }

  /** Particles still in flight (tests). */
  get alive(): number {
    const now = this.uniforms.uNow.value;
    let n = 0;
    for (let i = 0; i < CAPACITY; i += 1) if (now - this.birth.getW(i) < this.launch.getW(i)) n += 1;
    return n;
  }
}
