import * as THREE from 'three';
import { Verlet, wind } from '../systems/Verlet';
import { CHEST, FOOT_L, FOOT_R, HIPS, NECK, REST, SHIN_L, SHIN_R, THIGH_L, THIGH_R, type Drape } from './CharacterBody';

const STEP = 1 / 60;
/** the fastest the cloth is dragged through the air (m/s) */
const AIR = 4;

/**
 * Robes, cloaks, scarf and turban ends of one person: a coarse sheet of Verlet
 * points per drape, tied along and across, swung by the body and the wind and
 * pushed out by the legs, the back and the ground. Each link drives a bone, so
 * the fine cloth is skinned to it on the graphics card and casts its shadow.
 */
export class Garments {
  /** bones of every drape, in the order CharacterBody numbers them; they live in world space, outside the scene */
  readonly bones: THREE.Bone[] = [];
  readonly inverses: THREE.Matrix4[] = [];
  private readonly sim: Verlet;
  private readonly parts: { d: Drape; at: number }[] = [];
  private lag = 0;
  private time = 0;
  private placed = false;
  private readonly was = new THREE.Vector3();
  private readonly air = new Float32Array(3);

  constructor(readonly drapes: Drape[], private readonly body: THREE.Bone[]) {
    let n = 0;
    for (const d of drapes) {
      this.parts.push({ d, at: n });
      n += d.points.length;
      for (let c = 0; c < d.chains; c += 1) {
        for (let s = 0; s < d.segments; s += 1) {
          const bone = new THREE.Bone();
          bone.name = `drape${this.bones.length}`;
          bone.matrixAutoUpdate = false;
          const p = d.points[c * (d.segments + 1) + s];
          bone.matrixWorld.setPosition(p);
          this.bones.push(bone);
          this.inverses.push(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
        }
      }
    }
    this.sim = new Verlet(n);
    this.stiff = new Float32Array(n * 3);
    for (const { d, at } of this.parts) {
      const row = d.segments + 1;
      d.points.forEach((p, i) => {
        this.sim.place(at + i, p.x, p.y, p.z);
        if (i % row === 0) this.sim.free[at + i] = 0;
      });
      for (let c = 0; c < d.chains; c += 1) {
        for (let k = 1; k < row; k += 1) {
          const i = at + c * row + k;
          this.sim.link(i - 1, i);
          if (d.chains > 1 && (d.closed || c < d.chains - 1)) this.sim.link(i, at + ((c + 1) % d.chains) * row + k);
        }
      }
    }
  }

  /** Forget the motion: the cloth hangs at rest again the next time it is stepped. */
  reset(): void {
    this.placed = false;
  }

  /** Points as they hang now (tests). */
  get points(): Float32Array {
    return this.sim.pos;
  }

  step(dt: number, ground: number): void {
    if (!this.parts.length) return;
    const { pos, prev } = this.sim;
    // where the body would carry each point if the cloth were stiff
    for (const { d, at } of this.parts) {
      const m = this.body[d.pin].matrixWorld;
      const o = REST[d.pin];
      d.points.forEach((p, i) => W.subVectors(p, o).applyMatrix4(m).toArray(this.stiff, (at + i) * 3));
    }
    V.setFromMatrixPosition(this.body[HIPS].matrixWorld);
    if (this.placed) this.sim.carry(0, this.sim.count, V.x - this.was.x, V.y - this.was.y, V.z - this.was.z, AIR * dt);
    this.was.copy(V);
    // moved or spun round faster than cloth can follow: it was put there
    let jump = this.placed ? 0 : Infinity;
    for (let o = 0; o < pos.length && this.placed; o += 3) jump = Math.max(jump, Math.hypot(this.stiff[o] - pos[o], this.stiff[o + 1] - pos[o + 1], this.stiff[o + 2] - pos[o + 2]));
    if (jump > 0.65) {
      pos.set(this.stiff);
      prev.set(this.stiff);
      this.placed = true;
      this.lag = 0;
    }
    this.lag = Math.min(this.lag + dt, STEP * 3);
    if (this.lag >= STEP) this.capsules();
    while (this.lag >= STEP) {
      this.lag -= STEP;
      this.time += STEP;
      for (let i = 0; i < this.sim.count; i += 1) if (!this.sim.free[i]) pos.set([this.stiff[i * 3], this.stiff[i * 3 + 1], this.stiff[i * 3 + 2]], i * 3);
      wind(pos[0], pos[2], this.time, this.air);
      const [wx, wy, wz] = this.air;
      const { stiff } = this;
      this.sim.integrate(STEP, 0.06, (i, out) => {
        const o = i * 3;
        // weight, drag against the wind, and the cloth's own will to keep its cut
        out[0] = (wx * 0.3 - (pos[o] - prev[o]) / STEP) * 1.1 + (stiff[o] - pos[o]) * 38;
        out[1] = wy * 0.5 - 9.8 + (stiff[o + 1] - pos[o + 1]) * 38;
        out[2] = (wz * 0.3 - (pos[o + 2] - prev[o + 2]) / STEP) * 1.1 + (stiff[o + 2] - pos[o + 2]) * 38;
      });
      this.sim.satisfy(3);
      this.collide(ground);
    }
    this.drive();
  }
  private readonly stiff: Float32Array;
  private readonly caps = Array.from({ length: 5 }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0 }));

  private capsules(): void {
    const set = (i: number, a: number, b: number, r: number) => {
      this.caps[i].a.setFromMatrixPosition(this.body[a].matrixWorld);
      this.caps[i].b.setFromMatrixPosition(this.body[b].matrixWorld);
      this.caps[i].r = r;
    };
    set(0, THIGH_L, SHIN_L, 0.088);
    set(1, THIGH_R, SHIN_R, 0.088);
    set(2, SHIN_L, FOOT_L, 0.062);
    set(3, SHIN_R, FOOT_R, 0.062);
    set(4, HIPS, NECK, 0.14);
  }

  private collide(ground: number): void {
    const { pos, free } = this.sim;
    for (const { d, at } of this.parts) {
      const from = d.pin === HIPS ? 0 : d.pin === CHEST ? 0 : 4;
      const to = d.pin === HIPS ? 4 : 5;
      for (let i = at; i < at + d.points.length; i += 1) {
        if (!free[i]) continue;
        const o = i * 3;
        for (let c = from; c < to; c += 1) {
          const { a, b, r } = this.caps[c];
          const bx = b.x - a.x;
          const by = b.y - a.y;
          const bz = b.z - a.z;
          const t = THREE.MathUtils.clamp(((pos[o] - a.x) * bx + (pos[o + 1] - a.y) * by + (pos[o + 2] - a.z) * bz) / (bx * bx + by * by + bz * bz || 1), 0, 1);
          const x = pos[o] - a.x - bx * t;
          const y = pos[o + 1] - a.y - by * t;
          const z = pos[o + 2] - a.z - bz * t;
          const l = Math.hypot(x, y, z) || 1e-4;
          const need = r + d.margin;
          if (l >= need) continue;
          pos[o] += (x / l) * (need - l);
          pos[o + 1] += (y / l) * (need - l);
          pos[o + 2] += (z / l) * (need - l);
        }
        if (pos[o + 1] < ground + 0.02) pos[o + 1] = ground + 0.02;
      }
    }
  }

  /** Turn each link's bone from the way it hangs at rest to the way it hangs now. */
  private drive(): void {
    const { pos } = this.sim;
    let k = 0;
    for (const { d, at } of this.parts) {
      const row = d.segments + 1;
      this.body[d.pin].matrixWorld.decompose(V, Q, S);
      for (let c = 0; c < d.chains; c += 1) {
        for (let s = 0; s < d.segments; s += 1) {
          const i = c * row + s;
          const o = (at + i) * 3;
          A.fromArray(pos, o);
          B.fromArray(pos, o + 3).sub(A).normalize();
          W.subVectors(d.points[i + 1], d.points[i]).normalize().applyQuaternion(Q);
          R.setFromUnitVectors(W, B).multiply(Q);
          this.bones[k].matrixWorld.compose(A, R, S.setScalar(1));
          k += 1;
        }
      }
    }
  }
}
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
const W = new THREE.Vector3();
const Q = new THREE.Quaternion();
const R = new THREE.Quaternion();
