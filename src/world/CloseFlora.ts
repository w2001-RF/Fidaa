import * as THREE from 'three';
import { arganClose, boulderClose, floraMaterial, handOver, oliveClose, palmClose, pearClose, tussockClose, type Close } from '../assets/Flora';
import { rockMaterial } from '../render/ground';
import { Noise2D } from '../utils/noise';
import type { CollisionWorld } from './Collision';
import { LIMIT, RING_OUT, trackDist } from './Lands';
import { OUED, PLAY_RADIUS, ZONES, distToPolyline, distToRoads, reserved } from './layout';
import type { Terrain } from './Terrain';
import type { Harvestable, Species } from './Vegetation';

export type Growing = { sp: Species; m: THREE.Matrix4; h?: Harvestable };
type Standing = Growing & { x: number; z: number };

/** Metres within which each kind is drawn in full, how many at most, and the ball that holds one (height of its middle, radius). */
const NEAR: Record<Species, { reach: number; cap: number; mid: number; ball: number }> = {
  palm: { reach: 24, cap: 5, mid: 5.4, ball: 6.2 },
  olive: { reach: 15, cap: 8, mid: 2.4, ball: 4 },
  argan: { reach: 15, cap: 8, mid: 2.6, ball: 4.6 },
  cactus: { reach: 13, cap: 10, mid: 0.9, ball: 1.7 },
  rock: { reach: 13, cap: 16, mid: 0, ball: 1.4 },
  scrub: { reach: 17, cap: 90, mid: 0.4, ball: 0.9 },
};
const CELL = 16;
/** undergrowth: one place per this many metres, out to this far */
const STEP = 0.8;
const UNDER = 15;
const UNDER_CAP = 420;

/**
 * The plants and stones around the eye in full detail: one instanced mesh per
 * species, refilled every frame from what stands near and in view, while their
 * distant instances dissolve in the shader at exactly the same radius (they go
 * on casting the shadow). Between them grows an undergrowth that exists only
 * close by: a grid of possible tufts, kept where the ground is flat, dry and free.
 */
export class CloseFlora {
  readonly group = new THREE.Group();
  readonly close = Object.fromEntries((Object.keys(NEAR) as Species[]).map((sp) => [sp, { value: new THREE.Vector3() }])) as Record<Species, Close>;
  /** 1 full, 0 off (low quality) */
  detail = 1;
  private readonly time = { value: 0 };
  private readonly walker = { value: new THREE.Vector3(0, -999, 0) };
  private readonly meshes = {} as Record<Species, THREE.InstancedMesh>;
  private readonly under: THREE.InstancedMesh;
  private readonly loose = floraMaterial(this.time, this.walker);
  private readonly underClose: Close = { value: new THREE.Vector3() };
  private readonly fixed = new Map<string, Standing[]>();
  private roaming = new Map<string, Standing[]>();
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private readonly tmp = new THREE.Matrix4();
  private readonly found: Record<Species, { s: Standing; d: number }[]> = { palm: [], olive: [], argan: [], cactus: [], rock: [], scrub: [] };
  /** undergrowth already decided on, by grid place: null where nothing grows */
  private readonly tufts = new Map<number, THREE.Matrix4 | null>();
  private readonly patch = new Noise2D(404);

  constructor(private readonly terrain: Terrain, private readonly collision: CollisionWorld) {
    this.group.name = 'close-flora';
    const geometry: Record<Species, THREE.BufferGeometry> = { palm: palmClose(), olive: oliveClose(), argan: arganClose(), cactus: pearClose(), rock: boulderClose(), scrub: tussockClose() };
    for (const sp of Object.keys(NEAR) as Species[]) {
      this.meshes[sp] = this.pool(`close-${sp}`, geometry[sp], handOver(sp === 'rock' ? rockMaterial(true) : floraMaterial(this.time, this.walker), this.close[sp], true), NEAR[sp].cap);
    }
    this.under = this.pool('close-undergrowth', tussockClose(12, 1), handOver(floraMaterial(this.time, this.walker), this.underClose, true), UNDER_CAP);
  }

  private pool(name: string, g: THREE.BufferGeometry, m: THREE.Material, cap: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, m, cap);
    mesh.name = name;
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    return mesh;
  }

  private static file(grid: Map<string, Standing[]>, g: Growing): void {
    const s: Standing = { ...g, x: g.m.elements[12], z: g.m.elements[14] };
    const key = `${Math.floor(s.x / CELL)}:${Math.floor(s.z / CELL)}`;
    const cell = grid.get(key);
    if (cell) cell.push(s);
    else grid.set(key, [s]);
  }
  /** The valley's plants, planted once. */
  plant(g: Growing): void {
    CloseFlora.file(this.fixed, g);
  }
  /** The streamed lands' plants, replaced whenever chunks come and go. */
  roam(list: Iterable<Growing>): void {
    this.roaming = new Map();
    for (const g of list) CloseFlora.file(this.roaming, g);
  }
  /** Another world: its ground is not the same. */
  forget(): void {
    this.tufts.clear();
  }

  update(elapsed: number, camera: THREE.Camera, walker: THREE.Vector3): void {
    this.time.value = elapsed;
    this.walker.value.copy(walker);
    const eye = camera.position;
    this.frustum.setFromProjectionMatrix(this.tmp.multiplyMatrices(camera.projectionMatrix, this.tmp.copy(camera.matrixWorld).invert()));
    // flying over, there is nothing to look at closely
    const high = eye.y - this.terrain.getHeight(eye.x, eye.z) > 30;
    const detail = high ? 0 : this.detail;
    for (const sp of Object.keys(NEAR) as Species[]) this.found[sp].length = 0;
    if (detail > 0) {
      const ci = Math.floor(eye.x / CELL);
      const cj = Math.floor(eye.z / CELL);
      for (let i = ci - 2; i <= ci + 2; i += 1) for (let j = cj - 2; j <= cj + 2; j += 1) {
        for (const grid of [this.fixed, this.roaming]) for (const s of grid.get(`${i}:${j}`) ?? []) {
          if (s.h?.done) continue;
          const d = Math.hypot(s.x - eye.x, s.z - eye.z);
          if (d < NEAR[s.sp].reach * detail) this.found[s.sp].push({ s, d });
        }
      }
    }
    for (const sp of Object.keys(NEAR) as Species[]) {
      const { reach, cap, mid, ball } = NEAR[sp];
      const list = this.found[sp];
      let r = detail > 0 ? reach * detail : 0;
      if (list.length > cap) {
        // too many: draw the circle in to the nearest ones, for both versions alike
        list.sort((a, b) => a.d - b.d);
        r = list[cap].d;
        list.length = cap;
      }
      this.close[sp].value.set(eye.x, eye.z, r);
      const mesh = this.meshes[sp];
      let n = 0;
      for (const { s } of list) {
        const k = s.m.elements;
        const scale = Math.hypot(k[0], k[1], k[2]);
        this.ball.center.set(k[4] * mid + k[12], k[5] * mid + k[13], k[6] * mid + k[14]);
        this.ball.radius = ball * scale;
        if (!this.frustum.intersectsSphere(this.ball)) continue;
        mesh.setMatrixAt(n, s.m);
        n += 1;
      }
      this.show(mesh, n);
    }
    this.undergrowth(eye, detail);
  }

  private show(mesh: THREE.InstancedMesh, n: number): void {
    mesh.visible = n > 0;
    mesh.count = n;
    if (!n) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }

  private undergrowth(eye: THREE.Vector3, detail: number): void {
    const reach = UNDER * detail;
    this.underClose.value.set(eye.x, eye.z, reach);
    if (reach <= 0) return this.show(this.under, 0);
    if (this.tufts.size > 9000) this.tufts.clear();
    const r = Math.ceil(reach / STEP);
    const ci = Math.round(eye.x / STEP);
    const cj = Math.round(eye.z / STEP);
    let n = 0;
    let fresh = 0;
    for (let i = ci - r; i <= ci + r; i += 1) for (let j = cj - r; j <= cj + r; j += 1) {
      if (Math.hypot(i * STEP - eye.x, j * STEP - eye.z) > reach) continue;
      const key = (i + 4096) * 8192 + j + 4096;
      let m = this.tufts.get(key);
      if (m === undefined) {
        // a few new places a frame: they lie at the rim, where they are still dissolved
        if (fresh >= 160) continue;
        fresh += 1;
        this.tufts.set(key, (m = this.sprout(i, j)));
      }
      if (!m || n >= UNDER_CAP) continue;
      this.ball.center.set(m.elements[12], m.elements[13] + 0.2, m.elements[14]);
      this.ball.radius = 0.5;
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      this.under.setMatrixAt(n, m);
      n += 1;
    }
    this.show(this.under, n);
  }

  /** What grows at a grid place: decided by the ground, the same every time one passes. */
  private sprout(i: number, j: number): THREE.Matrix4 | null {
    const h = (k: number) => {
      const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const x = (i + h(1) - 0.5) * STEP;
    const z = (j + h(2) - 0.5) * STEP;
    const r = Math.hypot(x, z);
    let lush: number;
    if (r < PLAY_RADIUS) {
      const water = distToPolyline(x, z, OUED);
      if (water < 5 || distToRoads(x, z) < 2.8 || reserved(x, z, -1)) return null;
      for (const zn of ZONES) {
        const half = zn.id === 'medina' ? 58 : zn.id === 'kasbah' ? 27 : zn.id === 'post' ? 37 : zn.id === 'oasis' ? 11 : 20;
        if (Math.abs(x - zn.x) < half && Math.abs(z - zn.z) < half) return null;
      }
      lush = 0.3 + 0.4 * Math.max(0, 1 - water / 45);
    } else {
      if (r < RING_OUT || Math.max(Math.abs(x), Math.abs(z)) > LIMIT - 40 || trackDist(x, z) < 2.8) return null;
      if (this.terrain.lands.sitesNear(x, z, 30).some((s) => Math.hypot(s.x - x, s.z - z) < s.r)) return null;
      lush = { steppe: 0.3, forest: 0.45, erg: 0.02, badlands: 0.12 }[this.terrain.lands.biome(x, z)];
    }
    // thick in patches, bare between them, and nothing holds on a steep slope
    const slope = this.terrain.getSlope(x, z);
    if (h(3) > (lush + this.patch.noise(x * 0.11, z * 0.11) * 0.45) * (1 - Math.min(1, slope * 1.9))) return null;
    const y = this.terrain.getHeight(x, z);
    if (this.collision.blockedAt(x, z, 0.15, y)) return null;
    const s = 0.28 + h(4) * 0.34;
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.015, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h(5) * 6.283), new THREE.Vector3(s, s, s));
  }

  /** The close body of a plant on its own, for one that is being felled; null in low quality. */
  single(sp: Species): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
    return this.detail > 0 && sp !== 'rock' ? { geometry: this.meshes[sp].geometry, material: this.loose } : null;
  }

  /** Instances drawn close by, per kind (tests, diagnostics). */
  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const m of [...Object.values(this.meshes), this.under]) out[m.name.slice(6)] = m.count;
    return out;
  }
}
