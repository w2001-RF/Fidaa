import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import type { Collider } from '../world/Collision';
import type { Surface } from '../world/Surfaces';

const HOLES = 120;
const CASES = 28;
const rand = createSeededRandom(7719);

/** Fresh material showing round a hole, and the size of the chipped patch (m). */
const WOUND: Partial<Record<Surface, [string, number]>> = {
  plaster: ['#d9b48a', 0.075], stone: ['#b9b2a4', 0.05], wood: ['#c79a62', 0.035], metal: ['#c9ccd0', 0.022], clay: ['#c8744a', 0.045], cloth: ['#2b211a', 0.016], sand: ['#b79a6c', 0.04],
};

type Case = { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: number; floor: number; age: number; rings: number };

/** What a shot leaves behind: holes in walls and brass on the ground. Two draw calls at most, and nothing when nobody has fired. */
export class Marks {
  readonly group = new THREE.Group();
  /** a case strikes the ground */
  onRing: ((at: THREE.Vector3) => void) | null = null;
  private readonly holes: THREE.InstancedMesh;
  private readonly on: (Collider | null)[] = new Array<Collider | null>(HOLES).fill(null);
  private next = 0;
  private made = 0;
  private readonly brass: THREE.InstancedMesh;
  private readonly cases: Case[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private sweep = 0;

  constructor() {
    this.group.name = 'marks';
    const mat = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    mat.defines = { ...mat.defines, USE_UV: '' };
    mat.onBeforeCompile = (s) => {
      // drawn, not painted: a dark core, a broken rim of fresh material, a few cracks
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nflat varying float vSeed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = fract(sin(float(gl_InstanceID) * 78.233) * 43758.5453);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nflat varying float vSeed;')
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
          vec2 hp = vUv * 2.0 - 1.0; float ha = atan(hp.y, hp.x), hr = length(hp);
          float rag = 0.62 + 0.14 * sin(ha * 5.0 + vSeed * 40.0) + 0.1 * sin(ha * 11.0 + vSeed * 90.0) + 0.06 * sin(ha * 23.0 + vSeed * 20.0);
          float core = smoothstep(0.3, 0.2, hr);
          float crack = smoothstep(0.05, 0.0, abs(sin(ha * 2.5 + vSeed * 20.0 + hr * 2.0))) * smoothstep(1.0, 0.45, hr);
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.75 + 0.35 * smoothstep(0.25, rag, hr)), vec3(0.012), max(core, crack * 0.7));
          diffuseColor.a = max(smoothstep(rag, rag - 0.1, hr), crack * 0.6);`);
    };
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, HOLES);
    this.holes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.holes.setColorAt(0, this.c.set('#fff'));
    this.holes.receiveShadow = true;
    this.holes.renderOrder = 1;
    const shell = new THREE.CylinderGeometry(0.095, 0.11, 1, 7);
    this.brass = new THREE.InstancedMesh(shell, new THREE.MeshStandardMaterial({ color: '#c79a3e', metalness: 0.9, roughness: 0.32 }), CASES);
    this.brass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (const mesh of [this.holes, this.brass]) {
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  /** A hole where a bullet went in or out. Only flat faces keep one: on a round trunk it would stick out. */
  hole(at: THREE.Vector3, normal: THREE.Vector3, surface: Surface, on: Collider | null, energy: number): void {
    const wound = WOUND[surface];
    if (!wound || !on || on.kind !== 'box' || on.prop) return;
    const size = wound[1] * 2 * (0.75 + rand() * 0.5) * Math.sqrt(Math.max(0.25, Math.min(1.2, energy)));
    this.q.setFromUnitVectors(this.v.set(0, 0, 1), normal);
    const i = this.next;
    this.holes.setMatrixAt(i, this.m.compose(this.v.copy(at).addScaledVector(normal, 0.012), this.q, this.s.setScalar(size)));
    this.holes.setColorAt(i, this.c.set(wound[0]).multiplyScalar(0.85 + rand() * 0.25));
    this.on[i] = on;
    this.next = (i + 1) % HOLES;
    this.made = Math.max(this.made, i + 1);
    this.holes.count = this.made;
    this.holes.visible = true;
    this.holes.instanceMatrix.needsUpdate = true;
    if (this.holes.instanceColor) this.holes.instanceColor.needsUpdate = true;
  }

  /** An empty case thrown clear of the gun: `side` is the way it goes, `length` its size. */
  eject(at: THREE.Vector3, side: THREE.Vector3, length: number, floor: number): void {
    if (this.cases.length >= CASES) this.cases.shift();
    this.cases.push({
      p: at.clone(),
      v: side.clone().multiplyScalar(1.5 + rand() * 0.8).add(this.v.set((rand() - 0.5) * 0.5, 1.5 + rand() * 0.7, (rand() - 0.5) * 0.5)),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 6, rand() * 6, rand() * 6)),
      w: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(40),
      s: length, floor, age: 0, rings: 0,
    });
  }

  update(dt: number): void {
    // the crate that carried a hole may be gone
    this.sweep = (this.sweep + 1) % 20;
    if (this.sweep === 0 && this.made) {
      let gone = false;
      this.on.forEach((c, i) => {
        if (!c || c.enabled) return;
        this.holes.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        this.on[i] = null;
        gone = true;
      });
      if (gone) this.holes.instanceMatrix.needsUpdate = true;
    }
    while (this.cases.length && this.cases[0].age > 20) this.cases.shift();
    this.brass.visible = this.cases.length > 0;
    this.brass.count = this.cases.length;
    if (!this.cases.length) return;
    this.cases.forEach((c, i) => {
      c.age += dt;
      const lies = c.floor + c.s * 0.11;
      if (c.w.lengthSq() > 0) {
        c.v.y -= 9.8 * dt;
        c.p.addScaledVector(c.v, dt);
        const turn = c.w.length();
        c.q.premultiply(this.q.setFromAxisAngle(this.v.copy(c.w).divideScalar(turn), turn * dt));
        if (c.p.y < lies && c.v.y < 0) {
          c.p.y = lies;
          if (c.rings < 2) this.onRing?.(c.p);
          c.rings += 1;
          if (-c.v.y < 0.7) {
            // comes to rest on its side
            c.w.set(0, 0, 0);
            this.v.set(0, 1, 0).applyQuaternion(c.q).setY(0);
            if (this.v.lengthSq() < 1e-4) this.v.set(1, 0, 0);
            c.q.setFromUnitVectors(this.s.set(0, 1, 0), this.v.normalize());
          } else {
            c.v.y *= -0.38;
            c.v.x *= 0.55;
            c.v.z *= 0.55;
            c.w.multiplyScalar(0.6);
          }
        }
      }
      this.brass.setMatrixAt(i, this.m.compose(c.p, c.q, this.s.setScalar(c.s)));
    });
    this.brass.instanceMatrix.needsUpdate = true;
  }

  get count(): { holes: number; cases: number } {
    return { holes: this.on.filter(Boolean).length, cases: this.cases.length };
  }
}
