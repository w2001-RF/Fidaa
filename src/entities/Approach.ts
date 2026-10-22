import * as THREE from 'three';
import type { StringKey } from '../i18n';
import { clamp } from '../utils/noise';
import type { CollisionWorld } from '../world/Collision';
import { RUNWAYS, type Runway } from '../world/layout';
import type { Terrain } from '../world/Terrain';
import type { PlaneControls, Ride, Rides } from './Rides';

/**
 * Landing guide and landing assist for the Criquet.
 *
 * Every runway end gets the shallowest glide path (5°–10°) that clears the
 * ground and the buildings under its approach. In flight the guide picks the
 * strip that suits the plane's position and heading (Y picks another), and
 * reads out where it lies, the heading to fly, how far off the centreline and
 * the glide path the plane is, and what to do next. Glowing markers hang along
 * the glide path and a four-light PAPI beside the aim point shows high (white)
 * or low (red).
 *
 * The assist (L) flies the approach: it joins the centreline, slows down,
 * lowers the flaps, follows the glide path, flares, and brakes to a stop. Any
 * control the pilot touches is flown by hand for as long as it is held.
 */
export type ApproachPhase = 'join' | 'intercept' | 'final' | 'flare' | 'rollout';

export type Guidance = {
  runway: Runway;
  glide: number;
  /** horizontal distance to the aim point (m) */
  dist: number;
  /** distance before the aim point along the approach (m; negative past it) */
  along: number;
  /** off the centreline, + to the right of it (m) */
  cross: number;
  /** compass heading to fly now, and the turn to get there (deg, + right) */
  steer: number;
  turn: number;
  /** above (+) or below (-) the glide path (m) */
  high: number;
  /** PAPI: how many of the four lights show white */
  papi: number;
  phase: ApproachPhase;
  advice: StringKey;
  /** ground ahead within a few seconds */
  terrain: boolean;
};

const ENTRY = 1000;
/** approach speeds (m/s): joining the circuit, and on final with full flap */
const V_JOIN = 30;
const V_FINAL = 18;
const GLIDES = [5, 6, 7, 8, 9, 10].map((d) => (d * Math.PI) / 180);
const PAPI_AT = 0.75; // deg either side of the path where the lights change

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** compass heading (deg) of a ride yaw */
function heading(yaw: number): number {
  return ((((Math.PI - yaw) * 180) / Math.PI) % 360 + 360) % 360;
}

export class Approach {
  readonly group = new THREE.Group();
  /** the assist is flying the approach */
  assist = false;
  private glides = new Map<string, number>();
  private seed = NaN;
  private target: Runway | null = null;
  /** Y chose this runway: keep it until the next landing */
  private manual = false;
  private reselectT = 0;
  private flapT = 0;
  private wasFlying = false;
  /** where the approach stands (kept between frames: phases change with some hysteresis) */
  private phase: ApproachPhase = 'join';
  private phaseFor = '';
  /** the assist has had the plane in the air (so a roll on the ground is its landing, not a take-off) */
  private flown = false;
  private readonly gates: THREE.InstancedMesh;
  private readonly papi: THREE.InstancedMesh;
  private papiWhite = -1;
  private placedFor = '';
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly white = new THREE.Color('#fff6e0');
  private readonly red = new THREE.Color('#ff2a1a');
  last: Guidance | null = null;
  /** the assist brought the plane to a stop on this runway (the game reads and clears it) */
  landed: Runway | null = null;

  constructor(
    private readonly terrain: Terrain,
    private readonly collision: CollisionWorld,
  ) {
    this.group.name = 'approach';
    this.group.visible = false;
    const glow = new THREE.MeshBasicMaterial({ color: '#ffcf4a', transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false });
    this.gates = new THREE.InstancedMesh(new THREE.TorusGeometry(3.2, 0.22, 4, 20), glow, 8);
    this.gates.frustumCulled = false;
    this.gates.name = 'approach-gates';
    const lamp = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.papi = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.7, 0.7), lamp, 4);
    this.papi.frustumCulled = false;
    this.papi.name = 'approach-papi';
    for (let i = 0; i < 4; i += 1) this.papi.setColorAt(i, this.red);
    this.group.add(this.gates, this.papi);
  }

  /** The glide path of every runway end that has one (recomputed when the lands change). */
  private prepare(): void {
    if (this.terrain.lands.seed === this.seed) return;
    this.seed = this.terrain.lands.seed;
    this.glides.clear();
    for (const r of RUNWAYS) {
      const g = GLIDES.find((angle) => this.clears(r, angle));
      if (g !== undefined) this.glides.set(r.id, g);
    }
  }

  /** The path at this angle keeps clear of the ground and of anything built under it. */
  private clears(r: Runway, g: number): boolean {
    const tan = Math.tan(g);
    for (let d = 40; d <= ENTRY; d += 10) {
      const x = r.aimX - r.dx * d;
      const z = r.aimZ - r.dz * d;
      if (r.elev + tan * d - this.terrain.getHeight(x, z) < Math.min(25, d * 0.045)) return false;
    }
    this.a.set(r.aimX - r.dx * ENTRY, r.elev + tan * ENTRY - 3, r.aimZ - r.dz * ENTRY);
    this.b.set(r.aimX - r.dx * 60, r.elev + tan * 60 - 2, r.aimZ - r.dz * 60);
    return this.collision.raycast(this.a, this.b) < 0;
  }

  /** Runway ends with a usable glide path. */
  runways(): { runway: Runway; glide: number }[] {
    this.prepare();
    return RUNWAYS.filter((r) => this.glides.has(r.id)).map((runway) => ({ runway, glide: this.glides.get(runway.id) ?? 0 }));
  }

  /** Y: the next strip in the list. */
  cycle(): Runway | null {
    const list = this.runways();
    if (!list.length) return null;
    const i = list.findIndex((l) => l.runway === this.target);
    this.target = list[(i + 1) % list.length].runway;
    this.manual = true;
    this.placedFor = '';
    return this.target;
  }

  /** Point the guide at this runway end (tests). */
  choose(id: string): void {
    this.target = RUNWAYS.find((r) => r.id === id) ?? this.target;
    this.manual = true;
    this.placedFor = '';
  }

  /** The best approach from here: near, and not far round from the way the plane is going. */
  private pick(r: Ride): Runway | null {
    let best: Runway | null = null;
    let score = Infinity;
    const track = r.yaw - r.beta;
    for (const { runway } of this.runways()) {
      const ex = runway.aimX - runway.dx * ENTRY * 0.6;
      const ez = runway.aimZ - runway.dz * ENTRY * 0.6;
      const d = Math.hypot(ex - r.pos.x, ez - r.pos.z);
      const s = d + 500 * (1 - Math.cos(wrap(runway.yaw - track)));
      if (s < (runway === this.target ? score * 1.25 : score)) {
        score = runway === this.target ? s / 1.25 : s;
        best = runway;
      }
    }
    return best;
  }

  /**
   * One frame in the cockpit: choose the runway, work out the guidance and,
   * with the assist on, fly whatever the pilot is not flying. Returns the
   * controls the plane should get.
   */
  update(dt: number, r: Ride, pilot: PlaneControls, rides: Rides): PlaneControls {
    this.prepare();
    if (r.flying && !this.wasFlying && !this.manual) this.target = null;
    this.wasFlying = r.flying;
    this.reselectT -= dt;
    if (!this.manual && r.flying && this.reselectT <= 0) {
      this.reselectT = 1;
      // keep the strip once lined up on it
      const g = this.last;
      if (!(g && g.runway === this.target && (g.phase === 'final' || g.phase === 'flare'))) this.target = this.pick(r);
    }
    if (!this.target) this.target = this.pick(r);
    const rw = this.target;
    if (!rw) {
      this.last = null;
      return pilot;
    }
    const g = this.guide(r, rw);
    this.last = g;
    if (!this.assist) {
      this.flown = false;
      return pilot;
    }
    if (r.flying) this.flown = true;
    if (!r.flying && !(g.phase === 'rollout' && this.flown)) return pilot;
    const out = this.fly(dt, r, rw, g, rides);
    // the pilot's hands win, axis by axis
    if (pilot.throttle) out.throttle = pilot.throttle;
    if (pilot.elevator) out.elevator = pilot.elevator;
    if (pilot.aileron) out.aileron = pilot.aileron;
    if (pilot.rudder) out.rudder = pilot.rudder;
    if (pilot.flaps) out.flaps = pilot.flaps;
    out.trim = pilot.trim;
    out.engine = pilot.engine;
    out.brake = out.brake || pilot.brake;
    if (!r.flying && r.speed < 1) {
      // stopped on the strip: the assist hands back
      this.assist = false;
      this.flown = false;
      this.landed = rw;
      this.manual = false;
    }
    return out;
  }

  private guide(r: Ride, rw: Runway): Guidance {
    const glide = this.glides.get(rw.id) ?? GLIDES[1];
    const rx = r.pos.x - rw.aimX;
    const rz = r.pos.z - rw.aimZ;
    const along = -(rx * rw.dx + rz * rw.dz);
    // right of the centreline looking down the runway: (-dz, dx)
    const cross = -rx * rw.dz + rz * rw.dx;
    const ground = this.terrain.getHeight(r.pos.x, r.pos.z);
    const agl = r.pos.y - ground;
    const track = r.yaw - r.beta;
    const pathY = rw.elev + Math.tan(glide) * Math.max(0, along);
    const high = r.pos.y - pathY;
    const lined = along > 60 && Math.abs(cross) < 40 + along * 0.08 && Math.abs(wrap(track - rw.yaw)) < 0.45;
    // too high to get down before the strip, wide of it, or past it still flying: go round again
    const goAround = (along < 250 && high > 30) || Math.abs(cross) > 70 + Math.max(0, along) * 0.1 || (along < -rw.strip.halfL * 0.8 && agl > 4);
    // a new runway starts its approach from the beginning
    let phase = rw.id === this.phaseFor ? this.phase : 'join';
    this.phaseFor = rw.id;
    if (!r.flying) phase = r.speed > 0.5 && Math.abs(cross) < rw.strip.halfW + 4 ? 'rollout' : 'join';
    else if (phase === 'final' || phase === 'flare') phase = goAround ? 'join' : agl < 5 && along < 200 ? 'flare' : 'final';
    else if (lined && !goAround) phase = 'final';
    else if (phase === 'intercept') phase = along < 150 ? 'join' : 'intercept';
    else phase = along > 350 + Math.abs(cross) * 0.8 ? 'intercept' : 'join';
    this.phase = phase;
    const want = this.desiredTrack(r, rw, along, cross, phase);
    const turn = (-wrap(want - track) * 180) / Math.PI;
    // PAPI: the angle from the aim point up to the plane
    const elevAngle = (Math.atan2(r.pos.y - rw.elev, Math.max(1, along)) * 180) / Math.PI;
    const dev = elevAngle - (glide * 180) / Math.PI;
    const papi = dev > PAPI_AT * 2 ? 4 : dev > PAPI_AT ? 3 : dev > -PAPI_AT ? 2 : dev > -PAPI_AT * 2 ? 1 : 0;
    const terrain = r.flying && phase !== 'flare' && !(phase === 'final' && along < 400) && this.groundAhead(r);
    let advice: StringKey;
    if (terrain) advice = 'ap.terrain';
    else if (phase === 'rollout') advice = 'ap.brake';
    else if (phase === 'flare') advice = 'ap.flare';
    else if (phase === 'final') {
      if (r.flapNotch < 3 && r.speed < 34) advice = 'ap.flaps';
      else if (r.speed > 28) advice = 'ap.slow';
      else if (high > 12) advice = 'ap.high';
      else if (high < -10) advice = 'ap.low';
      else advice = 'ap.onPath';
    } else if (phase === 'intercept') advice = 'ap.intercept';
    else advice = 'ap.join';
    return { runway: rw, glide, dist: Math.hypot(rx, rz), along, cross, steer: heading(want), turn, high, papi, phase, advice, terrain };
  }

  /**
   * The track to fly: to the start of the approach, then toward a point on
   * the centreline some way ahead (pursuit: it closes on the line without
   * swinging across it).
   */
  private desiredTrack(r: Ride, rw: Runway, along: number, cross: number, phase: ApproachPhase): number {
    if (phase === 'join') {
      const ex = rw.aimX - rw.dx * ENTRY;
      const ez = rw.aimZ - rw.dz * ENTRY;
      return Math.atan2(ex - r.pos.x, ez - r.pos.z);
    }
    const ahead = phase === 'intercept' ? 150 + Math.abs(cross) * 0.15 : phase === 'rollout' ? 40 : 160;
    const t = along - ahead;
    return Math.atan2(rw.aimX - rw.dx * t - r.pos.x, rw.aimZ - rw.dz * t - r.pos.z);
  }

  /** Ground within ~8 s along the flight path. */
  private groundAhead(r: Ride): boolean {
    const track = r.yaw - r.beta;
    const horiz = r.speed * Math.cos(r.gamma);
    for (let t = 2; t <= 8; t += 2) {
      const x = r.pos.x + Math.sin(track) * horiz * t;
      const z = r.pos.z + Math.cos(track) * horiz * t;
      const y = r.pos.y + r.vy * t;
      if (y < this.terrain.getHeight(x, z) + 8) return true;
    }
    return false;
  }

  /** The assist's hands on the controls. */
  private fly(dt: number, r: Ride, rw: Runway, g: Guidance, rides: Rides): PlaneControls {
    const out: PlaneControls = { throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false, flaps: 0, trim: 0, engine: false };
    const track = r.yaw - r.beta;
    const want = this.desiredTrack(r, rw, g.along, g.cross, g.phase);
    if (g.phase === 'rollout' || !r.flying) {
      // hold the centreline with the rudder, power off, brakes once the tail is down
      out.throttle = -1;
      out.elevator = 1;
      out.rudder = clamp(-wrap(want - r.yaw) * 3, -1, 1);
      out.brake = r.speed < 16;
      return out;
    }
    const agl = r.pos.y - this.terrain.getHeight(r.pos.x, r.pos.z);
    const tan = Math.tan(g.glide);
    // ---- the vertical path
    let gamma: number;
    let speed = V_JOIN;
    let notch = 0;
    if (g.phase === 'final' || g.phase === 'flare') {
      gamma = -g.glide + clamp(-g.high * 0.02, -0.07, 0.07);
      notch = g.along < ENTRY * 0.9 ? 3 : 2;
      speed = notch === 3 ? V_FINAL : 25;
      if (g.phase === 'flare') {
        // round out: the sink eases off in proportion to the height left, to about 1 m/s at the wheels
        gamma = Math.max(-g.glide, -(1.1 + agl * 0.45) / Math.max(8, r.speed));
        // floating down the strip: put her down firmly while there is room to stop
        if (g.along < -rw.strip.halfL * 0.6) gamma = Math.min(gamma, -1.8 / Math.max(8, r.speed));
        speed = 0;
      }
    } else {
      // join at the height of the start of the approach, well clear of the ground below and ahead;
      // turning in toward the centreline, stay near the glide path with a shorter look ahead
      const look = g.phase === 'intercept' ? 300 : 800;
      let ahead = -Infinity;
      for (let d = 0; d <= look; d += 100) ahead = Math.max(ahead, this.terrain.getHeight(r.pos.x + Math.sin(track) * d, r.pos.z + Math.cos(track) * d));
      const y = Math.max(rw.elev + tan * Math.min(ENTRY, Math.max(150, g.along)), ahead + (g.phase === 'intercept' ? 35 : 55));
      gamma = clamp((y - r.pos.y) * 0.02, -0.1, 0.2);
      notch = g.phase === 'intercept' && g.along < ENTRY * 1.4 ? 1 : 0;
      // a hard climb at the best-climb speed
      speed = y - r.pos.y > 20 ? 25 : notch ? 27 : V_JOIN;
    }
    if (g.terrain) gamma = Math.max(gamma, 0.2);
    // ---- the turn: bank toward the wanted track; wings level close to the ground or climbing away from it
    const bankMax = agl < 12 ? 0.08 : g.terrain ? 0.15 : agl < 40 ? 0.25 : 0.5;
    const roll = clamp(-wrap(want - track) * 1.8, -bankMax, bankMax);
    const c = rides.autopilot(r, gamma, roll, speed);
    out.elevator = c.elevator;
    out.aileron = c.aileron;
    out.throttle = c.throttle;
    // the rudder takes out any sideslip
    out.rudder = clamp(r.beta * 4, -1, 1);
    // ---- flaps, a notch at a time while slow enough for them
    this.flapT -= dt;
    if (this.flapT <= 0 && notch !== r.flapNotch && (notch < r.flapNotch || r.speed < 34)) {
      out.flaps = notch > r.flapNotch ? 1 : -1;
      this.flapT = 1.2;
    }
    return out;
  }

  /** Glide-path markers and the PAPI for the runway in the guide; hidden on the ground. */
  updateMarkers(show: boolean): void {
    const g = this.last;
    this.group.visible = show && g !== null;
    if (!this.group.visible || !g) return;
    const rw = g.runway;
    if (this.placedFor !== rw.id) {
      this.placedFor = rw.id;
      const tan = Math.tan(g.glide);
      this.e.set(0, rw.yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      for (let i = 0; i < 8; i += 1) {
        const d = 150 + i * 110;
        this.v.set(rw.aimX - rw.dx * d, rw.elev + tan * d, rw.aimZ - rw.dz * d);
        this.s.setScalar(1 + d / 500);
        this.m.compose(this.v, this.q, this.s);
        this.gates.setMatrixAt(i, this.m);
      }
      this.gates.instanceMatrix.needsUpdate = true;
      this.s.setScalar(1);
      // the lights stand left of the runway abeam the aim point, in a row across it
      const lx = rw.dz;
      const lz = -rw.dx;
      for (let i = 0; i < 4; i += 1) {
        const off = rw.strip.halfW + 4 + i * 2.2;
        const x = rw.aimX + lx * off;
        const z = rw.aimZ + lz * off;
        this.v.set(x, this.terrain.getHeight(x, z) + 0.6, z);
        this.m.compose(this.v, this.q, this.s);
        this.papi.setMatrixAt(i, this.m);
      }
      this.papi.instanceMatrix.needsUpdate = true;
      this.papiWhite = -1;
    }
    if (g.papi !== this.papiWhite) {
      this.papiWhite = g.papi;
      // the outer lights turn white first
      for (let i = 0; i < 4; i += 1) this.papi.setColorAt(i, 3 - i < g.papi ? this.white : this.red);
      if (this.papi.instanceColor) this.papi.instanceColor.needsUpdate = true;
    }
  }

  /** Back to choosing the strip by itself (after a landing, a crash or leaving the plane). */
  reset(): void {
    this.assist = false;
    this.manual = false;
    this.target = null;
    this.last = null;
    this.group.visible = false;
  }
}
