import * as THREE from 'three';
import type { Input } from '../core/Input';
import { SKILL_ORDER, WEAPONS, emptyInventory, type Skill, type Upgrade, type WeaponId } from '../game/Items';
import type { ItemId } from '../game/types';
import type { Text } from '../i18n';
import { clamp, dampAngle } from '../utils/noise';
import type { CollisionWorld } from '../world/Collision';
import type { Terrain } from '../world/Terrain';
import { CharacterRig, fallOf, type Fall, type Take } from './CharacterRig';

export type Weapon = WeaponId;
export type { Skill };
export type DeathCause = { kind: 'thirst' | 'hunger' | 'shot' | 'melee' | 'crash' | 'impact' | 'fall'; by?: Text };

/** A takedown from behind, start to end (s): the blade is drawn across at about a third of it. */
const GRAB_TIME = 1.55;
/** Highest ledge the feet climb without a jump (m): kerbs, steps, low walls, a crate's lip. */
const STEP = 0.45;
/** Landing speeds (m/s): a thud from here, and it hurts from here (about a 4 m drop). */
const LAND_LOUD = 7;
const LAND_HURT = 11;
/** How hard a slope too steep to climb sheds the body downhill (m/s²). */
const SHED = 40;
/** What can be climbed (collider tags), how high, and how fast (m/s up, across the top, down). */
const CLIMBABLE: ReadonlySet<string> = new Set(['wall', 'fence']);
const CLIMB_MAX = 11;
const CLIMB_UP = 1.8;
const CLIMB_ACROSS = 1.4;
const CLIMB_DOWN = 2.6;

type Climb = { pts: THREE.Vector3[]; speeds: number[]; i: number };

export const TUNING = {
  runSpeed: 3.5,
  crouchSpeed: 1.7,
  sprintSpeed: 6.3,
  aimSpeed: 2.0,
  accel: 14,
  jumpSpeed: 5.2,
  gravity: 16,
  radius: 0.36,
  height: 1.78,
  hungerPerSec: 100 / 720,
  thirstPerSec: 100 / 480,
  sprintStaminaPerSec: 16,
  staminaRegen: 22,
  clipSize: 5,
  waterCharges: 4,
};

export const XP_LEVELS = [0, 60, 150, 280, 450, 680, 960, 1300, 1700, 2150, 2650, 3200, 3800, 4450, 5150, 5900, 6700, 7550];

/**
 * The fidāʾī: movement, survival meters, inventory, weapons and progression.
 * Combat resolution lives in Combat; Player only owns its own state.
 */
export class Player {
  readonly rig = new CharacterRig('fidai', { rifle: true });
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  /** first-person view: the body always faces where the camera looks */
  firstPerson = false;
  vy = 0;
  grounded = true;
  crouched = false;
  crouchAmt = 0;
  sprinting = false;
  aiming = false;
  aimAmt = 0;
  moveSpeed = 0;

  health = 100;
  stamina = 100;
  hunger = 85;
  thirst = 70;
  dead = false;
  deathT = 0;
  causeOfDeath: DeathCause = { kind: 'shot' };
  lastDamageAt = -99;
  healPool = 0;
  flinch = 0;
  flash = 0;

  weapon: Weapon = 'blade';
  readonly owned = new Set<WeaponId>(['blade', 'rifle']);
  readonly clips: Record<WeaponId, number> = { blade: 0, rifle: 3, pistol: 0, musket: 0, smg: 0, sling: 0, shotgun: 0, crossbow: 0, bow: 0 };
  readonly upgrades = new Set<Upgrade>();
  meleeT = -1;
  meleeHitDone = false;
  /** which blow it is, each following from the last */
  cut = 0;
  /** taking a guard from behind: -1, or 0..1 */
  grabT = -1;
  /** up (+) or down (-): where he points the gun, set by the game from the view */
  lookPitch = 0;
  /** what the hands are reaching for (world), and whether both are at it */
  readonly reachAt = new THREE.Vector3();
  reaching: 'one' | 'both' | null = null;
  /** the last of the gesture once the thing is taken: -1, or 0.55..1 */
  private stowT = -1;
  private fall: Fall = 'back';
  fireCooldown = 0;
  reloadT = -1;
  interactT = 0;

  inventory: Record<ItemId, number> = { ...emptyInventory(), francs: 40, bread: 1, dates: 2, ammo: 7, water: 1, cloth: 1 };
  xp = 0;
  level = 1;
  skillPoints = 0;
  skills = Object.fromEntries(SKILL_ORDER.map((k) => [k, 0])) as Record<Skill, number>;

  /** Footstep event fired by the animation phase */
  onFootstep: ((surfaceLoud: number) => void) | null = null;
  private stepPhase = 0;
  /** a climb under way: waypoints up the face, across the top and down the far side */
  private climb: Climb | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly move = new THREE.Vector2();

  /** Let go of a climb (a teleport, a respawn, getting on a ride). */
  stopClimb(): void {
    this.climb = null;
  }

  /** Climbing a wall or fence (no fighting, no other moves until it ends). */
  get climbing(): boolean {
    return this.climb !== null;
  }

  /**
   * Start up the wall or fence in front, if there is one within reach: a
   * vault for a fence, a real climb for a rampart, its cost in stamina by
   * height. Up the near face, across the top, and down the far side, unless
   * something stands there (a house against the wall), when the climb ends
   * standing on top.
   */
  private startClimb(dx: number, dz: number, terrain: Terrain, collision: CollisionWorld): boolean {
    const len = Math.hypot(dx, dz);
    if (len < 0.1) return false;
    const r = TUNING.radius;
    const hit = collision.climbable(this.pos.x, this.pos.z, dx / len, dz / len, r + 0.35, this.pos.y, CLIMBABLE);
    if (!hit) return false;
    const { box: c, nx, nz } = hit;
    const top = c.y1 + 0.02;
    const rise = top - this.pos.y;
    const cost = 6 + rise * 2.5;
    if (rise > CLIMB_MAX || this.stamina < cost) return false;
    this.stamina -= cost;
    // the point of the wall's centre line straight ahead
    const off = (this.pos.x - c.x) * nx + (this.pos.z - c.z) * nz;
    const ax = this.pos.x - nx * off;
    const az = this.pos.z - nz * off;
    const half = Math.min(c.hx, c.hz);
    const nearX = ax - nx * (half + r * 0.8);
    const nearZ = az - nz * (half + r * 0.8);
    const farX = ax + nx * (half + r + 0.15);
    const farZ = az + nz * (half + r + 0.15);
    const farY = Math.max(terrain.getHeight(farX, farZ), collision.supportAt(farX, farZ, top, 0, r * 0.4));
    const over = !collision.blockedAt(farX, farZ, r, farY) && Math.abs(farY - top) < CLIMB_MAX + 2;
    // a low fence is vaulted, a rampart is climbed hand over hand
    const k = rise < 2 ? 1.7 : 1;
    const pts = [new THREE.Vector3(nearX, this.pos.y, nearZ), new THREE.Vector3(nearX, top, nearZ), new THREE.Vector3(ax, top, az)];
    const speeds = [3, CLIMB_UP * k, CLIMB_ACROSS * k];
    if (over) {
      pts.push(new THREE.Vector3(farX, top, farZ), new THREE.Vector3(farX, farY, farZ));
      speeds.push(CLIMB_ACROSS * k, CLIMB_DOWN * k);
    }
    this.climb = { pts, speeds, i: 0 };
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.grounded = false;
    this.crouched = false;
    this.sprinting = false;
    return true;
  }

  private advanceClimb(dt: number): void {
    const c = this.climb as Climb;
    let left = dt;
    while (left > 0 && c.i < c.pts.length) {
      const to = c.pts[c.i];
      const d = this.pos.distanceTo(to);
      const step = c.speeds[c.i] * left;
      if (step >= d) {
        this.pos.copy(to);
        left -= d / c.speeds[c.i];
        c.i += 1;
      } else {
        this.pos.lerp(to, step / d);
        left = 0;
      }
    }
    this.vel.set(0, 0, 0);
    this.vy = 0;
    if (c.i >= c.pts.length) {
      this.climb = null;
      this.grounded = true;
    }
  }

  /** Rounds in the current weapon's magazine. */
  get clip(): number {
    return this.clips[this.weapon];
  }

  set clip(v: number) {
    this.clips[this.weapon] = v;
  }

  get gun() {
    return WEAPONS[this.weapon].gun ?? null;
  }

  get waterCharges(): number {
    return this.upgrades.has('bigSkin') ? 7 : TUNING.waterCharges;
  }

  get reloadTime(): number {
    return (this.gun?.reload ?? 1) * (1 - this.skills.marksman * 0.07);
  }

  get maxHealth(): number {
    return 100 + this.skills.endurance * 15;
  }

  get maxStamina(): number {
    return 100 + this.skills.endurance * 20;
  }

  get group(): THREE.Group {
    return this.rig.root;
  }

  spawn(at: THREE.Vector3, yaw: number): void {
    this.climb = null;
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.vy = 0;
    this.dead = false;
    this.deathT = 0;
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.meleeT = -1;
    this.grabT = -1;
    this.stowT = -1;
    this.reaching = null;
    this.reloadT = -1;
    this.flinch = 0;
    this.crouched = false;
    this.aiming = false;
    this.setWeapon('blade');
    this.syncTransform();
  }

  setWeapon(w: Weapon): void {
    if (!this.owned.has(w)) return;
    if (w !== this.weapon) this.reloadT = -1;
    this.weapon = w;
    if (w === 'blade') {
      this.rig.holsterRifle();
      this.rig.drawBlade();
    } else {
      this.rig.sheathBlade();
      this.rig.equipGun(w);
      this.rig.drawRifle();
    }
  }

  /** Movement + survival tick. `blocked` = menus/dialogue, no gameplay input. */
  update(dt: number, input: Input, cameraYaw: number, terrain: Terrain, collision: CollisionWorld, blocked: boolean, now: number): void {
    if (this.dead) {
      this.deathT += dt;
      this.rig.pose({ dt, speed: 0, crouch: 0, aim: 0, melee: -1, flinch: 0, dead: Math.min(1, this.deathT * 1.6), fall: this.fall, sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: 0 });
      this.syncTransform();
      return;
    }

    // ---- intents
    this.move.set(0, 0);
    if (!blocked) {
      if (input.isHeld('forward')) this.move.y += 1;
      if (input.isHeld('back')) this.move.y -= 1;
      if (input.isHeld('left')) this.move.x -= 1;
      if (input.isHeld('right')) this.move.x += 1;
      if (input.wasPressed('crouch')) this.crouched = !this.crouched;
    }
    if (this.move.lengthSq() > 1) this.move.normalize();
    const moving = this.move.lengthSq() > 0.01;
    this.aiming = !blocked && input.isHeld('aim') && this.reloadT < 0;
    const wantSprint = !blocked && input.isHeld('sprint') && moving && !this.aiming && this.stamina > 2 && this.move.y > -0.2;
    this.sprinting = wantSprint;
    if (this.sprinting && this.crouched) this.crouched = false;

    // ---- speed
    let target = TUNING.runSpeed;
    if (this.crouched) target = TUNING.crouchSpeed;
    if (this.aiming) target = Math.min(target, TUNING.aimSpeed);
    if (this.sprinting) target = TUNING.sprintSpeed;
    if (this.hunger <= 0 || this.thirst <= 0) target *= 0.8;
    if (this.meleeT >= 0) target *= 0.5;
    if (this.grabT >= 0) target = 0;

    // camera-relative direction: forward = -Z rotated by cameraYaw
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const fx = -sin;
    const fz = -cos;
    const rx = cos;
    const rz = -sin;
    const dx = fx * this.move.y + rx * this.move.x;
    const dz = fz * this.move.y + rz * this.move.x;
    const k = 1 - Math.exp(-TUNING.accel * dt);
    this.vel.x += (dx * target - this.vel.x) * k;
    this.vel.z += (dz * target - this.vel.z) * k;

    // ---- facing
    if (this.firstPerson || this.aiming || this.weapon !== 'blade' && input.isHeld('attack')) {
      this.yaw = dampAngle(this.yaw, cameraYaw + Math.PI, 20, dt);
    } else if (moving) {
      this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 11, dt);
    }

    // ---- climbing: Space while pushing into a wall or fence goes up it, and over when the far side is clear
    if (!this.climb && !blocked && input.wasPressed('jump') && this.grounded && this.move.y > 0.3) this.startClimb(dx, dz, terrain, collision);
    if (this.climb) {
      this.advanceClimb(dt);
    } else {
      // ---- jump & gravity
      if (!blocked && input.wasPressed('jump') && this.grounded && !this.crouched && this.stamina > 10) {
        this.vy = TUNING.jumpSpeed;
        this.grounded = false;
        this.stamina -= 8;
      }
      this.vy -= TUNING.gravity * dt;

      // steep slopes: no walking up them (the uphill part of the velocity goes), and they shed you downhill
      if (terrain.getSlope(this.pos.x, this.pos.z) > 1.15) {
        terrain.normalAt(this.pos.x, this.pos.z, this.tmp);
        const h = Math.hypot(this.tmp.x, this.tmp.z) || 1;
        const into = (this.vel.x * this.tmp.x + this.vel.z * this.tmp.z) / h;
        if (into < 0) {
          this.vel.x -= (this.tmp.x / h) * into;
          this.vel.z -= (this.tmp.z / h) * into;
        }
        this.vel.x += (this.tmp.x / h) * SHED * dt;
        this.vel.z += (this.tmp.z / h) * SHED * dt;
      }

      // move in sub-steps no longer than half the body's radius, so a long frame
      // (a hitch, a slow machine) can never carry the body through a thin wall
      const height = this.crouched ? 1.1 : TUNING.height;
      const x0 = this.pos.x;
      const z0 = this.pos.z;
      const span = Math.hypot(this.vel.x, this.vel.z) * dt;
      const steps = Math.min(8, Math.max(1, Math.ceil(span / (TUNING.radius * 0.5))));
      let touched = false;
      for (let s = 0; s < steps; s += 1) {
        this.pos.x += (this.vel.x * dt) / steps;
        this.pos.z += (this.vel.z * dt) / steps;
        touched = collision.resolveCircle(this.pos, TUNING.radius, height) || touched;
      }
      // against a wall the body slides along it: what is left of the velocity is the motion that happened
      // (a wall only takes speed away: being pushed out of something, after a teleport or a respawn, adds none)
      if (touched && dt > 0) {
        const before = Math.hypot(this.vel.x, this.vel.z);
        const mx = (this.pos.x - x0) / dt;
        const mz = (this.pos.z - z0) / dt;
        const after = Math.hypot(mx, mz);
        const k = after > before ? before / after : 1;
        this.vel.x = mx * k;
        this.vel.z = mz * k;
      }
      // (the mountain ring is left by its passes; the game keeps the player inside the lands' edge)

      // ---- vertical: the ground is the terrain or the top of something low enough to step or jump onto
      const fallSpeed = this.vy;
      this.pos.y += this.vy * dt;
      const feet = Math.max(this.pos.y, this.pos.y - this.vy * dt);
      const ground = Math.max(terrain.getHeight(this.pos.x, this.pos.z), collision.supportAt(this.pos.x, this.pos.z, feet, STEP, TUNING.radius * 0.4));
      // walking or running downhill the feet follow the ground instead of skipping off it
      const snap = this.grounded && this.vy <= 0 ? STEP + span * 1.5 : 0;
      if (this.pos.y <= ground + snap) {
        if (!this.grounded) this.land(-fallSpeed, now);
        this.pos.y = ground;
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    }

    this.moveSpeed = Math.hypot(this.vel.x, this.vel.z);

    // ---- stamina & survival
    if (this.sprinting) this.stamina = Math.max(0, this.stamina - TUNING.sprintStaminaPerSec * dt);
    else if (this.meleeT < 0) this.stamina = Math.min(this.maxStamina, this.stamina + TUNING.staminaRegen * dt * (this.hunger > 20 ? 1 : 0.4));
    const hardy = 1 - this.skills.survivalist * 0.12;
    this.hunger = Math.max(0, this.hunger - TUNING.hungerPerSec * dt * hardy * (this.sprinting ? 1.4 : 1));
    this.thirst = Math.max(0, this.thirst - TUNING.thirstPerSec * dt * hardy * (this.sprinting ? 1.7 : 1));
    if (this.hunger <= 0 || this.thirst <= 0) {
      this.damage(1.25 * dt, { kind: this.thirst <= 0 ? 'thirst' : 'hunger' }, now, false);
    } else if (this.hunger > 40 && this.thirst > 40 && now - this.lastDamageAt > 8) {
      this.health = Math.min(this.maxHealth, this.health + 0.9 * dt);
    }
    if (this.healPool > 0) {
      const h = Math.min(this.healPool, 7 * dt);
      this.healPool -= h;
      this.health = Math.min(this.maxHealth, this.health + h);
    }

    // ---- timers
    this.crouchAmt += ((this.crouched ? 1 : 0) - this.crouchAmt) * (1 - Math.exp(-10 * dt));
    this.aimAmt += ((this.aiming && this.weapon !== 'blade' ? 1 : 0) - this.aimAmt) * (1 - Math.exp(-14 * dt));
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.flinch = Math.max(0, this.flinch - dt * 3);
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.meleeT >= 0) {
      this.meleeT += dt / 0.55;
      if (this.meleeT >= 1) this.meleeT = -1;
    }
    if (this.grabT >= 0) {
      this.grabT += dt / GRAB_TIME;
      if (this.grabT >= 1) this.grabT = -1;
    }
    if (this.stowT >= 0) {
      this.stowT += dt / 1.1;
      if (this.stowT >= 1 || this.moveSpeed > 2.5) this.stowT = -1;
    }
    const gun = this.gun;
    if (this.reloadT >= 0 && gun) {
      this.reloadT += dt / this.reloadTime;
      if (this.reloadT >= 1) {
        this.reloadT = -1;
        const need = gun.clip - this.clip;
        const take = gun.infinite ? need : Math.min(need, this.inventory[gun.ammo]);
        this.clip += take;
        if (!gun.infinite) this.inventory[gun.ammo] -= take;
      }
    } else if (!gun) this.reloadT = -1;

    // ---- footsteps
    const prev = this.stepPhase;
    this.stepPhase += dt * this.moveSpeed / 1.1;
    if (this.grounded && Math.floor(prev) !== Math.floor(this.stepPhase) && this.moveSpeed > 0.6) {
      this.onFootstep?.(this.sprinting ? (this.skills.stealth >= 3 ? 0.7 : 1) : this.crouched ? 0.25 : 0.6);
    }

    this.rig.setFlash(this.flash);
    this.rig.loaded = this.clip > 0 && this.reloadT < 0;
    // reaching for it while the key is held, then into the bag
    const t = this.stowT >= 0 ? this.stowT : this.interactT > 0 && !this.climb ? (this.reaching === 'both' ? 0.1 + this.interactT * 0.78 : this.interactT * 0.55) : -1;
    if (t >= 0 && this.reaching) this.taking = { at: this.reachAt, t, both: this.reaching === 'both' && this.stowT < 0 };
    else this.taking = null;
    this.rig.pose({
      dt,
      speed: this.moveSpeed,
      crouch: this.crouchAmt,
      aim: this.aimAmt,
      melee: this.meleeT,
      flinch: this.flinch,
      dead: 0,
      sitting: false,
      lookPitch: this.lookPitch,
      talk: 0,
      reload: this.reloadT,
      interact: this.climb ? 1 : this.interactT,
      cut: this.cut,
      grab: this.grabT,
      take: this.taking,
    });
    this.syncTransform();
  }

  private taking: Take | null = null;

  /** It is in his hand: put it away. */
  stow(at: THREE.Vector3, from: number): void {
    this.reachAt.copy(at);
    this.reaching = 'one';
    this.stowT = from;
  }

  /** Busy with both hands at something that is not a weapon. */
  get handsFull(): boolean {
    return this.stowT >= 0 || this.grabT >= 0;
  }

  syncTransform(): void {
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.set(0, this.yaw, 0);
  }

  /** Feet back on the ground at `speed` (m/s, downward): a thud when heavy, and a hard fall hurts. */
  private land(speed: number, now: number): void {
    if (speed > LAND_LOUD) this.onFootstep?.(1.4);
    if (speed > LAND_HURT) this.damage((speed - LAND_HURT) * 9, { kind: 'fall' }, now);
  }

  damage(amount: number, cause: DeathCause, now: number, flinch = true, from: THREE.Vector3 | null = null): void {
    if (this.dead) return;
    if (this.upgrades.has('hideVest') && (cause.kind === 'shot' || cause.kind === 'melee')) amount *= 0.8;
    this.health -= amount;
    this.lastDamageAt = now;
    if (flinch) {
      this.flinch = 1;
      this.flash = 1;
    }
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
      this.deathT = 0;
      this.causeOfDeath = cause;
      const how = cause.kind === 'shot' ? 'bullet' : cause.kind === 'melee' ? 'butt' : null;
      this.fall = how && from ? fallOf(how, this.yaw, Math.atan2(from.x - this.pos.x, from.z - this.pos.z), false, Math.round(now * 10)) : how ? 'back' : 'fold';
    }
  }

  /** Head-ish point other characters aim at / look for. */
  chestPoint(target: THREE.Vector3): THREE.Vector3 {
    return target.set(this.pos.x, this.pos.y + (this.crouched ? 0.85 : 1.3), this.pos.z);
  }

  headPoint(target: THREE.Vector3): THREE.Vector3 {
    return target.set(this.pos.x, this.pos.y + (this.crouched ? 1.15 : 1.65), this.pos.z);
  }

  gainXp(amount: number): boolean {
    this.xp += amount;
    let leveled = false;
    while (this.level < XP_LEVELS.length && this.xp >= XP_LEVELS[this.level]) {
      this.level += 1;
      this.skillPoints += 1;
      leveled = true;
    }
    return leveled;
  }

  xpProgress(): number {
    if (this.level >= XP_LEVELS.length) return 1;
    const a = XP_LEVELS[this.level - 1];
    const b = XP_LEVELS[this.level];
    return clamp((this.xp - a) / (b - a), 0, 1);
  }

  /** Detection multiplier from posture and skill (environment applied by AI). */
  stealthFactor(): number {
    let f = 1;
    if (this.crouched) f *= 0.55;
    if (this.sprinting && this.skills.stealth < 3) f *= 1.35;
    f *= 1 - this.skills.stealth * 0.09;
    if (this.upgrades.has('hillCloak')) f *= 0.85;
    return f;
  }
}
