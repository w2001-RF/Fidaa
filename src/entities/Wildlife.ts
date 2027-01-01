import * as THREE from 'three';
import { L, type Text } from '../i18n';
import type { LootBundle } from '../game/types';
import { angleDiff, clamp } from '../utils/noise';
import { createSeededRandom } from '../utils/random';
import type { CollisionWorld } from '../world/Collision';
import { LIMIT, RING_OUT } from '../world/Lands';
import { ZONES, reserved } from '../world/layout';
import type { Terrain } from '../world/Terrain';
import type { Caller } from '../systems/Audio';
import { Herd, headPlace, newPose, poseBeast, strideOf } from './Beast';

export type Species = 'gazelle' | 'boar' | 'hare';
type AnimalState = 'graze' | 'walk' | 'flee' | 'charge' | 'dead';

type SpeciesDef = {
  name: Text;
  hp: number;
  /** body hit sphere: centre height and radius */
  bodyY: number;
  radius: number;
  walk: number;
  run: number;
  /** distance at which a standing player is noticed in daylight */
  sense: number;
  /** half the distance from the fore to the hind feet, and half its width */
  half: number;
  flank: number;
  /** what a careful skinning yields */
  yield: LootBundle;
  xp: number;
};

export const SPECIES: Record<Species, SpeciesDef> = {
  gazelle: {
    name: L('Dorcas gazelle', 'الغزال'),
    hp: 60,
    bodyY: 0.68,
    radius: 0.42,
    walk: 1.3,
    run: 11,
    sense: 40,
    half: 0.28,
    flank: 0.1,
    yield: { rawMeat: 2, hide: 1, bone: 1, sinew: 1 },
    xp: 12,
  },
  boar: {
    name: L('Wild boar', 'الحلوف'),
    hp: 170,
    bodyY: 0.55,
    radius: 0.5,
    walk: 1.1,
    run: 7.4,
    sense: 18,
    half: 0.34,
    flank: 0.19,
    yield: { rawMeat: 4, hide: 2, bone: 2, sinew: 1 },
    xp: 25,
  },
  hare: {
    name: L('Hare', 'الأرنب'),
    hp: 15,
    bodyY: 0.2,
    radius: 0.2,
    walk: 0.6,
    run: 8.5,
    sense: 13,
    half: 0.12,
    flank: 0.07,
    yield: { rawMeat: 1, hide: 1, sinew: 1 },
    xp: 6,
  },
};

export type Animal = {
  id: string;
  species: Species;
  pos: THREE.Vector3;
  home: THREE.Vector3;
  yaw: number;
  speed: number;
  heading: number;
  state: AnimalState;
  timer: number;
  hp: number;
  phase: number;
  deadT: number;
  respawnAt: number;
  skinned: boolean;
  attackCd: number;
  /** eased: head down to graze, and head up listening */
  grazing: number;
  wary: number;
  slope: number;
  life: number;
  /** build and coat of this one */
  size: number;
  tone: number;
  /** strides since the last puff of dust */
  dust: number;
  /** seconds left of: the first stiff bounds of a gazelle's flight, a boar's threat before it charges, its toss, the stagger of a wound */
  stott: number;
  threat: number;
  toss: number;
  stagger: number;
  /** a hare's next swerve */
  jink: number;
  /** which side it falls on, and what it keeps of its speed as it goes down */
  side: 1 | -1;
  slide: number;
  /** set by Game when the kill has been handled */
  counted: boolean;
};

export type WildlifeContext = {
  playerPos: THREE.Vector3;
  /** posture/skill multiplier from Player.stealthFactor (lower = harder to notice) */
  stealth: number;
  hunterRank: number;
  night: number;
  now: number;
  cameraPos: THREE.Vector3;
  playerDead: boolean;
};

const MAX_DRAW = 140;
/** Head of each, standing: height, how far ahead of the middle, radius of the target. */
const HEADS: Record<Species, [number, number, number]> = { gazelle: headPlace('gazelle', 0.13), boar: headPlace('boar', 0.19), hare: headPlace('hare', 0.09) };

function sphere(o: THREE.Vector3, d: THREE.Vector3, x: number, y: number, z: number, r: number): number {
  const ox = o.x - x;
  const oy = o.y - y;
  const oz = o.z - z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const q = b * b - (ox * ox + oy * oy + oz * oz - r * r);
  return q < 0 ? -1 : -b - Math.sqrt(q);
}

/**
 * Animals of the wilds. A species is one herd: every animal close by in one
 * instanced draw call, every distant one in another (see Beast.ts). Simple steering: graze and wander,
 * flee from the player and from noise, boars charge when hurt or cornered.
 */
export class Wildlife {
  readonly group = new THREE.Group();
  readonly animals: Animal[] = [];
  /** boar contact attack */
  onAttack: ((a: Animal) => void) | null = null;
  /** first time a boar commits to a charge */
  onCharge: ((a: Animal) => void) | null = null;
  /** it calls, snorts or cries out */
  onCall: ((a: Animal, who: Caller, mood: 'call' | 'snort' | 'pain') => void) | null = null;
  /** feet coming down at a run */
  onHoof: ((a: Animal) => void) | null = null;
  /** hooves striking dry ground at a run */
  onDust: ((at: THREE.Vector3, strength: number) => void) | null = null;
  private readonly herds = {} as Record<Species, Herd>;
  private readonly pose = newPose();
  private readonly rng = createSeededRandom(1912);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);

  constructor(
    private readonly terrain: Terrain,
    private readonly collision: CollisionWorld,
  ) {
    this.group.name = 'wildlife';
    const counts: Record<Species, number> = { gazelle: 0, boar: 0, hare: 0 };
    // gazelle herds on the open plains, boars in the hills, hares everywhere in the wilds
    const herds: [Species, number, number, number][] = [
      ['gazelle', -40, -170, 5],
      ['gazelle', 170, -150, 4],
      ['gazelle', -190, -110, 4],
      ['boar', -200, 150, 2],
      ['boar', 190, 60, 2],
      ['boar', 60, 200, 2],
      ['boar', -175, -20, 1],
    ];
    for (const [sp, hx, hz, n] of herds) for (let i = 0; i < n; i += 1) this.spawnNear(sp, hx, hz, 10);
    for (let i = 0, made = 0; i < 300 && made < 12; i += 1) {
      const a = this.rng() * Math.PI * 2;
      const r = 60 + this.rng() * 150;
      if (this.spawnNear('hare', Math.cos(a) * r, Math.sin(a) * r, 0)) made += 1;
    }
    for (const a of this.animals) counts[a.species] += 1;
    for (const sp of Object.keys(SPECIES) as Species[]) {
      const herd = new Herd(sp, Math.max(1, counts[sp]), sp === 'hare' ? 9 : 17, sp !== 'hare');
      this.herds[sp] = herd;
      this.group.add(herd.group);
    }
  }

  private spawnNear(sp: Species, hx: number, hz: number, spread: number): boolean {
    for (let tries = 0; tries < 20; tries += 1) {
      const x = hx + (this.rng() - 0.5) * spread * 2;
      const z = hz + (this.rng() - 0.5) * spread * 2;
      if (!this.walkable(x, z)) continue;
      const pos = new THREE.Vector3(x, this.terrain.getHeight(x, z), z);
      const def = SPECIES[sp];
      this.animals.push({
        id: `${sp}-${this.animals.length}`,
        species: sp,
        pos,
        home: pos.clone(),
        yaw: this.rng() * Math.PI * 2,
        speed: 0,
        heading: this.rng() * Math.PI * 2,
        state: 'graze',
        timer: this.rng() * 4,
        hp: def.hp,
        phase: this.rng() * 10,
        deadT: 0,
        respawnAt: Infinity,
        skinned: false,
        attackCd: 0,
        counted: false,
        grazing: 0,
        wary: 0,
        slope: 0,
        life: this.animals.length * 3.7,
        size: 0.93 + 0.14 * Math.abs(Math.sin(this.animals.length * 12.9)),
        tone: 0.86 + 0.24 * Math.abs(Math.sin(this.animals.length * 7.1)),
        dust: 0,
        stott: 0, threat: 0, toss: 0, stagger: 0, jink: 0, slide: 0,
        side: this.animals.length % 2 ? 1 : -1,
      });
      return true;
    }
    return false;
  }

  /** Open ground away from towns, inside the play area, not too steep. */
  private walkable(x: number, z: number): boolean {
    // the valley and the open lands beyond the ring; not the mountain ring itself, not past the edge
    const r = Math.hypot(x, z);
    if ((r > 222 && r < RING_OUT + 20) || Math.max(Math.abs(x), Math.abs(z)) > LIMIT - 30) return false;
    for (const zn of ZONES) if (Math.hypot(x - zn.x, z - zn.z) < zn.radius + 12) return false;
    if (this.terrain.getSlope(x, z) > 0.75 || reserved(x, z, -3)) return false;
    return !this.collision.blockedAt(x, z, 0.5, this.terrain.getHeight(x, z));
  }

  get alive(): number {
    return this.animals.filter((a) => a.state !== 'dead').length;
  }

  /** Noise scatters animals: gunshots, sprinting, sabotage. */
  hearNoise(at: THREE.Vector3, radius: number): void {
    for (const a of this.animals) {
      if (a.state === 'dead' || a.state === 'charge') continue;
      if (a.pos.distanceTo(at) > radius * 1.4) continue;
      this.flee(a, at, 7 + this.rng() * 4);
    }
  }

  private flee(a: Animal, from: THREE.Vector3, seconds: number): void {
    if (a.state !== 'flee') {
      // a gazelle that sees the danger far off shows it: high stiff bounds before it runs in earnest
      if (a.species === 'gazelle' && a.stagger <= 0 && from.distanceTo(a.pos) > 12) a.stott = 1.9;
      if (a.species === 'gazelle') this.onCall?.(a, 'gazelle', 'snort');
      a.jink = 0.4;
    }
    a.state = 'flee';
    a.timer = seconds;
    a.heading = Math.atan2(a.pos.x - from.x, a.pos.z - from.z) + (this.rng() - 0.5) * 0.6;
  }

  /** Returns true when the hit killed it. */
  takeHit(a: Animal, dmg: number, from: THREE.Vector3): boolean {
    if (a.state === 'dead') return false;
    a.hp -= dmg;
    if (a.hp <= 0) {
      a.state = 'dead';
      a.deadT = 0;
      // it goes down running: the body slides on
      a.slide = a.speed;
      a.speed = 0;
      // away from the blow
      a.side = Math.sin(Math.atan2(from.x - a.pos.x, from.z - a.pos.z) - a.yaw) > 0 ? -1 : 1;
      a.stott = a.threat = a.toss = 0;
      if (a.species === 'hare') this.onCall?.(a, 'hare', 'pain');
      return true;
    }
    a.stagger = 0.7;
    this.onCall?.(a, a.species, 'pain');
    if (a.species === 'boar') {
      if (a.state !== 'charge') this.onCharge?.(a);
      a.state = 'charge';
      a.timer = 9;
    } else this.flee(a, from, 9);
    return false;
  }

  /** Nearest animal hit by a ray: its barrel (a round-ended bar along the body) or its head, which is worth more. */
  hitTest(origin: THREE.Vector3, dir: THREE.Vector3, range: number, skip?: ReadonlySet<unknown>): { animal: Animal; t: number; head: boolean } | null {
    let best: { animal: Animal; t: number; head: boolean } | null = null;
    for (const a of this.animals) {
      if (a.skinned || skip?.has(a)) continue;
      const def = SPECIES[a.species];
      const fx = Math.sin(a.yaw);
      const fz = Math.cos(a.yaw);
      const cy = a.pos.y + (a.state === 'dead' ? def.radius * 0.6 : def.bodyY) + this.hop(a);
      if (a.state !== 'dead') {
        const [hy, hz, hr] = HEADS[a.species];
        const down = 1 - a.grazing * 0.8;
        const t = sphere(origin, dir, a.pos.x + fx * hz * a.size, a.pos.y + this.hop(a) + Math.max(hr, hy * down) * a.size, a.pos.z + fz * hz * a.size, hr);
        if (t >= 0 && t <= range && (!best || t < best.t)) best = { animal: a, t, head: true };
      }
      // the nearest point of the spine's line to the shot
      const ux = origin.x - a.pos.x;
      const uy = origin.y - cy;
      const uz = origin.z - a.pos.z;
      const along = dir.x * fx + dir.z * fz;
      const flat = 1 - along * along;
      const s = flat < 1e-4 ? 0 : ((ux * fx + uz * fz) - along * (ux * dir.x + uy * dir.y + uz * dir.z)) / flat;
      const on = clamp(s, -def.half, def.half);
      const c = this.v.set(a.pos.x + fx * on, cy, a.pos.z + fz * on);
      const ox = origin.x - c.x;
      const oy = origin.y - c.y;
      const oz = origin.z - c.z;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const cc = ox * ox + oy * oy + oz * oz - def.radius * def.radius * 0.72;
      const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > range) continue;
      if (!best || t < best.t) best = { animal: a, t, head: false };
    }
    return best;
  }

  /** Remove a skinned carcass until it respawns. */
  skin(a: Animal, now: number): void {
    a.skinned = true;
    a.respawnAt = now + 240;
  }

  update(dt: number, ctx: WildlifeContext): void {
    for (const a of this.animals) this.think(a, dt, ctx);
    this.draw(ctx);
  }

  private think(a: Animal, dt: number, ctx: WildlifeContext): void {
    const def = SPECIES[a.species];
    if (a.state === 'dead') {
      a.deadT += dt;
      if (a.slide > 0.1) {
        a.pos.x += Math.sin(a.yaw) * a.slide * dt;
        a.pos.z += Math.cos(a.yaw) * a.slide * dt;
        a.slide *= Math.exp(-dt * 3.4);
        this.collision.resolveCircle(a.pos, def.radius * 0.8, 1);
        a.pos.y = this.terrain.getHeight(a.pos.x, a.pos.z);
      }
      if (a.skinned && ctx.now > a.respawnAt && a.home.distanceTo(ctx.playerPos) > 100) this.respawn(a);
      return;
    }
    a.attackCd = Math.max(0, a.attackCd - dt);
    a.timer -= dt;
    a.stott = Math.max(0, a.stott - dt);
    a.threat = Math.max(0, a.threat - dt);
    a.toss = Math.max(0, a.toss - dt);
    a.stagger = Math.max(0, a.stagger - dt);
    const dx = ctx.playerPos.x - a.pos.x;
    const dz = ctx.playerPos.z - a.pos.z;
    const d = Math.hypot(dx, dz);

    // senses: sight/smell scaled by the player's posture, night and Hunter rank
    if (!ctx.playerDead && a.state !== 'flee' && a.state !== 'charge') {
      const range = def.sense * ctx.stealth * (1 - ctx.night * 0.35) * (1 - ctx.hunterRank * 0.08);
      if (d < range) {
        if (a.species === 'boar' && d < 6) {
          this.onCharge?.(a);
          a.state = 'charge';
          a.timer = 8;
          // it stands its ground first: head low, a hoof scraping
          a.threat = 0.75;
        } else this.flee(a, ctx.playerPos, 6 + this.rng() * 5);
      }
    }

    let want = 0;
    if (a.state === 'flee') {
      want = def.run * (a.timer > 1.5 ? 1 : 0.5) * (a.stott > 0 ? 0.62 : 1);
      if (a.species === 'hare' && (a.jink -= dt) <= 0) {
        // doubling back and forth, harder to follow the closer the hunter
        a.jink = 0.3 + this.rng() * 0.45;
        a.heading += (this.rng() < 0.5 ? -1 : 1) * (0.5 + this.rng() * 0.8);
      }
      if (a.timer <= 0) {
        a.state = 'walk';
        a.timer = 3;
      }
    } else if (a.state === 'charge') {
      a.heading = Math.atan2(dx, dz);
      want = a.threat > 0 ? 0 : a.toss > 0 ? def.run * 0.35 : def.run;
      if (d < 1.7 && a.attackCd <= 0 && !ctx.playerDead) {
        a.attackCd = 1.3;
        a.toss = 0.5;
        this.onAttack?.(a);
      }
      if (a.timer <= 0 || d > 45 || ctx.playerDead) this.flee(a, ctx.playerPos, 6);
    } else {
      if (a.timer <= 0) {
        // alternate grazing and short walks around home
        if (a.state === 'graze') {
          a.state = 'walk';
          a.timer = 2 + this.rng() * 4;
          const toHome = Math.atan2(a.home.x - a.pos.x, a.home.z - a.pos.z);
          a.heading = a.pos.distanceTo(a.home) > 25 ? toHome : a.heading + (this.rng() - 0.5) * 2.4;
        } else {
          a.state = 'graze';
          a.timer = 3 + this.rng() * 6;
        }
      }
      want = a.state === 'walk' ? def.walk : 0;
    }
    // wounded: it stumbles, then runs the slower for it
    if (a.stagger > 0) want *= 0.35;
    else if (a.hp < def.hp * 0.5) want *= 0.78;

    a.speed += (want - a.speed) * (1 - Math.exp(-dt * (a.state === 'flee' || a.state === 'charge' ? 6 : 3)));
    if (a.speed > 0.05) {
      const nx = a.pos.x + Math.sin(a.heading) * a.speed * dt;
      const nz = a.pos.z + Math.cos(a.heading) * a.speed * dt;
      if (this.walkable(nx, nz) || a.state === 'charge') {
        a.pos.x = nx;
        a.pos.z = nz;
        this.collision.resolveCircle(a.pos, def.radius * 0.8, 1);
      } else {
        // blocked by a town, cliff or wall: turn away
        a.heading += Math.PI * (0.5 + this.rng() * 0.5);
      }
      a.yaw += angleDiff(a.yaw, a.heading) * Math.min(1, dt * 8);
    }
    a.pos.y = this.terrain.getHeight(a.pos.x, a.pos.z);
    a.life += dt;
    const stride = (dt * a.speed) / strideOf(a.species, a.speed);
    const beat = a.speed > 3 ? 3 : 4;
    if (a.speed > 2 && Math.floor((a.phase + stride) * beat) !== Math.floor(a.phase * beat)) this.onHoof?.(a);
    a.phase += stride;
    a.dust += stride;
    if (a.dust > 0.5 && a.speed > 4) {
      a.dust = 0;
      if (a.pos.distanceTo(ctx.cameraPos) < 60) this.onDust?.(a.pos, a.species === 'hare' ? 0.25 : 0.7);
    }
    const alert = a.state !== 'flee' && a.state !== 'charge' && d < def.sense * 1.5 && !ctx.playerDead;
    // mouthfuls, with the head coming up now and then
    const eat = a.state === 'graze' && !alert && Math.sin(a.life * 0.45) > -0.75 ? 1 : 0;
    a.grazing += (eat - a.grazing) * Math.min(1, dt * 2.5);
    a.wary += ((alert ? 1 : 0) - a.wary) * Math.min(1, dt * 4);
  }

  /**
   * Move an animal (alive, or a skinned carcass) to new grazing ground: the
   * herds follow the player out into the lands instead of staying in the valley.
   */
  relocate(a: Animal, at: THREE.Vector3): void {
    a.home.copy(at);
    this.respawn(a);
  }

  private respawn(a: Animal): void {
    a.pos.copy(a.home);
    a.state = 'graze';
    a.hp = SPECIES[a.species].hp;
    a.skinned = false;
    a.counted = false;
    a.deadT = 0;
    a.respawnAt = Infinity;
    a.timer = 2;
  }

  /** Height of a stotting gazelle's bound. */
  private hop(a: Animal): number {
    return a.stott > 0 ? 0.55 * Math.sin(((a.stott % 0.63) / 0.63) * Math.PI) * Math.min(1, a.stott * 3) : 0;
  }

  private draw(ctx: WildlifeContext): void {
    for (const herd of Object.values(this.herds)) herd.begin();
    let drawn = 0;
    for (const a of this.animals) {
      if (a.skinned || drawn >= MAX_DRAW) continue;
      const far = a.pos.distanceTo(ctx.cameraPos);
      if (far > 150) continue;
      drawn += 1;
      const def = SPECIES[a.species];
      const dead = a.state === 'dead';
      // the legs give, it drops, and the weight settles with a small bounce
      const drop = dead ? clamp(a.deadT / 0.5, 0, 1) : 0;
      const lie = dead ? drop * drop * (3 - 2 * drop) + 0.06 * Math.sin(clamp((a.deadT - 0.5) / 0.3, 0, 1) * Math.PI) * -1 : 0;
      const sin = Math.sin(a.yaw);
      const cos = Math.cos(a.yaw);
      // lie along the hillside: the slope between the hind and the fore feet
      const half = def.half;
      const rise = (this.terrain.getHeight(a.pos.x + sin * half, a.pos.z + cos * half) - this.terrain.getHeight(a.pos.x - sin * half, a.pos.z - cos * half)) / (2 * half);
      a.slope += (Math.atan(clamp(rise, -0.8, 0.8)) - a.slope) * 0.25;
      const tilt = Math.tan(a.slope);
      const ground = far < 40 && !dead ? (x: number, z: number) => this.terrain.getHeight(a.pos.x + x * cos + z * sin, a.pos.z - x * sin + z * cos) - a.pos.y - z * tilt : null;
      const p = poseBeast(a.species, a.phase, dead ? 0 : a.speed, a.grazing, dead ? 0 : a.life, this.pose, ground);
      if (dead) {
        // the legs go limp and the head falls
        for (let i = 0; i < 4; i += 1) {
          p.hip[i] += lie * (i < 2 ? -0.35 : 0.3) * (1 + 0.3 * Math.sin(i * 5 + a.home.x));
          p.knee[i] += lie * (i < 2 ? 0.5 : -0.35);
        }
        p.neck[0] = -0.25 * lie;
        p.neck[1] = 0.35 * lie;
        p.neck[2] = 0.2 * lie;
        p.neck[3] = 0;
        // one last kick
        const kick = a.deadT > 0.7 && a.deadT < 2.2 ? Math.sin((a.deadT - 0.7) * 9) * Math.exp(-(a.deadT - 0.7) * 2.2) : 0;
        p.hip[2] += kick * 0.35;
        p.knee[1] += kick * 0.4;
      } else if (a.stott > 0) {
        // all four legs straight and stiff, back arched, head high
        const up = this.hop(a) / 0.55;
        for (let i = 0; i < 4; i += 1) {
          p.hip[i] = p.hip[i] * (1 - up) + (i < 2 ? -0.12 : 0.18) * up;
          p.knee[i] *= 1 - up * 0.9;
          p.foot[i] = p.foot[i] * (1 - up) + 0.35 * up;
        }
        p.neck[0] = p.neck[0] * (1 - up) - 0.18 * up;
        p.neck[2] = 0.1 * up;
        p.neck[3] = 1.3;
        p.pitch -= 0.16 * Math.cos(((a.stott % 0.63) / 0.63) * Math.PI);
        p.lift += this.hop(a);
      } else if (a.threat > 0 || a.toss > 0) {
        if (a.toss > 0) {
          // tusks in low, then ripped upward
          const t = 1 - a.toss / 0.5;
          const rip = t < 0.3 ? 1 - t / 0.3 : Math.sin(((t - 0.3) / 0.7) * Math.PI) * -1;
          p.neck[0] += 0.5 * rip;
          p.neck[2] += -0.35 * rip;
          p.neck[1] += 0.3 * Math.sin(t * Math.PI) * a.side;
          p.pitch += 0.12 * rip;
        } else {
          const t = a.threat * 9;
          p.neck[0] += 0.38;
          p.neck[1] += 0.12 * Math.sin(t * 0.7);
          // scraping the ground
          p.hip[0] += -0.35 * Math.max(0, Math.sin(t));
          p.knee[0] += 0.6 * Math.max(0, Math.sin(t));
          p.neck[3] = 1.2;
        }
      } else if (a.wary > 0.02) {
        // it has heard something: head up, turned to the hunter
        const to = angleDiff(a.yaw, Math.atan2(ctx.playerPos.x - a.pos.x, ctx.playerPos.z - a.pos.z));
        p.neck[0] = p.neck[0] * (1 - a.wary) - 0.12 * a.wary;
        p.neck[1] = p.neck[1] * (1 - a.wary) + clamp(to, -1, 1) * a.wary;
        p.neck[2] *= 1 - a.wary;
      }
      // running, it pitches over its forelegs as it falls
      const over = dead ? 0.35 * Math.sin(drop * Math.PI) * clamp((a.slide + 1) / 6, 0, 1) : 0;
      const reel = a.stagger > 0 ? 0.14 * Math.sin(a.stagger * 16) * (a.stagger / 0.7) : 0;
      this.e.set(p.pitch + over - a.slope * (1 - lie * 0.5), a.yaw, (Math.PI / 2) * lie * a.side + reel, 'YXZ');
      this.q.setFromEuler(this.e);
      // on its side the carcass rests on its flank, where the animal stood
      const side = def.bodyY * lie * a.side;
      this.v.set(a.pos.x + cos * side, a.pos.y + p.lift + def.flank * lie, a.pos.z - sin * side);
      this.m.compose(this.v, this.q, this.s.setScalar(a.size));
      this.herds[a.species].draw(this.m, p, far, a.tone);
    }
    for (const herd of Object.values(this.herds)) herd.end();
  }
}
