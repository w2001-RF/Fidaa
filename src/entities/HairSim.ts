import * as THREE from 'three';
import { Verlet, wind } from '../systems/Verlet';

/** Mane and tail of one animal, in its own space. */
export type HairSpec = {
  /** crest of the neck: from the withers to the poll, and the neck's radius there */
  mane?: { from: THREE.Vector3; to: THREE.Vector3; r: number; length: number };
  tail: { at: THREE.Vector3; length: number };
  /** the barrel of the body the tail falls against: half length and radius, at height y */
  body: { y: number; half: number; r: number };
  color: string;
};

const STEP = 1 / 60;
const NODES = 6;
type Animal = { root: THREE.Object3D; spec: HairSpec; bend: (p: THREE.Vector3) => THREE.Vector3; first: number; n: number; rest: THREE.Vector3[]; width: number[] };

/**
 * Horsehair: locks of hair as chains of Verlet points rooted in the hide,
 * swung by the animal's movement, the wind and gravity, and kept out of its
 * neck and body. Every lock is a tapering ribbon; all animals share one mesh.
 */
export class HairSim {
  readonly mesh: THREE.Mesh;
  private readonly animals: Animal[] = [];
  private readonly sim: Verlet;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly w = new THREE.Vector3();
  private readonly inv = new THREE.Matrix4();
  private readonly neckA = new THREE.Vector3();
  private readonly neckB = new THREE.Vector3();
  private readonly air = new Float32Array(3);
  private lag = 0;
  private time = 0;

  /** `bend` moves a point of the resting animal with its neck and body */
  constructor(list: { root: THREE.Object3D; spec: HairSpec; bend?: (p: THREE.Vector3) => THREE.Vector3 }[]) {
    let total = 0;
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const colors: number[] = [];
    const index: number[] = [];
    for (const { root, spec, bend = (p: THREE.Vector3) => p } of list) {
      const rest: THREE.Vector3[] = [];
      const width: number[] = [];
      const lock = (at: THREE.Vector3, dir: THREE.Vector3, len: number, w: number) => {
        const c = new THREE.Color(spec.color).multiplyScalar(0.75 + rnd() * 0.6);
        const v0 = (total + rest.length) * 2;
        for (let k = 0; k < NODES; k += 1) {
          rest.push(at.clone().addScaledVector(dir, (k / (NODES - 1)) * len));
          width.push(w * (1 - 0.8 * (k / (NODES - 1)) ** 2));
          colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
          if (k < NODES - 1) {
            const o = v0 + k * 2;
            index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
          }
        }
      };
      const m = spec.mane;
      if (m) {
        const count = 46;
        for (let i = 0; i < count; i += 1) {
          const at = m.from.clone().lerp(m.to, i / (count - 1));
          const side = i % 3 === 0 ? -1 : 1; // most of it falls to the right
          at.x += side * 0.012;
          lock(at, new THREE.Vector3(side * (0.8 + rnd() * 0.4), 0.45, -0.35).normalize(), m.length * (0.65 + rnd() * 0.5), 0.016 + rnd() * 0.009);
        }
      }
      if (m) {
        // the forelock falls between the ears
        for (let i = 0; i < 6; i += 1) lock(m.to.clone().add(this.w.set((i - 2.5) * 0.012, 0.02, 0.05)), new THREE.Vector3((i - 2.5) * 0.12, 0.25, 0.95).normalize(), m.length * (0.75 + rnd() * 0.3), 0.02);
      }
      for (let i = 0; i < 14; i += 1) {
        const a = (i / 14) * Math.PI * 2;
        lock(spec.tail.at.clone().add(this.w.set(Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0)), new THREE.Vector3(Math.cos(a) * 0.12, -0.75, -0.65).normalize(), spec.tail.length * (0.75 + rnd() * 0.3), 0.022);
      }
      this.animals.push({ root, spec, bend, first: total, n: rest.length, rest, width });
      total += rest.length;
    }
    this.sim = new Verlet(total);
    for (const a of this.animals) {
      a.root.updateMatrixWorld(true);
      this.toRest(a);
      for (let i = 0; i < a.n; i += 1) {
        if (i % NODES === 0) this.sim.free[a.first + i] = 0;
        else this.sim.link(a.first + i - 1, a.first + i);
      }
    }
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(total * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.normal = new THREE.BufferAttribute(new Float32Array(total * 6), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
    this.mesh.name = 'horsehair';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    for (let k = 0; k < 60; k += 1) this.step();
    this.write();
  }

  private toRest(a: Animal): void {
    a.rest.forEach((r, i) => {
      a.bend(this.w.copy(r)).applyMatrix4(a.root.matrixWorld);
      this.sim.place(a.first + i, this.w.x, this.w.y, this.w.z);
    });
  }

  update(dt: number, camera: THREE.Vector3): void {
    this.mesh.visible = this.animals.some((a) => a.root.position.distanceToSquared(camera) < 130 * 130);
    if (!this.mesh.visible || dt <= 0) return;
    this.lag = Math.min(this.lag + dt, STEP * 3);
    if (this.lag < STEP) return;
    for (const a of this.animals) {
      a.root.updateMatrixWorld(true);
      // moved further than anything gallops in a frame: it was put there
      const o = a.first * 3;
      a.bend(this.w.copy(a.rest[0])).applyMatrix4(a.root.matrixWorld);
      if (Math.hypot(this.w.x - this.sim.pos[o], this.w.y - this.sim.pos[o + 1], this.w.z - this.sim.pos[o + 2]) > 2.5) this.toRest(a);
    }
    while (this.lag >= STEP) {
      this.lag -= STEP;
      this.step();
    }
    this.write();
  }

  private step(): void {
    this.time += STEP;
    const { pos, prev } = this.sim;
    for (const a of this.animals) {
      for (let i = 0; i < a.n; i += NODES) {
        a.bend(this.w.copy(a.rest[i])).applyMatrix4(a.root.matrixWorld);
        this.w.toArray(pos, (a.first + i) * 3);
      }
    }
    const p0 = this.animals[0]?.root.position;
    wind(p0?.x ?? 0, p0?.z ?? 0, this.time, this.air);
    const [wx, wy, wz] = this.air;
    this.sim.integrate(STEP, 0.05, (i, out) => {
      const o = i * 3;
      out[0] = (wx - (pos[o] - prev[o]) / STEP) * 0.7;
      out[1] = wy * 0.7 - 9.8;
      out[2] = (wz - (pos[o + 2] - prev[o + 2]) / STEP) * 0.7;
    });
    this.sim.satisfy(4);
    for (const a of this.animals) this.collide(a);
  }

  /** Push the hair out of the neck (a capsule along the crest) and the barrel, in the animal's own space. */
  private collide(a: Animal): void {
    const { pos } = this.sim;
    this.inv.copy(a.root.matrixWorld).invert();
    const { body } = a.spec;
    const m = a.spec.mane;
    const mane = m && { r: m.r, from: a.bend(this.neckA.copy(m.from)), to: a.bend(this.neckB.copy(m.to)) };
    for (let i = 0; i < a.n; i += 1) {
      if (i % NODES === 0) continue;
      const o = (a.first + i) * 3;
      const p = this.w.fromArray(pos, o).applyMatrix4(this.inv);
      let hit = false;
      const out = (cx: number, cy: number, cz: number, r: number) => {
        const d = Math.hypot(p.x - cx, p.y - cy, p.z - cz) || 1e-4;
        if (d >= r) return;
        p.set(cx + ((p.x - cx) / d) * r, cy + ((p.y - cy) / d) * r, cz + ((p.z - cz) / d) * r);
        hit = true;
      };
      const bz = THREE.MathUtils.clamp(p.z, -body.half, body.half);
      out(0, body.y, bz, body.r + 0.015);
      if (mane) {
        // the neck's axis lies one radius under the crest
        const dy = mane.to.y - mane.from.y;
        const dz = mane.to.z - mane.from.z;
        const l = Math.hypot(dy, dz) || 1;
        const ay = mane.from.y - (dz / l) * mane.r;
        const az = mane.from.z + (dy / l) * mane.r;
        const t = THREE.MathUtils.clamp(((p.y - ay) * dy + (p.z - az) * dz) / (l * l), 0, 1);
        out(0, ay + dy * t, az + dz * t, mane.r + 0.008);
      }
      if (hit) p.applyMatrix4(a.root.matrixWorld).toArray(pos, o);
    }
  }

  private write(): void {
    const { pos } = this.sim;
    const P = this.position.array;
    const N = this.normal.array;
    const t = new THREE.Vector3();
    const side = new THREE.Vector3();
    const n = new THREE.Vector3();
    const e = new THREE.Vector3();
    for (const a of this.animals) {
      const m = a.root.matrixWorld.elements;
      for (let i = 0; i < a.n; i += 1) {
        const o = (a.first + i) * 3;
        const k = i % NODES;
        const u = o - (k > 0 ? 3 : 0);
        const v = o + (k < NODES - 1 ? 3 : 0);
        t.set(pos[v] - pos[u], pos[v + 1] - pos[u + 1], pos[v + 2] - pos[u + 2]).normalize();
        // mane ribbons lie along the neck, tail ribbons across the body
        const isTail = i >= a.n - 14 * NODES;
        e.set(m[isTail ? 0 : 8], m[isTail ? 1 : 9], m[isTail ? 2 : 10]);
        n.crossVectors(e, t).normalize();
        side.crossVectors(t, n).multiplyScalar(a.width[i]);
        const w = (a.first + i) * 6;
        for (let s = 0; s < 2; s += 1) {
          const f = s ? 1 : -1;
          P[w + s * 3] = pos[o] + side.x * f;
          P[w + s * 3 + 1] = pos[o + 1] + side.y * f;
          P[w + s * 3 + 2] = pos[o + 2] + side.z * f;
          n.toArray(N, w + s * 3);
        }
      }
    }
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }
}
