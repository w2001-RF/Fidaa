import * as THREE from 'three';
import { clamp } from '../utils/noise';
import { arm, detailArm, workArm, type ArmKind } from '../assets/Arms';
import { hideMaterial } from '../assets/Hide';
import {
  BONE_DEFS, CHEST, EYE_L, EYE_R, FARM_L, FARM_R, FOOT_L, FOOT_R, HAND_L, HAND_R, HAT, HEAD, HIPS, JAW, LID_L, LID_R, NECK, REST, ROOT, SHIN_L, SHIN_R, SPINE, THIGH_L, THIGH_R, UARM_L, UARM_R,
  buildBody, drapesOf, looseHat, variantCount, type Outfit,
} from './CharacterBody';
import { BOLT_HAND, CUTS, FEEL, RELOADS, jolt, keyed, type Reload } from '../game/GunFeel';
import type { WeaponId } from '../game/Items';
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
// (reach uses V1..V4 and Q1..Q3: what must outlive it goes here)
const H1 = new THREE.Vector3();
const H2 = new THREE.Matrix4();
const H3 = new THREE.Matrix4();
const H4 = new THREE.Vector3();
const H5 = new THREE.Vector3();
const HQ = new THREE.Quaternion();
const forward = (f: Fall): boolean => f === 'front' || f === 'lowered';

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
  /** which blow of the blade (see CUTS) */
  cut?: number;
  /** 0..1 taking a guard from behind: a hand over the mouth, the blade drawn across */
  grab?: number;
  /** how a dead man goes down */
  fall?: Fall;
  /** 0..1 held from behind in his last moment, before he falls */
  held?: number;
  /** the hands go to a real thing in reach */
  take?: Take | null;
};

/** Thrown on the back, face down, spun round, folding at the knees, or let down by the one who held him. */
export type Fall = 'back' | 'front' | 'spin' | 'fold' | 'lowered';

/** What struck a man. */
export type Blow = 'bullet' | 'pellets' | 'arrow' | 'blade' | 'butt' | 'car' | 'grip';
/** How he goes down: by what struck him, where it came from against the way he faced, and a little chance (`seed`). */
export function fallOf(how: Blow, yaw: number, toward: number, head: boolean, seed: number): Fall {
  if (how === 'grip') return 'lowered';
  // 0: struck in the face, π: in the back
  const side = Math.abs(Math.atan2(Math.sin(toward - yaw), Math.cos(toward - yaw)));
  if (head) return side > 2 ? 'front' : 'fold';
  if (how === 'pellets' || how === 'car') return side > 1.7 ? 'front' : 'back';
  if (side > 2.1) return seed % 3 ? 'front' : 'fold';
  if (side > 0.9) return 'spin';
  return how === 'blade' || how === 'butt' ? (seed % 2 ? 'fold' : 'spin') : (['back', 'fold', 'spin', 'back'] as const)[seed % 4];
}

/** A pose given by where things are, not by angles: the body is fitted to it by inverse kinematics. */
export type Stance = {
  /** the space everything below is in, to the world */
  at: THREE.Matrix4;
  hips: THREE.Vector3;
  /** of the pelvis: turned (the root carries it), tipped forward, leaning to a side */
  yaw: number;
  tilt: number;
  roll: number;
  /** bend of the back forward, turn of the head */
  lean: number;
  look: number;
  /** ankles and palms, left then right */
  feet: [THREE.Vector3, THREE.Vector3];
  /** how far each foot points down */
  toes: [number, number];
  /** how far the knees open */
  out: number;
  hands: [THREE.Vector3, THREE.Vector3];
  /** 0: the arm stays as it was, 1: the palm is on its hold */
  grip: [number, number];
  weight: number;
};

/** Something within reach, taken up or worked at. */
export type Take = {
  /** where it is (world) */
  at: THREE.Vector3;
  /** 0..1 */
  t: number;
  /** one hand takes it up, or both search or work at it */
  both: boolean;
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
  private fall: Fall = 'back';
  /** seconds since this gun was last fired */
  private shotT = 99;
  /** a gun just fired from the hip comes up to the shoulder */
  private raise = 0;
  private gunLoose = false;
  /** both hands were busy in the last pose, the weapon put by */
  private emptied = false;
  /** ready to fire: the musket's cock stands back */
  loaded = true;
  /** the last pose threw out an empty case */
  ejected = false;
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
      // lay the body along the ground between the feet and the head
      const yaw = this.root.rotation.y;
      const way = forward(this.fall) ? 1 : -1;
      const there = ground(x + way * Math.sin(yaw) * 1.5, z + way * Math.cos(yaw) * 1.5);
      b[ROOT].rotation.x = way * this.dead * this.dead * (Math.PI / 2 - clamp(Math.atan2(there - y, 1.5), -0.6, 0.6));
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
    this.gunToHand(this.rifle);
  }

  private gunToHand(gun: THREE.Object3D): void {
    this.gunLoose = false;
    this.bones[HAND_R].add(gun);
    gun.position.set(0, -0.05, 0.03);
    // a handgun is held at arm's length: its sights up, not towards the forearm
    gun.rotation.set(0.04, gun.name === 'pistol' ? Math.PI : 0, 0);
  }

  /** The gun in hand has just gone off. */
  fired(): void {
    this.shotT = 0;
  }

  holsterRifle(): void {
    if (!this.rifle) return;
    this.rifleInHands = false;
    this.gunLoose = false;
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
  private holdLongGun(weight: number, pitch: number, kick: number): void {
    const gun = this.rifle;
    if (!gun || !this.rifleInHands || gun.userData.pistol || gun.name === 'bow' || gun.name === 'sling') return;
    const b = this.bones;
    this.root.updateMatrixWorld(true);
    const chest = b[CHEST].matrixWorld;
    const toChest = M.copy(chest).invert().multiply(this.root.matrixWorld);
    // the barrel (hand −y) along the look, its sights (hand −z) up; a shot drives it back and up
    const feel = FEEL[gun.name as WeaponId];
    pitch += (feel?.rise ?? 0) * kick;
    const aim = V1.set(0, Math.sin(pitch), Math.cos(pitch)).transformDirection(toChest);
    const short = (gun.name === 'smg' ? 0.02 : 0) + (feel?.back ?? 0) * kick;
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

  /** World position of a palm (0 left, 1 right). */
  palm(side: 0 | 1, out: THREE.Vector3): THREE.Vector3 {
    const hand = this.bones[side ? HAND_R : HAND_L];
    return out.set(0, -0.07, 0).applyMatrix4(hand.matrixWorld);
  }

  /**
   * Inverse kinematics for a leg in three dimensions: the ankle goes to `to`
   * (root space), the knee toward `pole`, the sole level but for `toe`.
   */
  private step(thigh: number, shin: number, foot: number, to: THREE.Vector3, pole: THREE.Vector3, toe: number, weight: number): void {
    const b = this.bones;
    const hips = b[HIPS];
    hips.updateMatrix();
    const inv = M.copy(hips.matrix).invert();
    const d = V1.copy(to).applyMatrix4(inv).sub(b[thigh].position);
    const p = V2.copy(pole).transformDirection(inv);
    const len = clamp(d.length(), 0.25 * LEG, 2 * LEG * 0.999);
    d.normalize();
    p.addScaledVector(d, -p.dot(d)).normalize();
    const c = len / (2 * LEG);
    const s = Math.sqrt(1 - c * c);
    // the hinge of the knee, and the two bones in the plane square to it
    const x = V3.crossVectors(p, d).normalize();
    const bone = (k: number, q: THREE.Quaternion) => {
      const y = V4.copy(d).multiplyScalar(-c).addScaledVector(p, -s * k);
      return q.setFromRotationMatrix(M2.makeBasis(x, y, H1.crossVectors(x, y)));
    };
    const up = bone(1, Q1);
    const low = bone(-1, Q2);
    const level = HQ.copy(hips.quaternion).invert().multiply(Q3.setFromAxisAngle(H1.set(1, 0, 0), toe));
    b[foot].quaternion.slerp(level.premultiply(Q3.copy(low).invert()), weight);
    b[shin].quaternion.slerp(low.premultiply(Q3.copy(up).invert()), weight);
    b[thigh].quaternion.slerp(up, weight);
  }

  /** Fit the body to a stance: pelvis, back, then each foot and hand to its place. Call after `pose`, the root in place. */
  place(s: Stance): void {
    const b = this.bones;
    const w = s.weight;
    this.onFeet = false;
    this.root.updateMatrixWorld(true);
    const toRoot = H2.copy(this.root.matrixWorld).invert().multiply(s.at);
    b[HIPS].position.lerp(H4.copy(s.hips).applyMatrix4(toRoot), w);
    b[HIPS].rotation.set(s.tilt * w, 0, s.roll * w);
    b[SPINE].rotation.set(s.lean * 0.6 * w, 0, -s.roll * 0.5 * w);
    b[CHEST].rotation.x += s.lean * 0.4 * w;
    b[NECK].rotation.x -= (s.tilt + s.lean) * 0.3 * w;
    b[HEAD].rotation.x -= (s.tilt + s.lean) * 0.4 * w;
    b[HEAD].rotation.y += s.look * w;
    for (const i of [0, 1]) {
      const side = i ? -1 : 1;
      this.step(i ? THIGH_R : THIGH_L, i ? SHIN_R : SHIN_L, i ? FOOT_R : FOOT_L, H4.copy(s.feet[i]).applyMatrix4(toRoot), H5.set(side * s.out, 0.25, 1).normalize(), s.toes[i], w);
    }
    this.root.updateMatrixWorld(true);
    const toChest = H3.copy(b[CHEST].matrixWorld).invert().multiply(s.at);
    for (const i of [0, 1]) {
      if (s.grip[i] <= 0) continue;
      this.reach(i ? UARM_R : UARM_L, i ? FARM_R : FARM_L, H4.copy(s.hands[i]).applyMatrix4(toChest), V2.set(i ? -0.55 : 0.55, -1, -0.25), s.grip[i]);
    }
    this.root.updateMatrixWorld(true);
  }

  /**
   * The hands go to something real: he goes down to it as far as it is low,
   * a knee to the ground, and the palm closes on it. Then it comes to the bag.
   */
  private takeUp(p: Take): void {
    const b = this.bones;
    this.root.updateMatrixWorld(true);
    const at = H5.copy(p.at).applyMatrix4(H2.copy(this.root.matrixWorld).invert());
    // in front of him and no farther than an arm and a bow reach
    const flat = Math.hypot(at.x, at.z) || 1;
    const far = clamp(flat, 0.3, 0.78);
    at.x = clamp((at.x / flat) * far, -0.35, 0.35);
    at.z = Math.max(0.28, Math.sqrt(Math.max(0, far * far - at.x * at.x)));
    at.y = clamp(at.y, 0.05, 1.5);
    const ease = (t: number) => t * t * (3 - 2 * t);
    const on = ease(clamp(p.both ? Math.min(p.t / 0.22, (1 - p.t) / 0.12) : Math.min(p.t / 0.42, (1 - p.t) / 0.4), 0, 1));
    const low = clamp((0.85 - at.y) / 0.7, 0, 1) * on;
    // one knee down, the other foot flat in front
    b[HIPS].position.y = this.restHipsY - 0.5 * low;
    b[HIPS].position.z = -0.06 * low;
    b[HIPS].rotation.y = 0.15 * low;
    const mix = (i: number, to: number) => (b[i].rotation.x += (to - b[i].rotation.x) * low);
    mix(THIGH_L, -1.55);
    mix(SHIN_L, 1.55);
    mix(FOOT_L, 0);
    mix(THIGH_R, -0.2);
    mix(SHIN_R, 1.95);
    mix(FOOT_R, 0.55);
    // down to the ground itself the whole back bends
    const deep = clamp((0.45 - at.y) / 0.35, 0, 1);
    b[SPINE].rotation.x += on * (0.1 + (0.45 + 0.4 * deep) * low);
    b[CHEST].rotation.x += on * (0.18 + 0.25 * deep) * low;
    b[NECK].rotation.x -= on * 0.25 * deep * low;
    b[HEAD].rotation.x += on * 0.2;
    this.root.updateMatrixWorld(true);
    const toChest = H3.copy(b[CHEST].matrixWorld).invert().multiply(this.root.matrixWorld);
    const work = p.both ? Math.sin(p.t * 34) : 0;
    const hand = (right: boolean) => {
      const s = right ? -1 : 1;
      H4.copy(at);
      if (p.both) {
        // turning it over: the hands take turns
        H4.x += s * (0.09 + 0.05 * Math.sin(p.t * 21 + s));
        H4.y += 0.05 * Math.max(0, work * s);
        H4.z += 0.05 * Math.sin(p.t * 27 + s * 1.3);
      } else if (p.t > 0.55) H4.lerp(H1.set(0.2, 0.95 - 0.45 * low, 0.16), ease(clamp((p.t - 0.55) / 0.3, 0, 1))); // into the bag at his hip
      this.reach(right ? UARM_R : UARM_L, right ? FARM_R : FARM_L, H4.applyMatrix4(toChest), V2.set(s * 0.5, -1, -0.2), on);
    };
    // the left hand takes it: the right keeps what it holds, unless both are wanted
    hand(false);
    if (p.both) {
      hand(true);
      if (this.blade && this.bladeInHand) this.blade.visible = false;
      if (this.rifle && this.rifleInHands) this.rifle.visible = false;
    }
  }

  /** Where a hand on its path is now, in the chest's space. */
  private handAt(path: Reload['right'], t: number, gun: THREE.Matrix4, toChest: THREE.Matrix4, out: THREE.Vector3): THREE.Vector3 {
    const { a, b, k } = keyed(path, t);
    const at = (key: Reload['right'][number], v: THREE.Vector3) => v.set(key[2], key[3], key[4]).applyMatrix4(key[1] === 'gun' ? gun : toChest);
    return at(a, out).lerp(at(b, H1), k);
  }

  /**
   * Both hands at work on the gun: a reload acted out (`reload` 0..1), or the
   * bolt thrown after a shot. The gun leaves the right hand and is carried by
   * the chest meanwhile, so that the hand is free to go to the bolt or the belt.
   */
  private workGun(reload: number, crouch: number): void {
    const gun = this.rifle;
    if (!gun || !this.rifleInHands) return;
    const feel = FEEL[gun.name as WeaponId];
    const act = reload >= 0 ? RELOADS[gun.name] : undefined;
    let back = 0;
    let turn = gun.name === 'musket' && this.loaded ? 0.85 : 0;
    const cycle = feel?.cycle;
    const c = cycle ? (this.shotT - cycle[2]) / cycle[3] : -1;
    if (act && act.part.length) {
      const { a, b, k } = keyed(act.part, reload);
      back = a[1] + (b[1] - a[1]) * k;
      turn = a[2] + (b[2] - a[2]) * k;
    } else if (cycle && c >= 0 && c < 1) {
      if (gun.name === 'rifle') {
        // lifted, drawn, pushed home, turned down
        turn = cycle[1] * clamp(Math.min((c - 0.18) / 0.16, (0.82 - c) / 0.12), 0, 1);
        back = cycle[0] * clamp(Math.min((c - 0.34) / 0.18, (0.7 - c) / 0.18), 0, 1);
      } else back = cycle[0] * Math.sin(c * Math.PI);
    } else if (gun.name === 'pistol' && !this.loaded) back = 0.032;
    workArm(gun, back, turn);

    const bolt = gun.name === 'rifle' && !act && c >= 0 && c < 1;
    if (!act && !bolt) return;
    const b = this.bones;
    if (act) b[SPINE].rotation.x += act.lean;
    this.root.updateMatrixWorld(true);
    const toChest = H2.copy(b[CHEST].matrixWorld).invert().multiply(this.root.matrixWorld);
    const now = H3.copy(b[CHEST].matrixWorld).invert().multiply(gun.matrixWorld);
    now.decompose(H4, HQ, H5);
    const t = act ? reload : c;
    if (act) {
      const w = clamp(Math.min(t / 0.1, (1 - t) / 0.1), 0, 1);
      const s = Math.sin(act.pitch);
      const k = Math.cos(act.pitch);
      // gun x to his right, its barrel (−y) at the pitch, sights (−z) up; then rolled about the barrel
      const want = M2.makeBasis(V1.set(-1, 0, 0), V2.set(0, -s, -k), V4.set(0, -k, s));
      want.multiply(M.makeRotationY(act.roll));
      want.setPosition(act.at[0], act.at[1] - crouch * 0.4, act.at[2]);
      want.premultiply(toChest).decompose(V1, Q1, V2);
      const e = w * w * (3 - 2 * w);
      H4.lerp(V1, e);
      HQ.slerp(Q1, e);
    } else HQ.multiply(Q1.setFromAxisAngle(V1.set(0, 1, 0), -0.14 * Math.sin(t * Math.PI)));
    this.gunLoose = true;
    b[CHEST].add(gun);
    gun.position.copy(H4);
    gun.quaternion.copy(HQ);
    gun.updateMatrix();
    const held = H3.copy(gun.matrix);
    this.reach(UARM_R, FARM_R, this.handAt(act ? act.right : BOLT_HAND, t, held, toChest, H4), V2.set(-0.7, -1, 0), 1);
    if (act) {
      this.reach(UARM_L, FARM_L, this.handAt(act.left, t, held, toChest, H4), V2.set(0.55, -1, 0), 1);
      b[HEAD].rotation.x += 0.3 * Math.sin(Math.min(1, t * 4, (1 - t) * 4) * Math.PI * 0.5);
    }
  }

  /** Kneeling over a carcass, one hand steadying the hide, the knife drawing long strokes. */
  private carve(work: number): void {
    const b = this.bones;
    const t = work * 5;
    const stroke = Math.sin((t % 1) * Math.PI * 2);
    const twist = Math.sin(t * 2.1);
    // down on a knee in the first moments
    const k = clamp(work / 0.18, 0, 1);
    const low = k * k * (3 - 2 * k);
    b[HIPS].position.y = this.restHipsY - 0.47 * low;
    b[THIGH_L].rotation.x = -1.5 * low;
    b[SHIN_L].rotation.x = 1.55 * low;
    b[THIGH_R].rotation.x = -0.25 * low;
    b[SHIN_R].rotation.x = 1.85 * low;
    b[FOOT_R].rotation.x = 0.5 * low;
    b[SPINE].rotation.x = (0.62 + stroke * 0.05) * low;
    b[CHEST].rotation.y = 0.16 * stroke;
    b[UARM_R].rotation.set(-0.75 - stroke * 0.32, 0, 0.1 + twist * 0.14);
    b[FARM_R].rotation.x = -0.55 + stroke * 0.3;
    b[HAND_R].rotation.set(0.35, 0, twist * 0.35);
    b[UARM_L].rotation.set(-0.95, 0, -0.18);
    b[FARM_L].rotation.x = -0.5 - 0.08 * twist;
    b[HEAD].rotation.x = 0.2;
  }

  /** The ways a dead man goes down, `t` 0..1. */
  private collapse(t: number): void {
    const b = this.bones;
    const e = t * t;
    const way = forward(this.fall) ? 1 : -1;
    const side = this.variant % 2 ? 1 : -1;
    // what gives first: the knees, folding and then sliding out straight
    const buckle = (this.fall === 'fold' || this.fall === 'front' || this.fall === 'lowered' ? 1 : 0.35) * Math.sin(Math.min(1, t * 1.15) * Math.PI);
    b[ROOT].rotation.x = way * e * Math.PI * 0.5;
    b[ROOT].position.y = 0.12 * e;
    b[ROOT].position.z = way * 0.35 * e * (way < 0 ? 1 : -0.4);
    b[HIPS].position.y = this.restHipsY - buckle * 0.34;
    const legs = (l: number, sl: number, r: number, sr: number) => {
      b[THIGH_L].rotation.x = l * e - 1.1 * buckle;
      b[SHIN_L].rotation.x = sl * e + 1.9 * buckle;
      b[THIGH_R].rotation.x = r * e - 1.1 * buckle;
      b[SHIN_R].rotation.x = sr * e + 1.9 * buckle;
    };
    const arms = (lx: number, lz: number, lf: number, rx: number, rz: number, rf: number) => {
      // flung out past where they come to rest
      const k = e + 0.35 * Math.sin(t * Math.PI);
      b[UARM_L].rotation.set(lx * k, 0, lz * k);
      b[FARM_L].rotation.x = lf * e;
      b[UARM_R].rotation.set(rx * k, 0, rz * k);
      b[FARM_R].rotation.x = rf * e;
    };
    if (this.fall === 'back') {
      legs(-0.4, 0.6, -0.1, 0);
      arms(0, 1.1, 0, -0.4, -1.3, 0);
      b[HEAD].rotation.y = 0.6 * e * side;
    } else if (this.fall === 'front') {
      legs(-0.15, 0.3, 0.05, 0.1);
      arms(-2.5, 0.35, -0.9, -0.3, -0.5, -0.4);
      b[HEAD].rotation.y = 1.1 * e * side;
    } else if (this.fall === 'spin') {
      b[HIPS].rotation.y = 0.9 * e * side;
      legs(-0.7, 1.1, 0.1, 0.25);
      arms(-0.9 * side, 1.5, -0.3, 0.9 * side, -0.9, -0.7);
      b[CHEST].rotation.y = 0.5 * Math.sin(t * Math.PI) * side;
      b[HEAD].rotation.y = -0.7 * e * side;
    } else if (this.fall === 'fold') {
      legs(-1.1, 1.9, -0.8, 1.5);
      arms(-0.7, 0.3, -1.5, -0.6, -0.9, -0.6);
      b[HIPS].rotation.z = 0.35 * e * side;
      b[HEAD].rotation.y = 0.8 * e * side;
    } else {
      legs(-0.35, 0.8, -0.05, 0.3);
      arms(-0.5, 0.25, -1.7, 0.1, -0.35, -0.2);
      b[HIPS].rotation.y = 0.4 * e * side;
      b[HEAD].rotation.y = -0.9 * e;
    }
    b[NECK].rotation.x = -0.3 * e * (way < 0 ? 1 : -0.6);
    b[JAW].rotation.x = 0.16 * e;
    for (const l of [LID_L, LID_R]) b[l].rotation.x = 0.55 * e;
  }

  pose(p: PoseInput): void {
    this.shotT += p.dt;
    const feel = this.rifle && this.rifleInHands ? FEEL[this.rifle.name as WeaponId] : undefined;
    this.ejected = Boolean(feel?.eject && this.shotT >= feel.eject[0] && this.shotT - p.dt < feel.eject[0] && p.dead <= 0);
    const kick = feel ? jolt(this.shotT, feel.settle) : 0;
    const busy = feel?.cycle ? feel.cycle[2] + feel.cycle[3] + 0.1 : 0.45;
    this.raise += ((this.rifleInHands && this.shotT < busy ? 1 : 0) - this.raise) * (1 - Math.exp(-p.dt * (this.shotT < busy ? 40 : 7)));
    if (this.raise > p.aim && this.raise > 0.02) p = { ...p, aim: this.raise };
    if (this.gunLoose && this.rifle && this.rifleInHands) this.gunToHand(this.rifle);
    if (this.emptied && !this.tool) {
      if (this.blade) this.blade.visible = true;
      if (this.rifle) this.rifle.visible = true;
    }
    this.emptied = Boolean(p.take?.both);
    if (p.fall) this.fall = p.fall;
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
      this.collapse(Math.min(1, p.dead));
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
    if (p.take && !this.tool) this.takeUp(p.take);
    else if (p.interact > 0 && this.tool) this.tool.name === 'knife' ? this.carve(p.interact) : this.swing(p.interact);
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
      b[HEAD].rotation.x = lerpA(0, -pitch * 0.6, a);
      // the shot goes through the shoulder: a handgun flips up at the wrist, a long gun rocks the chest
      if (kick > 0.01 && feel) {
        if (pistol) {
          b[UARM_R].rotation.x -= feel.rise * 0.55 * kick;
          b[FARM_R].rotation.x -= feel.rise * 0.9 * kick;
        }
        b[CHEST].rotation.x -= feel.back * 1.5 * kick;
        b[CHEST].rotation.y -= feel.back * 1.2 * kick;
        b[HEAD].rotation.x -= feel.back * 0.8 * kick;
      }
      const held = this.rifle?.name;
      if (held === 'bow' && this.shotT < 0.4) {
        // the string hand springs back past the cheek
        const k = Math.sin((this.shotT / 0.4) * Math.PI);
        b[UARM_L].rotation.z += 0.5 * k * a;
        b[FARM_L].rotation.x -= 0.9 * k * a;
        b[CHEST].rotation.y += 0.15 * k * a;
      } else if (held === 'sling' && this.shotT < 0.45) {
        // round over the head and let go, the arm following through
        const k = this.shotT / 0.45;
        b[UARM_R].rotation.x = lerpA(b[UARM_R].rotation.x, k < 0.25 ? -2.9 : -2.9 + (k - 0.25) * 3.2, a * Math.sin(Math.min(1, (1 - k) * 2.5) * Math.PI * 0.5));
        b[CHEST].rotation.y += 0.3 * Math.sin(k * Math.PI) * a;
      }
    }

    // reload of the bow and the sling (the guns have their own: see workGun)
    if (p.reload >= 0 && !(this.rifle && RELOADS[this.rifle.name])) {
      const w = Math.sin(p.reload * Math.PI * 6) * 0.2;
      b[UARM_R].rotation.x = -0.9;
      b[FARM_R].rotation.x = -0.9;
      b[UARM_L].rotation.x = -1.1 + w;
      b[UARM_L].rotation.z = 0.5;
      b[FARM_L].rotation.x = -1.0;
      b[HEAD].rotation.x = 0.35;
    }

    // a blow: one of several, the body behind it and a step into it
    if (p.melee >= 0) {
      const { a, b: z, k } = keyed(CUTS[(p.cut ?? 0) % CUTS.length], p.melee);
      const v = (i: number) => (a[i] as number) + ((z[i] as number) - (a[i] as number)) * k;
      b[UARM_R].rotation.set(v(1), 0, v(2));
      b[FARM_R].rotation.x = v(3);
      b[CHEST].rotation.y = v(4);
      b[SPINE].rotation.x += v(5);
      b[HAND_R].rotation.x = v(6);
      b[HEAD].rotation.y -= v(4) * 0.6;
      const lunge = Math.sin(Math.min(1, p.melee * 1.25) * Math.PI) * (1 - p.crouch * 0.6);
      b[HIPS].position.y -= 0.07 * lunge;
      b[THIGH_L].rotation.x -= 0.5 * lunge;
      b[SHIN_L].rotation.x += 0.55 * lunge;
      b[THIGH_R].rotation.x += 0.28 * lunge;
      b[SHIN_R].rotation.x += 0.2 * lunge;
      // the free arm keeps the guard; on a rifle it drives the stock
      b[UARM_L].rotation.set((p.cut === 4 ? -1.25 : -0.75) * lunge, 0, 0.25);
      b[FARM_L].rotation.x = -0.3 - 1.3 * lunge;
    }

    // from behind: the left hand shuts his mouth and pulls him back, the right draws the blade
    if (p.grab !== undefined && p.grab >= 0) {
      const g = p.grab;
      const on = clamp(Math.min(g / 0.14, (1 - g) / 0.25), 0, 1);
      const draw = clamp((g - 0.34) / 0.2, 0, 1);
      b[UARM_L].rotation.set(-1.5 * on, 0, -0.12 * on);
      b[FARM_L].rotation.set(-1.15 * on, 0.5 * on, 0);
      b[UARM_R].rotation.set(-1.35 * on, 0, (0.5 - 1.25 * draw) * on);
      b[FARM_R].rotation.set((-1.5 + 0.7 * draw) * on, 0, 0);
      b[CHEST].rotation.y = (0.2 - 0.55 * draw) * on;
      b[SPINE].rotation.x += (0.08 - 0.16 * draw) * on;
      // then he goes down with the weight of the man
      const low = clamp((g - 0.6) / 0.3, 0, 1) * on;
      b[HIPS].position.y -= 0.2 * low;
      for (const [th, sh] of [[THIGH_L, SHIN_L], [THIGH_R, SHIN_R]]) {
        b[th].rotation.x -= 0.75 * low;
        b[sh].rotation.x += 1.2 * low;
      }
      b[SPINE].rotation.x += 0.35 * low;
    }
    if (p.held !== undefined && p.held > 0) {
      // pulled back off his balance, clutching at the arm over his mouth
      const h = Math.min(1, p.held * 5);
      const shake = Math.sin(this.life * 46 + p.held * 30) * 0.05;
      b[SPINE].rotation.x = -0.24 * h;
      b[HEAD].rotation.x = -0.5 * h;
      b[UARM_L].rotation.set((-1.5 + shake) * h, 0, 0.25 * h);
      b[FARM_L].rotation.x = -1.95 * h;
      b[UARM_R].rotation.set((-1.35 - shake) * h, 0, -0.3 * h);
      b[FARM_R].rotation.x = (-1.9 + shake) * h;
      b[THIGH_L].rotation.x = -0.35 * h;
      b[SHIN_L].rotation.x = 0.5 * h;
      b[THIGH_R].rotation.x = 0.12 * h;
    }

    if (p.flinch > 0) {
      b[CHEST].rotation.x -= p.flinch * 0.35;
      b[HEAD].rotation.x -= p.flinch * 0.3;
    }
    this.animateFace(p);
    const grabbing = p.grab !== undefined && p.grab >= 0;
    if (p.aim > 0.02 && p.reload < 0 && p.melee < 0 && !grabbing) this.holdLongGun(p.aim, clamp(p.lookPitch, -0.9, 0.9), kick);
    if (p.melee < 0 && !grabbing && !(p.held && p.held > 0)) this.workGun(p.reload, p.crouch);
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
