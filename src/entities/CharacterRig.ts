import * as THREE from 'three';
import { clamp } from '../utils/noise';
import { arm, detailArm, type ArmKind } from '../assets/Arms';
import { hideMaterial } from '../assets/Hide';
import {
  BONE_DEFS, CHEST, EYE_L, EYE_R, FARM_L, FARM_R, FOOT_L, FOOT_R, HAND_R, HAT, HEAD, HIPS, JAW, LID_L, LID_R, NECK, REST, ROOT, SHIN_L, SHIN_R, SPINE, THIGH_L, THIGH_R, UARM_L, UARM_R,
  buildBody, drapesOf, looseHat, variantCount, type Outfit,
} from './CharacterBody';
import { Garments } from './Garments';
import { legAngles } from './IK';

export type { Outfit } from './CharacterBody';

/** thigh and shin, m */
const LEG = 0.44;
const DOWN = new THREE.Vector3(0, -1, 0);
const V1 = new THREE.Vector3();
const V2 = new THREE.Vector3();
const V3 = new THREE.Vector3();
const V4 = new THREE.Vector3();
const Q1 = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const Q3 = new THREE.Quaternion();
const M = new THREE.Matrix4();
const M2 = new THREE.Matrix4();

export type PoseInput = {
  dt: number;
  speed: number;
  crouch: number;
  aim: number;
  melee: number; // -1 none, 0..1 progress
  flinch: number;
  dead: number; // 0..1 fall progress
  sitting: boolean;
  lookPitch: number;
  talk: number;
  reload: number; // -1 none, 0..1
  interact: number; // 0..1 working with hands
};

/** Bodies are shared by everyone in the same clothes: outfit, variant and level of detail. */
const bodies = new Map<string, THREE.BufferGeometry>();
export type Detail = 0 | 1 | 2;
function body(outfit: Outfit, variant: number, level: Detail): THREE.BufferGeometry {
  const key = `${outfit}:${variant}:${level}`;
  let g = bodies.get(key);
  if (!g) bodies.set(key, (g = buildBody(outfit, variant, level)));
  return g;
}
let born = 0;

/**
 * A sculpted person: one SkinnedMesh (one draw call) whose limbs bend smoothly
 * at the joints, animated procedurally. Close up it has a full face that
 * blinks, talks and looks about, fingers, and simulated clothes (Garments);
 * two lighter bodies take over with distance.
 */
export class CharacterRig {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly bones: THREE.Bone[] = [];
  readonly material: THREE.MeshStandardMaterial;
  /** Current long gun / sidearm mesh (one shown at a time). */
  rifle: THREE.Object3D | null;
  private readonly guns = new Map<string, THREE.Object3D>();
  readonly blade: THREE.Mesh | null;
  private phase = 0;
  private readonly restHipsY: number;
  private rifleInHands = false;
  private bladeInHand = false;
  readonly variant: number;
  readonly garments: Garments;
  level: Detail = 1;
  /** what the eyes and head turn to (world), within the neck's limits; null: straight ahead */
  gaze: THREE.Vector3 | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private life: number;
  private dead = 0;
  /** a foot struck the ground at a run in the last pose */
  stepped = false;
  private breathT = 0;
  private hat: { at: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; still: boolean } | null = null;

  constructor(readonly outfit: Outfit, opts: { rifle?: boolean; pistol?: boolean; variant?: number } = {}) {
    for (const [i, [parent, x, y, z]] of BONE_DEFS.entries()) {
      const bone = new THREE.Bone();
      bone.name = `b${i}`;
      bone.position.set(x, y, z);
      this.bones.push(bone);
      if (parent >= 0) this.bones[parent].add(bone);
    }
    this.restHipsY = BONE_DEFS[HIPS][2];
    this.variant = (opts.variant ?? 0) % variantCount(outfit);
    born += 1;
    this.life = born * 1.37;
    this.material = hideMaterial({ side: THREE.DoubleSide, emissive: '#ff2a1a', emissiveIntensity: 0 });
    this.mesh = new THREE.SkinnedMesh(body(outfit, this.variant, 1), this.material);
    this.mesh.add(this.bones[ROOT]);
    this.mesh.updateMatrixWorld(true);
    this.garments = new Garments(drapesOf(outfit), this.bones);
    const inverses = REST.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    this.mesh.bind(new THREE.Skeleton([...this.bones, ...this.garments.bones], [...inverses, ...this.garments.inverses]));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
    this.root.add(this.mesh);

    this.rifle = opts.rifle ? arm('rifle') : opts.pistol ? arm('pistol') : null;
    if (this.rifle) this.guns.set(this.rifle.name, this.rifle);
    this.blade = outfit === 'fidai' ? arm('khanjar', true) : null;
    if (this.rifle) this.holsterRifle();
    if (this.blade) this.sheathBlade();
  }

  /** Make the close-up bodies of these people now, so nobody is sculpted in the middle of play. */
  static prepare(rigs: Iterable<CharacterRig>): void {
    for (const r of rigs) for (const level of [0, 1, 2] as const) body(r.outfit, r.variant, level);
  }

  /** Swap the body for the distance it is seen from. */
  setDetail(level: Detail): void {
    if (level === this.level) return;
    if (level === 0) this.garments.reset();
    this.level = level;
    this.mesh.geometry = body(this.outfit, this.variant, level);
    for (const g of this.guns.values()) detailArm(g, level === 0 || this.outfit === 'fidai');
  }

  /** Give the graphics card back what an unseen person was using. */
  rest(): void {
    if (this.mesh.skeleton.boneTexture) this.mesh.skeleton.dispose();
  }

  /**
   * After the pose and the feet: the clothes swing, a dead man lies along the
   * slope and his hat rolls away. Call once a frame for people close enough to tell.
   */
  settle(dt: number, ground: (x: number, z: number) => number): void {
    const { x, y, z } = this.root.position;
    const b = this.bones;
    if (this.dead > 0) {
      // he falls backwards: lay the body along the ground between the feet and the head
      const yaw = this.root.rotation.y;
      const back = ground(x - Math.sin(yaw) * 1.5, z - Math.cos(yaw) * 1.5);
      b[ROOT].rotation.x = -this.dead * this.dead * (Math.PI / 2 - clamp(Math.atan2(back - y, 1.5), -0.6, 0.6));
    }
    if (this.level === 0 || (this.dead > 0 && looseHat(this.outfit))) this.root.updateMatrixWorld(true);
    if (this.level === 0) this.garments.step(dt, ground(x, z));
    this.rollHat(dt, ground);
  }

  /** Ballistic flight of a cap knocked off by the fall: thrown up, tumbling, bouncing to rest. */
  private rollHat(dt: number, ground: (x: number, z: number) => number): void {
    if (!looseHat(this.outfit)) return;
    const bone = this.bones[HAT];
    if (this.dead <= 0) {
      if (this.hat) {
        this.hat = null;
        bone.matrixAutoUpdate = true;
      }
      return;
    }
    if (!this.hat) {
      const s = Math.sin(this.life * 91);
      this.hat = { at: new THREE.Vector3(), v: new THREE.Vector3(s * 0.9, 2.4 + s * 0.4, Math.cos(this.life * 57) * 0.9), q: new THREE.Quaternion(), spin: new THREE.Vector3(5 + s * 2, s * 3, 3), still: false };
      bone.matrixWorld.decompose(this.hat.at, this.hat.q, V1);
      bone.matrixAutoUpdate = false;
    }
    const h = this.hat;
    if (!h.still) {
      const n = Math.max(1, Math.ceil(dt / 0.02));
      for (let k = 0; k < n; k += 1) {
        const t = dt / n;
        h.v.y -= 9.8 * t;
        h.v.multiplyScalar(1 - 0.5 * t);
        h.at.addScaledVector(h.v, t);
        const spin = h.spin.length();
        if (spin > 1e-3) h.q.premultiply(Q1.setFromAxisAngle(V1.copy(h.spin).divideScalar(spin), spin * t));
        const g = ground(h.at.x, h.at.z) + 0.03;
        if (h.at.y >= g) continue;
        h.at.y = g;
        h.v.set(h.v.x * 0.5, Math.abs(h.v.y) * 0.32, h.v.z * 0.5);
        h.spin.multiplyScalar(0.45);
        // comes to rest on its crown or its brim, whichever is nearer
        const up = V1.set(0, 1, 0).applyQuaternion(h.q);
        h.q.premultiply(Q1.setFromUnitVectors(up, V2.set(0, up.y < 0 ? -1 : 1, 0)).slerp(Q2.identity(), 0.4));
        if (h.v.length() < 0.25) h.still = true;
      }
    }
    bone.matrix.copy(this.bones[HEAD].matrixWorld).invert().multiply(M.compose(h.at, h.q, V1.set(1, 1, 1)));
    bone.matrixWorldNeedsUpdate = true;
  }

  /** How far the hat lies from the head, m (tests). */
  get hatDistance(): number {
    this.root.updateMatrixWorld(true);
    return this.bones[HAT].getWorldPosition(new THREE.Vector3()).distanceTo(this.bones[HEAD].getWorldPosition(new THREE.Vector3()));
  }

  /** Breathing, blinking, speech, and the look-at constraint of the eyes and neck. */
  private animateFace(p: PoseInput): void {
    const b = this.bones;
    this.life += p.dt;
    const t = this.life;
    const breath = Math.sin(t * (1.5 + Math.min(p.speed, 5) * 0.7));
    b[CHEST].rotation.x -= breath * 0.012;
    b[NECK].rotation.x += breath * 0.01;
    if (p.speed < 0.1 && !p.sitting) {
      // standing: the weight drifts from one leg to the other
      const sway = Math.sin(t * 0.43) * (1 - p.crouch) * (1 - p.aim * 0.7);
      b[SPINE].rotation.z += sway * 0.02;
      b[NECK].rotation.z -= sway * 0.02;
    }
    let yaw = 0;
    let pitch = 0;
    if (this.gaze && p.aim < 0.5) {
      const r = this.root;
      const dx = this.gaze.x - r.position.x;
      const dz = this.gaze.z - r.position.z;
      const a = Math.atan2(dx, dz) - r.rotation.y;
      const turn = Math.atan2(Math.sin(a), Math.cos(a));
      // past the shoulder the neck gives up
      if (Math.abs(turn) < 2) {
        yaw = clamp(turn, -1.05, 1.05);
        pitch = clamp(-Math.atan2(this.gaze.y - (r.position.y + (p.sitting ? 1.1 : 1.75)), Math.hypot(dx, dz)), -0.5, 0.5);
      }
    }
    const ease = 1 - Math.exp(-5 * p.dt);
    this.lookYaw += (yaw - this.lookYaw) * ease;
    this.lookPitch += (pitch - this.lookPitch) * ease;
    b[NECK].rotation.y += this.lookYaw * 0.35;
    b[HEAD].rotation.y += this.lookYaw * 0.5;
    b[HEAD].rotation.x += this.lookPitch * 0.75;
    // the eyes lead, then dart about
    const dart = Math.sin(Math.floor(t * 0.9) * 12.9) * 0.12;
    for (const e of [EYE_L, EYE_R]) {
      b[e].rotation.y = clamp((yaw - this.lookYaw * 0.85) * 0.9 + dart, -0.45, 0.45);
      b[e].rotation.x = clamp(pitch - this.lookPitch * 0.75, -0.3, 0.3);
    }
    const every = 3.1 + Math.sin(Math.floor(t / 4) * 7.3) * 0.9;
    const since = t % every;
    const shut = since < 0.16 ? Math.sin((since / 0.16) * Math.PI) : 0;
    for (const l of [LID_L, LID_R]) b[l].rotation.x = Math.max(shut, p.flinch * 0.8, p.aim * 0.15) * 1.05;
    if (p.talk > 0) b[JAW].rotation.x = Math.max(0, 0.05 + 0.09 * Math.sin(t * 13) + 0.07 * Math.sin(t * 21.7 + 1));
    else b[JAW].rotation.x = p.speed > 4 ? 0.05 : 0;
  }

  /** True once at each breath out. */
  exhales(dt: number): boolean {
    if (this.dead > 0) return false;
    this.breathT += dt;
    if (this.breathT < 3.1 + Math.sin(this.life) * 0.4) return false;
    this.breathT = 0;
    return true;
  }

  /** First person: shrink the head (and its headwear) so it never blocks the eye. */
  hideHead(hidden: boolean): void {
    this.bones[HEAD].scale.setScalar(hidden ? 0.001 : 1);
  }

  get headBone(): THREE.Bone {
    return this.bones[HEAD];
  }

  get handBone(): THREE.Bone {
    return this.bones[HAND_R];
  }

  get chestBone(): THREE.Bone {
    return this.bones[CHEST];
  }

  /**
   * Hold a generated model (see WeaponModels) instead of the procedural weapon `kind`,
   * now or the next time it is drawn.
   */
  useModel(kind: string, template: THREE.Object3D): void {
    const g = template.clone(true);
    g.name = kind;
    g.userData = { ...template.userData };
    if (kind === 'bow') {
      // a generated bow comes without its arrow: nock one on the string
      const nocked = arm('arrow', true);
      nocked.position.y = (template.userData.fit as { max: number[] }).max[1] - 0.17;
      g.add(nocked);
    }
    const old = this.guns.get(kind);
    this.guns.set(kind, g);
    if (!old || this.rifle !== old) return;
    const inHands = this.rifleInHands;
    old.removeFromParent();
    this.rifle = g;
    this.rifleInHands = false;
    if (inHands) this.drawRifle();
    else this.holsterRifle();
  }

  /** The fit of a loaded weapon model (tests); null while the procedural weapon is in use. */
  modelFit(kind: string): { size: number[]; min: number[]; max: number[] } | null {
    const g = this.guns.get(kind);
    return g?.userData.custom ? (g.userData.fit as { size: number[]; min: number[]; max: number[] }) : null;
  }

  /** Swap the carried gun model (player weapon switching). */
  equipGun(kind: 'rifle' | 'pistol' | 'musket' | 'smg' | 'sling' | 'shotgun' | 'crossbow' | 'bow'): void {
    if (this.rifle?.name === kind) return;
    this.rifle?.removeFromParent();
    this.rifleInHands = false;
    let g = this.guns.get(kind);
    if (!g) {
      g = arm(kind, true);
      this.guns.set(kind, g);
    }
    this.rifle = g;
    this.holsterRifle();
  }

  /** Rifle into the hands (aim / combat) */
  drawRifle(): void {
    if (!this.rifle || this.rifleInHands) return;
    this.rifleInHands = true;
    this.bones[HAND_R].add(this.rifle);
    this.rifle.position.set(0, -0.05, 0.03);
    // a handgun is held at arm's length: its sights up, not towards the forearm
    this.rifle.rotation.set(0.04, this.rifle.name === 'pistol' ? Math.PI : 0, 0);
  }

  holsterRifle(): void {
    if (!this.rifle) return;
    this.rifleInHands = false;
    if (this.rifle.userData.pistol) {
      this.bones[HIPS].add(this.rifle);
      this.rifle.position.set(-0.19, 0.05, 0.05);
      this.rifle.rotation.set(Math.PI, 0, 0);
      return;
    }
    this.bones[CHEST].add(this.rifle);
    this.rifle.position.set(0.02, 0.05, -0.2);
    this.rifle.rotation.set(0, 0, 0.75);
  }

  drawBlade(): void {
    if (!this.blade || this.bladeInHand) return;
    this.bladeInHand = true;
    this.bones[HAND_R].add(this.blade);
    this.blade.position.set(0, -0.08, 0.02);
    this.blade.rotation.set(-Math.PI / 2, 0, 0);
  }

  /** The tool in hand while felling, quarrying or skinning; null puts it away. */
  holdTool(kind: 'axe' | 'sledge' | 'knife' | null): void {
    if (kind === (this.tool?.name ?? null)) return;
    this.tool?.removeFromParent();
    this.tool = null;
    if (kind) {
      let t = this.tools.get(kind);
      if (!t) this.tools.set(kind, (t = arm(kind as ArmKind, true)));
      t.rotation.set(-Math.PI / 2, 0, 0);
      t.position.set(0, -0.08, 0.02);
      this.bones[HAND_R].add(t);
      this.tool = t;
    }
    // the hand holds one thing at a time
    if (this.rifle && this.rifleInHands) this.rifle.visible = !kind;
    if (this.blade && this.bladeInHand) this.blade.visible = !kind;
  }

  /**
   * An axe or sledge swung with both hands: a slow heave up over the shoulder,
   * a quick fall (the timing is remapped), a beat as it bites. `work` runs 0..1
   * over three blows. The left hand keeps to the handle by inverse kinematics.
   */
  private swing(work: number): void {
    const b = this.bones;
    const t = (work * 3) % 1;
    const up = t < 0.62 ? Math.sin((t / 0.62) * Math.PI * 0.5) ** 1.5 : t < 0.74 ? 1 - ((t - 0.62) / 0.12) ** 2 : 0;
    this.struck = t >= 0.74 && this.lastSwing < 0.74;
    this.lastSwing = t;
    b[SPINE].rotation.x += 0.32 - up * 0.42;
    b[CHEST].rotation.y = 0.12 - up * 0.35;
    b[UARM_R].rotation.set(-0.95 - up * 1.35, 0, 0.12);
    b[FARM_R].rotation.x = -0.45 - up * 0.75;
    b[HAND_R].rotation.x = 0.35 - up * 0.3;
    b[THIGH_L].rotation.x -= 0.25;
    b[SHIN_L].rotation.x += 0.25;
    this.root.updateMatrixWorld(true);
    this.reach(UARM_L, FARM_L, V1.set(0, 0.2, 0).applyMatrix4(this.tool!.matrixWorld).applyMatrix4(M.copy(b[CHEST].matrixWorld).invert()), V2.set(0.6, -1, 0), 1);
  }
  private tool: THREE.Object3D | null = null;
  private readonly tools = new Map<string, THREE.Object3D>();
  private lastSwing = 0;
  /** the axe or sledge bit in the last pose */
  struck = false;

  sheathBlade(): void {
    if (!this.blade) return;
    this.bladeInHand = false;
    this.bones[HIPS].add(this.blade);
    this.blade.position.set(0.06, 0.13, 0.19);
    this.blade.rotation.set(0, 0, 0.5);
  }

  get hasRifleInHands(): boolean {
    return this.rifleInHands;
  }

  /** World position of the muzzle (or hand) */
  muzzleWorld(target: THREE.Vector3): THREE.Vector3 {
    if (this.rifle && this.rifleInHands) {
      return target.set(0, this.rifle.userData.muzzle as number, 0).applyMatrix4(this.rifle.matrixWorld);
    }
    return this.bones[HAND_R].getWorldPosition(target);
  }

  /** standing or walking on its own feet in the last pose (not dead, not sitting) */
  private onFeet = false;
  /** how far each foot (left, right) is moved to meet the ground, eased */
  private readonly lift = [0, 0];

  /**
   * Inverse kinematics for the legs: each foot is set down on the ground under
   * it, the hips sinking so the lower one reaches, the sole tilted to the
   * slope. Call after the root is in place; `ground` gives the height at (x, z).
   */
  plantFeet(dt: number, ground: ((x: number, z: number) => number) | null): void {
    if (!this.onFeet) return;
    const b = this.bones;
    const { x: rx, y: ry, z: rz } = this.root.position;
    const yaw = this.root.rotation.y;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const hipY = b[HIPS].position.y - 0.04;
    const ease = 1 - Math.exp(-16 * dt);
    const legs = ([[THIGH_L, SHIN_L, FOOT_L, 0.1], [THIGH_R, SHIN_R, FOOT_R, -0.1]] as const).map(([th, sh, ft, x], i) => {
      const a = b[th].rotation.x;
      const k = a + b[sh].rotation.x;
      const z = -LEG * (Math.sin(a) + Math.sin(k));
      const y = -LEG * (Math.cos(a) + Math.cos(k));
      let want = 0;
      let slope = 0;
      if (ground) {
        const wx = rx + x * cos + z * sin;
        const wz = rz - x * sin + z * cos;
        const g = ground(wx, wz);
        want = clamp(g - ry, -0.35, 0.35);
        slope = Math.atan((ground(wx + sin * 0.12, wz + cos * 0.12) - g) / 0.12);
      }
      this.lift[i] += (want - this.lift[i]) * ease;
      return { th, sh, ft, y, z, sole: k + b[ft].rotation.x, slope: clamp(slope, -0.6, 0.6), lift: this.lift[i] };
    });
    const drop = Math.min(0, legs[0].lift, legs[1].lift);
    if (Math.abs(legs[0].lift) + Math.abs(legs[1].lift) < 0.004) return;
    b[HIPS].position.y = hipY + 0.04 + drop;
    for (const l of legs) {
      const { thigh, shin } = legAngles(l.y + l.lift - drop, l.z, LEG);
      b[l.th].rotation.x = thigh;
      b[l.sh].rotation.x = shin;
      b[l.ft].rotation.x = l.sole - thigh - shin - l.slope;
    }
  }

  /** Height of each foot's ankle over the ground under it (tests). */
  footHeights(ground: (x: number, z: number) => number): number[] {
    this.root.updateMatrixWorld(true);
    return [FOOT_L, FOOT_R].map((f) => {
      const at = this.bones[f].getWorldPosition(new THREE.Vector3());
      return at.y - ground(at.x, at.z);
    });
  }

  /**
   * Inverse kinematics for an arm: the palm goes to `to` (in the chest's space),
   * the elbow hanging toward `pole`.
   */
  private reach(uarm: number, farm: number, to: THREE.Vector3, pole: THREE.Vector3, weight: number): void {
    const b = this.bones;
    to.sub(b[uarm].position);
    const U = 0.29;
    const F = 0.33; // elbow to palm
    const d = clamp(to.length(), 0.1, U + F - 0.002);
    to.normalize();
    pole.addScaledVector(to, -pole.dot(to)).normalize();
    const c = clamp((U * U + d * d - F * F) / (2 * U * d), -1, 1);
    const elbow = V3.copy(to).multiplyScalar(c * U).addScaledVector(pole, Math.sqrt(1 - c * c) * U);
    const upper = Q1.setFromUnitVectors(DOWN, V4.copy(elbow).normalize());
    const fore = Q2.setFromUnitVectors(DOWN, V4.copy(to).multiplyScalar(d).sub(elbow).normalize());
    fore.premultiply(Q3.copy(upper).invert());
    b[uarm].quaternion.slerp(upper, weight);
    b[farm].quaternion.slerp(fore, weight);
  }

  /**
   * A long gun shouldered: the right hand brings the butt to the shoulder and
   * points the barrel along the look, the left takes the fore-end.
   */
  private holdLongGun(weight: number, pitch: number): void {
    const gun = this.rifle;
    if (!gun || !this.rifleInHands || gun.userData.pistol || gun.name === 'bow' || gun.name === 'sling') return;
    const b = this.bones;
    this.root.updateMatrixWorld(true);
    const chest = b[CHEST].matrixWorld;
    const toChest = M.copy(chest).invert().multiply(this.root.matrixWorld);
    // the barrel (hand −y) along the look, its sights (hand −z) up
    const aim = V1.set(0, Math.sin(pitch), Math.cos(pitch)).transformDirection(toChest);
    const short = gun.name === 'smg' ? 0.02 : 0;
    this.reach(UARM_R, FARM_R, V2.set(-0.115, 0.165, 0.02).addScaledVector(aim, 0.34 - short), V4.set(-0.8, -1, 0).clone(), weight);
    b[UARM_R].updateMatrixWorld(true);
    const up = V2.set(0, 1, 0).transformDirection(toChest);
    const x = V3.crossVectors(aim, up).normalize();
    // columns: hand x, y, z in the chest's space
    const y = V4.copy(aim).negate();
    const z = up.crossVectors(x, y);
    const want = Q3.setFromRotationMatrix(M2.makeBasis(x, y, z));
    const fore = Q1.copy(b[UARM_R].quaternion).multiply(b[FARM_R].quaternion).invert();
    b[HAND_R].quaternion.slerp(fore.multiply(want), weight);
    b[HAND_R].updateMatrixWorld(true);
    gun.updateWorldMatrix(true, false);
    const hold = gun.name === 'smg' ? -0.24 : -0.34;
    this.reach(UARM_L, FARM_L, V1.set(0, hold, 0.02).applyMatrix4(gun.matrixWorld).applyMatrix4(M.copy(chest).invert()), V2.set(0.45, -1, 0), weight);
  }

  pose(p: PoseInput): void {
    this.onFeet = p.dead <= 0 && !p.sitting;
    this.dead = Math.min(1, Math.max(0, p.dead));
    const b = this.bones;
    const walk = clamp(p.speed / 1.5, 0, 1);
    const run = clamp((p.speed - 2.6) / 2.6, 0, 1);
    const stride = 2.2 + run * 1.2;
    this.phase += p.dt * p.speed * (Math.PI * 2) / stride;
    this.stepped = run > 0.3 && p.dead <= 0 && Math.floor(this.phase / Math.PI) !== Math.floor((this.phase - (p.dt * p.speed * (Math.PI * 2)) / stride) / Math.PI);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);

    for (const bone of b) bone.rotation.set(0, 0, 0);
    b[ROOT].position.set(0, 0, 0);

    if (p.dead > 0) {
      const t = Math.min(1, p.dead);
      const e = t * t;
      b[ROOT].rotation.x = -e * Math.PI * 0.5;
      b[ROOT].position.y = 0.12 * e;
      b[ROOT].position.z = -0.35 * e;
      b[HIPS].position.y = this.restHipsY;
      b[THIGH_L].rotation.x = -0.4 * e;
      b[SHIN_L].rotation.x = 0.6 * e;
      b[THIGH_R].rotation.x = -0.1 * e;
      b[UARM_L].rotation.z = 1.1 * e;
      b[UARM_R].rotation.z = -1.3 * e;
      b[UARM_R].rotation.x = -0.4 * e;
      b[HEAD].rotation.y = 0.6 * e;
      b[NECK].rotation.x = -0.3 * e;
      b[JAW].rotation.x = 0.16 * e;
      for (const l of [LID_L, LID_R]) b[l].rotation.x = 0.55 * e;
      return;
    }

    if (p.sitting) {
      b[HIPS].position.y = 0.42;
      for (const [th, sh] of [[THIGH_L, SHIN_L], [THIGH_R, SHIN_R]]) {
        b[th].rotation.x = -1.5;
        b[sh].rotation.x = 1.45;
      }
      b[THIGH_L].rotation.z = 0.35;
      b[THIGH_R].rotation.z = -0.35;
      b[SPINE].rotation.x = 0.15 + Math.sin(this.phase * 0.2) * 0.02;
      b[UARM_L].rotation.x = -0.6;
      b[FARM_L].rotation.x = -0.9;
      b[UARM_R].rotation.x = -0.6;
      b[FARM_R].rotation.x = -0.9;
      this.phase += p.dt * 2;
      b[HEAD].rotation.x = 0.1 + Math.sin(this.phase * 0.3) * 0.05;
      this.animateFace(p);
      return;
    }

    const crouch = p.crouch;
    const bob = Math.abs(c) * 0.045 * walk * (1 + run * 0.6);
    b[HIPS].position.y = this.restHipsY - crouch * 0.36 + bob - run * 0.03;
    b[HIPS].rotation.y = s * 0.12 * walk;
    b[SPINE].rotation.x = crouch * 0.4 + run * 0.22 + walk * 0.04;
    b[SPINE].rotation.y = -s * 0.1 * walk * (1 - p.aim);
    b[CHEST].rotation.x = -crouch * 0.12;

    // legs
    const swing = (0.45 + run * 0.35) * walk;
    const crouchThigh = -1.05 * crouch;
    const crouchShin = 1.75 * crouch;
    b[THIGH_L].rotation.x = crouchThigh - s * swing * (1 - crouch * 0.5);
    b[THIGH_R].rotation.x = crouchThigh + s * swing * (1 - crouch * 0.5);
    b[SHIN_L].rotation.x = crouchShin + Math.max(0, c) * (0.7 + run * 0.6) * walk;
    b[SHIN_R].rotation.x = crouchShin + Math.max(0, -c) * (0.7 + run * 0.6) * walk;
    b[FOOT_L].rotation.x = -crouch * 0.6 - Math.max(0, -s) * 0.3 * walk;
    b[FOOT_R].rotation.x = -crouch * 0.6 - Math.max(0, s) * 0.3 * walk;

    // arms: natural swing
    const armSwing = (0.38 + run * 0.4) * walk;
    b[UARM_L].rotation.x = s * armSwing;
    b[UARM_R].rotation.x = -s * armSwing;
    b[UARM_L].rotation.z = 0.08 + crouch * 0.15;
    b[UARM_R].rotation.z = -0.08 - crouch * 0.15;
    b[FARM_L].rotation.x = -0.25 - run * 0.9 - Math.max(0, s) * 0.3 * walk;
    b[FARM_R].rotation.x = -0.25 - run * 0.9 - Math.max(0, -s) * 0.3 * walk;

    // talk gesture
    if (p.talk > 0) {
      const g = Math.sin(this.phase * 0.6 + p.talk * 9) * 0.5 + 0.5;
      b[UARM_R].rotation.x = -0.5 - g * 0.4;
      b[FARM_R].rotation.x = -0.9;
      b[HAND_R].rotation.z = g * 0.6;
      b[HEAD].rotation.x = Math.sin(this.phase * 0.9) * 0.06;
    }

    // hands busy (interacting)
    this.struck = false;
    if (p.interact > 0 && this.tool && this.tool.name !== 'knife') this.swing(p.interact);
    else if (p.interact > 0) {
      const w = Math.sin(this.phase * 0.5 + p.interact * 30) * 0.25;
      b[UARM_L].rotation.x = -0.9 + w;
      b[UARM_R].rotation.x = -0.9 - w;
      b[FARM_L].rotation.x = -0.8;
      b[FARM_R].rotation.x = -0.8;
      b[UARM_L].rotation.z = -0.25;
      b[UARM_R].rotation.z = 0.25;
      b[SPINE].rotation.x += 0.25;
    }

    // aim: shoulder the rifle
    if (p.aim > 0) {
      const a = p.aim;
      const pitch = clamp(p.lookPitch, -0.9, 0.9);
      const pistol = Boolean(this.rifle?.userData.pistol);
      b[UARM_R].rotation.x = lerpA(b[UARM_R].rotation.x, -1.35 - pitch, a);
      b[UARM_R].rotation.z = lerpA(b[UARM_R].rotation.z, pistol ? 0.1 : -0.25, a);
      b[FARM_R].rotation.x = lerpA(b[FARM_R].rotation.x, pistol ? -0.15 : -0.35, a);
      b[UARM_L].rotation.x = lerpA(b[UARM_L].rotation.x, pistol ? 0.1 : -1.45 - pitch, a);
      b[UARM_L].rotation.z = lerpA(b[UARM_L].rotation.z, pistol ? 0.1 : 0.62, a);
      b[FARM_L].rotation.x = lerpA(b[FARM_L].rotation.x, pistol ? -0.2 : -0.45, a);
      b[FARM_L].rotation.y = lerpA(0, pistol ? 0 : 0.4, a);
      b[CHEST].rotation.y = lerpA(0, pistol ? 0 : 0.35, a);
      b[NECK].rotation.y = lerpA(0, pistol ? 0 : -0.3, a);
      b[HEAD].rotation.x = lerpA(0, pitch * 0.6, a);
    }

    // reload: rifle tipped, left hand working the bolt
    if (p.reload >= 0) {
      const w = Math.sin(p.reload * Math.PI * 6) * 0.2;
      b[UARM_R].rotation.x = -0.9;
      b[FARM_R].rotation.x = -0.9;
      b[UARM_L].rotation.x = -1.1 + w;
      b[UARM_L].rotation.z = 0.5;
      b[FARM_L].rotation.x = -1.0;
      b[HEAD].rotation.x = 0.35;
    }

    // melee slash: wind up over the shoulder, cut across
    if (p.melee >= 0) {
      const m = p.melee;
      if (m < 0.35) {
        const t = m / 0.35;
        b[UARM_R].rotation.x = -2.4 * t;
        b[UARM_R].rotation.z = -0.6 * t;
        b[FARM_R].rotation.x = -1.2 * t;
        b[CHEST].rotation.y = -0.4 * t;
      } else {
        const t = Math.min(1, (m - 0.35) / 0.3);
        b[UARM_R].rotation.x = -2.4 + t * 1.6;
        b[UARM_R].rotation.z = -0.6 + t * 1.3;
        b[FARM_R].rotation.x = -1.2 + t * 0.9;
        b[CHEST].rotation.y = -0.4 + t * 0.9;
      }
      b[SPINE].rotation.x += 0.15;
    }

    if (p.flinch > 0) {
      b[CHEST].rotation.x -= p.flinch * 0.35;
      b[HEAD].rotation.x -= p.flinch * 0.3;
    }
    this.animateFace(p);
    if (p.aim > 0.02 && p.reload < 0 && p.melee < 0) this.holdLongGun(p.aim, clamp(p.lookPitch, -0.9, 0.9));
  }

  /** Hit-flash pulse (0..1). */
  setFlash(v: number): void {
    this.material.emissiveIntensity = v * 1.6;
  }

  /** The bodies are shared and stay; what is this person's own goes. */
  dispose(): void {
    this.mesh.skeleton.dispose();
    this.material.dispose();
  }
}

function lerpA(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
