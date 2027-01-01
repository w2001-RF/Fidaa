import * as THREE from 'three';
import { clamp } from '../utils/noise';
import { bendNeck, type BeastKind } from './Beast';
import type { CharacterRig, Stance } from './CharacterRig';
import type { Ride } from './Rides';

/** How a person sits each mount, in the animal's own space (m; x left, y up, z to the head). */
type Fit = {
  /** pelvis when seated */
  hips: [number, number, number];
  /** top of the saddle or pack, and how far the animal and its load reach to the side */
  top: number;
  wide: number;
  /** ankle when seated (left side), and where a stirrup takes the foot while mounting */
  foot: [number, number, number];
  stirrup?: [number, number, number];
  /** hands on the reins */
  hand: [number, number, number];
  /** where he stands to get on, along the animal */
  z: number;
  /** how far the animal goes down for its rider */
  kneels: number;
  /** where the rein ends short of the hand; the camel's comes straight from the halter */
  rein: [number, number, number];
  /** time to get on, s */
  time: number;
};

const FIT: Record<'donkey' | 'mule' | 'horse' | 'camel', Fit> = {
  donkey: { hips: [0, 1.29, -0.06], top: 1.17, wide: 0.48, foot: [0.33, 0.6, 0.33], hand: [0.07, 1.3, 0.34], z: 0.3, kneels: 0, rein: [0.08, 1.148, 0.14], time: 1.15 },
  mule: { hips: [0, 1.44, -0.06], top: 1.32, wide: 0.52, foot: [0.35, 0.75, 0.34], hand: [0.07, 1.45, 0.36], z: 0.32, kneels: 0, rein: [0.088, 1.299, 0.16], time: 1.3 },
  horse: { hips: [0, 1.7, -0.03], top: 1.56, wide: 0.42, foot: [0.4, 0.955, 0.0], stirrup: [0.4, 0.955, 0.0], hand: [0.07, 1.78, 0.34], z: 0.05, kneels: 0, rein: [0.099, 1.515, 0.19], time: 1.45 },
  camel: { hips: [0, 2.28, -0.16], top: 2.16, wide: 0.46, foot: [0.13, 1.84, 0.42], hand: [0.1, 2.38, 0.24], z: 0.16, kneels: 1, rein: [0.07, 2.27, 1.86], time: 1.2 },
};

export const isBeast = (kind: string): kind is keyof typeof FIT => kind in FIT;

/**
 * One moment of getting on, for a man on the animal's left: time; pelvis x y z,
 * yaw, tilt; spine; near ankle; off ankle; near hand; off hand; how hard each
 * hand grips (0: the arm hangs); how far each toe points down.
 */
type Key = readonly number[];
const N = 23;

/** The stations of mounting: everything in the animal's space, `floor` being the ground beside it in that space. */
function keys(f: Fit, floor: number): Key[] {
  const [, hy, hz] = f.hips;
  const x = f.wide + 0.3;
  const z = f.z;
  const t = f.top;
  const [fx, fy, fz] = f.foot;
  const [rx, ry, rz] = f.hand;
  const stand = floor + 0.97;
  const sole = floor + 0.06;
  const seated: Key = [1, 0, hy, hz, 0, 0, 0.04, fx, fy, fz, -fx, fy, fz, rx, ry, rz, -rx, ry, rz, 1, 1, 0, 0];
  const s = f.stirrup;
  if (s) {
    return [
      [0, x, stand, z, -1.35, 0, 0.03, x - 0.05, sole, z + 0.1, x + 0.03, sole, z - 0.1, 0.04, t + 0.15, 0.2, 0.1, t + 0.1, -0.25, 0, 0, 0, 0],
      [0.13, x, stand - 0.02, z - 0.02, -1.35, 0, 0.08, x - 0.1, sole + 0.16, z + 0.1, x + 0.06, sole, z - 0.12, 0.04, t + 0.15, 0.2, 0.1, t + 0.1, -0.25, 1, 1, 0.1, 0],
      // the near foot to the stirrup
      [0.28, x + 0.03, stand - 0.05, z - 0.06, -1.4, -0.1, 0.16, s[0], s[1], s[2], x + 0.12, sole, z - 0.14, 0.04, t + 0.15, 0.2, 0.1, t + 0.1, -0.25, 1, 1, 0, 0.1],
      // up, drawn by the arms and pushed by the off foot
      [0.43, x - 0.1, stand + 0.28, 0, -1.3, 0.1, 0.3, s[0], s[1], s[2], x + 0.22, sole + 0.2, -0.24, 0.04, t + 0.15, 0.2, 0.1, t + 0.1, -0.25, 1, 1, 0, 0.7],
      [0.57, s[0] - 0.08, hy - 0.02, 0, -1, 0.25, 0.3, s[0], s[1], s[2], x - 0.05, hy - 0.65, -0.58, 0.04, t + 0.15, 0.2, 0.1, t + 0.1, -0.25, 1, 1, 0, 0.9],
      // the off leg over the croup
      [0.7, 0.19, hy + 0.1, 0.01, -0.55, 0.42, 0.22, s[0], s[1], s[2], 0.02, t + 0.26, -0.72, 0.04, t + 0.15, 0.2, -0.05, t + 0.14, 0.2, 1, 1, 0, 0.9],
      [0.81, 0.04, hy + 0.1, 0, -0.16, 0.24, 0.16, s[0], s[1], s[2], -0.5, t - 0.02, -0.42, 0.04, t + 0.15, 0.21, -0.05, t + 0.14, 0.21, 1, 1, 0, 0.6],
      // down into the saddle
      [0.91, 0, hy - 0.035, hz, 0, 0.02, 0.14, fx, fy, fz, -fx - 0.03, fy + 0.05, fz - 0.06, rx, ry - 0.08, rz - 0.05, -rx, ry - 0.08, rz - 0.05, 1, 1, 0, 0.2],
      seated,
    ];
  }
  // no stirrup: hands on the pack, a spring from both feet, belly to the blanket, a leg swung behind, and round to sit up
  const over = Math.max(hy + 0.12, t + 0.22);
  const back = f.kneels ? -0.62 : -0.56;
  return [
    [0, x, stand, z, -1.35, 0, 0.03, x - 0.02, sole, z + 0.1, x + 0.02, sole, z - 0.1, 0.06, t + 0.04, z + 0.06, 0.08, t + 0.05, z - 0.28, 0, 0, 0, 0],
    [0.15, x, stand - 0.02, z, -1.4, 0, 0.12, x - 0.02, sole, z + 0.1, x + 0.02, sole, z - 0.1, 0.06, t + 0.04, z + 0.06, 0.08, t + 0.05, z - 0.28, 1, 1, 0, 0],
    // the knees give
    [0.28, x + 0.03, stand - 0.2, z, -1.4, 0.15, 0.28, x - 0.02, sole, z + 0.1, x + 0.02, sole, z - 0.1, 0.06, t + 0.04, z + 0.06, 0.08, t + 0.05, z - 0.28, 1, 1, 0.1, 0.1],
    [0.44, f.wide - 0.06, (stand + over) / 2 + 0.06, z - 0.08, -1.25, 0.3, 0.3, x - 0.02, sole + 0.34, z + 0.06, x + 0.1, sole + 0.3, z - 0.3, 0.06, t + 0.04, z + 0.04, 0.02, t + 0.05, z - 0.26, 1, 1, 0.8, 0.8],
    [0.58, 0.24, over, 0.04, -0.9, 0.55, 0.22, f.wide + 0.14, t - 0.5, z + 0.05, f.wide - 0.02, t + 0.06, back + 0.04, 0.05, t + 0.04, z + 0.02, 0, t + 0.05, z - 0.12, 1, 1, 0.6, 0.9],
    [0.7, 0.1, over + 0.02, 0, -0.45, 0.45, 0.2, f.wide + 0.08, t - 0.48, z + 0.08, -0.12, t + 0.2, back, 0.05, t + 0.04, z, -0.05, t + 0.05, z - 0.02, 1, 1, 0.3, 0.9],
    [0.81, 0.03, over, -0.02, -0.12, 0.18, 0.18, f.wide + 0.02, (t - 0.46 + fy) / 2, fz + 0.04, -f.wide - 0.08, t + 0.02, -0.2, 0.05, t + 0.06, z, -0.05, t + 0.06, z, 1, 1, 0.1, 0.6],
    [0.92, 0, hy - 0.03, hz, 0, -0.04, 0.16, fx, fy, fz, -fx - 0.05, fy + 0.08, fz + 0.03, rx, ry - 0.06, rz - 0.04, -rx, ry - 0.06, rz - 0.04, 1, 1, 0, 0.1],
    seated,
  ];
}

/** Smooth curve through the keys: no stop at each of them. */
function along(k: Key[], t: number, out: Float64Array): void {
  let i = 0;
  while (i < k.length - 2 && k[i + 1][0] <= t) i += 1;
  const a = k[i];
  const b = k[i + 1];
  const p = k[i - 1];
  const n = k[i + 2];
  const h = b[0] - a[0];
  const u = clamp((t - a[0]) / h, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  for (let j = 1; j < N; j += 1) {
    const ma = p ? (b[j] - p[j]) / (b[0] - p[0]) : 0;
    const mb = n ? (n[j] - a[j]) / (n[0] - a[0]) : 0;
    out[j] = (2 * u3 - 3 * u2 + 1) * a[j] + (u3 - 2 * u2 + u) * h * ma + (3 * u2 - 2 * u3) * b[j] + (u3 - u2) * h * mb;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const Q = new THREE.Quaternion();
const SEAT = new THREE.Matrix4();
const INV = new THREE.Matrix4();
const ST = new THREE.Matrix4();
const newStance = (): Stance => ({ at: new THREE.Matrix4(), hips: new THREE.Vector3(), yaw: 0, tilt: 0, roll: 0, lean: 0, look: 0, feet: [new THREE.Vector3(), new THREE.Vector3()], toes: [0, 0], out: 0.35, hands: [new THREE.Vector3(), new THREE.Vector3()], grip: [0, 0], weight: 1 });

/**
 * A person getting on, riding and getting off an animal. The riding itself is
 * the game's business and starts and ends at once; this only moves the body:
 * it walks to the animal's side, mounts by inverse kinematics (each hand and
 * foot on its hold), gives with the gait in the saddle, and gets down again.
 */
export class Rider {
  private ride: Ride | null = null;
  /** +1 getting on, 0 in the saddle, -1 getting off */
  private way: -1 | 0 | 1 = 0;
  private walk = 0;
  private walkTime = 0.01;
  private t = 0;
  private side = 1;
  private readonly from = new THREE.Vector3();
  private fromYaw = 0;
  private readonly v = new Float64Array(N);
  private readonly stance = newStance();
  private speed = 0;
  private yaw = 0;
  private surge = 0;
  private turn = 0;
  private bob = 0;
  private bobV = 0;
  private reins: THREE.InstancedMesh | null = null;
  /** pelvis of the rider (world), for the camera */
  readonly at = new THREE.Vector3();

  /** the body is on the animal or on its way on or off */
  get active(): boolean {
    return this.ride !== null;
  }

  /** still getting on, too early for the animal to walk off */
  get settling(): boolean {
    if (!this.ride) return false;
    return (this.way === 1 && (this.t < 0.6 || this.ride.kind === 'camel')) || (this.ride.beast?.down ?? 0) > 0.05;
  }

  /** the animal concerned */
  get kind(): string | null {
    return this.ride?.kind ?? null;
  }

  /** 0 on the ground, 1 in the saddle */
  get progress(): number {
    return this.ride ? this.t : 0;
  }

  get state(): string {
    return !this.ride ? 'off' : this.way > 0 ? 'mounting' : this.way < 0 ? 'dismounting' : 'riding';
  }

  /** Get on from where the player stands. */
  mount(ride: Ride, pos: THREE.Vector3, yaw: number): void {
    if (!isBeast(ride.kind)) return;
    this.clear();
    this.ride = ride;
    this.way = 1;
    this.t = 0;
    this.walk = 0;
    this.from.copy(pos);
    this.fromYaw = yaw;
    this.at.copy(pos).setY(pos.y + 0.98);
    const local = A.copy(pos).applyMatrix4(INV.copy(ride.root.matrixWorld).invert());
    this.side = local.x >= 0 ? 1 : -1;
    const f = FIT[ride.kind];
    this.walkTime = clamp(Math.hypot(local.x - this.side * (f.wide + 0.3), local.z - f.z) / 2.6, 0.12, 0.8);
    this.speed = ride.speed;
    this.yaw = ride.yaw;
  }

  /** Get off, to stand where the player now is. */
  dismount(pos: THREE.Vector3): void {
    if (!this.ride) return;
    const local = A.copy(pos).applyMatrix4(INV.copy(this.ride.root.matrixWorld).invert());
    // not settled yet: back down the way he came
    if (this.way === 0) {
      this.side = local.x >= 0 ? 1 : -1;
      this.t = 1;
    }
    this.way = -1;
    this.walk = 1;
    const f = FIT[this.ride.kind as keyof typeof FIT];
    this.walkTime = clamp(Math.hypot(local.x - this.side * (f.wide + 0.3), local.z - f.z) / 2.6, 0.12, 0.6);
  }

  /** Off at once: death, a load, a teleport. */
  clear(rig?: CharacterRig): void {
    if (this.ride?.beast) this.ride.beast.kneel = this.ride.beast.wantLook = 0;
    this.ride = null;
    this.way = 0;
    this.reins?.removeFromParent();
    if (rig) rig.root.rotation.set(0, rig.root.rotation.y, 0);
  }

  /**
   * Move the body on. `pos`, `yaw`: where the player stands once off.
   * `hurry`: the player already wants to go. True while the pose is the rider's.
   */
  update(dt: number, rig: CharacterRig, pos: THREE.Vector3, yaw: number, hurry: boolean, flinch: number): boolean {
    const r = this.ride;
    if (!r || !r.beast) return false;
    const f = FIT[r.kind as keyof typeof FIT];
    const pose = r.beast.pose;
    const kind = r.kind as BeastKind;
    const rate = dt * (hurry ? 1.8 : 1);
    // ---- where in the sequence
    if (this.way === 1) {
      if (this.walk < 1) this.walk = Math.min(1, this.walk + rate / this.walkTime);
      r.beast.kneel = f.kneels && this.t < 1 ? 1 : 0;
      if (this.walk >= 1 && r.beast.down >= f.kneels * 0.98) this.t = Math.min(1, this.t + rate / f.time);
      if (this.t >= 1) this.way = 0;
    } else if (this.way === -1) {
      r.beast.kneel = f.kneels;
      if (r.beast.down >= f.kneels * 0.98) this.t = Math.max(0, this.t - (rate * 1.25) / f.time);
      if (this.t <= 0) this.walk -= rate / this.walkTime;
      if (this.walk <= 0) {
        this.clear(rig);
        return false;
      }
    }
    r.beast.wantLook = this.way !== 0 ? this.side * (1 - this.t) : 0;
    if (this.way === 0) r.beast.kneel = 0;
    // ---- what the ride does to him
    const k = 1 - Math.exp(-dt * 5);
    if (dt > 0) {
      this.surge += (clamp((r.speed - this.speed) / dt, -6, 6) - this.surge) * k;
      const d = Math.atan2(Math.sin(r.yaw - this.yaw), Math.cos(r.yaw - this.yaw));
      this.turn += (clamp(d / dt, -2.5, 2.5) - this.turn) * k;
    }
    this.speed = r.speed;
    this.yaw = r.yaw;
    // the seat gives: a damped spring between the animal's back and the weight on it
    const a = 190 * (pose.lift - this.bob) - 17 * this.bobV;
    this.bobV += a * Math.min(dt, 0.05);
    this.bob += this.bobV * Math.min(dt, 0.05);
    if (Math.abs(this.bob - pose.lift) > 0.3) this.bob = pose.lift;
    const give = clamp(this.bob - pose.lift, -0.03, 0.05);

    r.root.updateMatrixWorld(true);
    const body = SEAT.makeRotationX(pose.pitch).setPosition(0, pose.lift, pose.shift).premultiply(r.root.matrixWorld);
    const floor = -pose.lift;
    along(keys(f, floor), this.t, this.v);
    const v = this.v;
    const s = this.side;
    const st = this.stance;
    const near = s > 0 ? 0 : 1;
    const far = 1 - near;
    st.hips.set(v[1] * s, v[2], v[3]);
    st.yaw = v[4] * s;
    st.tilt = v[5];
    st.lean = v[6];
    st.roll = 0;
    st.look = 0;
    st.feet[near].set(v[7] * s, v[8], v[9]);
    st.feet[far].set(v[10] * s, v[11], v[12]);
    st.hands[near].set(v[13] * s, v[14], v[15]);
    st.hands[far].set(v[16] * s, v[17], v[18]);
    st.grip[near] = clamp(v[19], 0, 1);
    st.grip[far] = clamp(v[20], 0, 1);
    st.toes[near] = clamp(v[21], 0, 1.1);
    st.toes[far] = clamp(v[22], 0, 1.1);
    if (!f.stirrup) for (const i of [0, 1]) st.toes[i] += 0.3 * clamp((this.t - 0.9) / 0.1, 0, 1);
    const sit = clamp((this.t - 0.9) / 0.1, 0, 1);
    st.out = (r.kind === 'camel' ? 0.9 : f.stirrup ? 0.45 : 0.35) * sit + 0.2;
    if (sit > 0) {
      const fast = clamp((Math.abs(r.speed) - 5) / 6, 0, 1);
      const moving = clamp(Math.abs(r.speed) / 2, 0, 1);
      // he stays upright on a slope and while the animal rocks
      B.set(0, 0, 1).transformDirection(body);
      const nose = Math.asin(clamp(B.y, -1, 1));
      st.hips.y += sit * (give + (f.stirrup ? 0.06 * fast : 0.02 * fast));
      st.hips.z -= sit * 0.04 * fast;
      st.tilt += sit * (nose * 0.55 + (f.stirrup ? 0.28 : 0.1) * fast);
      st.lean += sit * (nose * 0.35 + (f.stirrup ? 0.5 : 0.18) * fast - this.surge * 0.035 - give * 1.5 + 0.02 * Math.sin(r.phase * Math.PI * 4) * moving);
      st.roll += sit * clamp(this.turn * Math.abs(r.speed) * 0.022, -0.22, 0.22);
      st.look = sit * clamp(this.turn * 0.3, -0.6, 0.6);
      // the hands go with the head's nod, and to the side he steers
      const nod = pose.neck[0];
      for (const h of st.hands) {
        h.z += sit * clamp(nod * 0.16 + fast * 0.05, -0.08, 0.14);
        h.y -= sit * clamp(nod * 0.06, -0.04, 0.06);
        h.x += sit * clamp(this.turn * 0.05, -0.09, 0.09);
      }
    }
    st.weight = clamp(this.t / 0.1, 0, 1);
    st.at.copy(body);

    // ---- the body's own place: under his pelvis, turned as he is
    const root = rig.root;
    if (this.walk < 1) {
      // on foot between where he stood and the animal's side, turning to it
      const e = this.walk * this.walk * (3 - 2 * this.walk);
      const beside = A.set(st.hips.x, floor, st.hips.z).applyMatrix4(body);
      const start = this.way === 1 ? this.from : pos;
      const yaw0 = this.way === 1 ? this.fromYaw : yaw;
      root.position.copy(start).lerp(beside, e);
      const to = r.yaw + st.yaw;
      const turn = Math.atan2(Math.sin(to - yaw0), Math.cos(to - yaw0));
      root.rotation.set(0, yaw0 + turn * e, 0);
      const speed = (start.distanceTo(beside) / this.walkTime) * 6 * this.walk * (1 - this.walk) * 0.9;
      rig.pose({ dt, speed: Math.min(speed, 3.2), crouch: 0, aim: 0, melee: -1, flinch, dead: 0, sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: 0 });
      this.at.copy(root.position).setY(root.position.y + 0.98);
      this.hold(r, rig, kind, f, false);
      return true;
    }
    Q.setFromRotationMatrix(body);
    root.quaternion.copy(Q).multiply(Q.setFromAxisAngle(UP, st.yaw));
    this.at.copy(st.hips).applyMatrix4(body);
    root.position.set(0, -0.98, 0).applyQuaternion(root.quaternion).add(this.at);
    rig.pose({ dt, speed: 0, crouch: 0, aim: 0, melee: -1, flinch, dead: 0, sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: 0 });
    rig.place(st);
    this.hold(r, rig, kind, f, this.t > 0.9);
    return true;
  }

  /** The reins, from the animal to his hands. */
  private hold(r: Ride, rig: CharacterRig, kind: BeastKind, f: Fit, held: boolean): void {
    if (!held) {
      if (this.reins) this.reins.visible = false;
      return;
    }
    if (!this.reins) {
      const g = new THREE.CylinderGeometry(0.0055, 0.0055, 1, 5, 1, true).translate(0, 0.5, 0);
      this.reins = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: '#4a2818', roughness: 0.75 }), 2);
      this.reins.frustumCulled = false;
      this.reins.castShadow = false;
    }
    const reins = this.reins;
    if (reins.parent !== r.root) r.root.add(reins);
    reins.visible = true;
    const pose = (r.beast as NonNullable<Ride['beast']>).pose;
    const inv = INV.copy(r.root.matrixWorld).invert();
    for (const i of [0, 1]) {
      const s = i ? -1 : 1;
      const from = A.set(f.rein[0] * s, f.rein[1], f.rein[2]);
      bendNeck(kind, from, pose);
      from.applyMatrix4(ST.makeRotationX(pose.pitch).setPosition(0, pose.lift, pose.shift));
      const to = rig.palm(i as 0 | 1, B).applyMatrix4(inv).sub(from);
      const len = to.length();
      Q.setFromUnitVectors(UP, to.normalize());
      reins.setMatrixAt(i, ST.compose(from, Q, to.set(1, len, 1)));
    }
    reins.instanceMatrix.needsUpdate = true;
  }
}
