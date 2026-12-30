import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import type { Breakable } from '../assets/GeometryKit';
import type { Collider, CollisionWorld } from '../world/Collision';

const rand = createSeededRandom(5150);
const MAX_BREAKS = 6;
const LIFE = 14;

type Shard = { c: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; r: number; from: number; to: number; asleep: boolean };
type Break = { mesh: THREE.Mesh; local: Float32Array; normals: Float32Array; shards: Shard[]; age: number; still: boolean };
type Tri = { p: THREE.Vector3[]; n: THREE.Vector3; c: number[]; uv: number[]; cell: number };

/** How a thing comes apart: number of pieces, wall thickness (m), how lively the pieces are. */
const MAKEUP: Record<Breakable['kind'], { pieces: number; wall: number; burst: number }> = {
  jar: { pieces: 16, wall: 0.025, burst: 1.7 },
  crate: { pieces: 13, wall: 0.035, burst: 2 },
  barrel: { pieces: 9, wall: 0.02, burst: 2.2 },
};

/**
 * Procedural destruction. A struck jar, crate or barrel is broken along the
 * cells of a Voronoi pattern scattered round the point of impact: its own
 * triangles are cut finer, handed to the nearest cell, and given thickness.
 * Each shard is then a rigid body that flies, tumbles, bounces and settles.
 */
export class Destruction {
  readonly group = new THREE.Group();
  private readonly breaks: Break[] = [];
  private readonly pending: { c: Collider; t: number }[] = [];
  onBreak: ((kind: Breakable['kind'] | 'rock', at: THREE.Vector3) => void) | null = null;
  broken = 0;

  constructor(
    private readonly collision: CollisionWorld,
    private readonly ground: (x: number, z: number) => number,
  ) {
    this.group.name = 'debris';
  }

  /** Break whatever the collider stands for; false when it is not breakable. */
  strike(c: Collider | null, at: THREE.Vector3, dir: THREE.Vector3): boolean {
    const prop = c?.prop;
    if (!c || !c.enabled || !prop || prop.broken || prop.pieces.length === 0) return false;
    const tris: Tri[] = [];
    let material: THREE.Material | null = null;
    for (const piece of prop.pieces) {
      if (!piece.mesh) continue;
      material = piece.mesh.material as THREE.Material;
      collect(piece.mesh.geometry, piece.start, piece.count, null, tris);
    }
    if (!material || tris.length === 0) return false;
    prop.broken = true;
    c.enabled = false;
    hideProp(prop);
    const m = MAKEUP[prop.kind];
    this.shatter(tris, material, at, dir, m.pieces, m.wall, m.burst);
    this.broken += 1;
    this.onBreak?.(prop.kind, new THREE.Vector3(c.x, (Math.max(c.y0, this.ground(c.x, c.z)) + c.y1) / 2, c.z));
    // what stood on it comes down too, a moment later
    for (const o of this.collision.colliders) {
      if (!o.enabled || !o.prop || o.prop.broken || Math.abs(o.y0 + 0.5 - c.y1) > 0.2) continue;
      if (Math.hypot(o.x - c.x, o.z - c.z) < 0.8) this.pending.push({ c: o, t: 0.18 });
    }
    return true;
  }

  /** Burst a free-standing solid (a quarried boulder) into chunks. */
  burst(geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4, at: THREE.Vector3, dir: THREE.Vector3, pieces: number, wall: number): void {
    const tris: Tri[] = [];
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    collect(g, 0, g.getAttribute('position').count, matrix, tris);
    this.shatter(tris, material, at, dir, pieces, wall, 1.6);
    this.onBreak?.('rock', at);
  }

  private shatter(input: Tri[], material: THREE.Material, at: THREE.Vector3, dir: THREE.Vector3, pieces: number, wall: number, burst: number): void {
    const box = new THREE.Box3();
    for (const t of input) for (const p of t.p) box.expandByPoint(p);
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    // cells crowd round the impact: small splinters there, big pieces far from it
    const seeds: THREE.Vector3[] = [];
    for (let i = 0; i < pieces; i += 1) {
      const s = new THREE.Vector3(rand(), rand(), rand()).multiply(size).add(box.min);
      if (i < pieces * 0.4) s.lerp(at, 0.55);
      seeds.push(s);
    }
    const tris = refine(input, Math.max(0.09, size.length() / 9), 2600);
    const mid = new THREE.Vector3();
    for (const t of tris) {
      mid.copy(t.p[0]).add(t.p[1]).add(t.p[2]).divideScalar(3);
      let best = Infinity;
      seeds.forEach((s, i) => {
        const d = s.distanceToSquared(mid);
        if (d < best) {
          best = d;
          t.cell = i;
        }
      });
    }
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const shards: Shard[] = [];
    const key = (p: THREE.Vector3) => `${Math.round(p.x * 500)},${Math.round(p.y * 500)},${Math.round(p.z * 500)}`;
    const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3, t: Tri, dark: number) => {
      [a, b, c].forEach((p) => {
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        col.push(t.c[0] * dark, t.c[1] * dark, t.c[2] * dark);
      });
      uv.push(...t.uv);
    };
    for (let cell = 0; cell < pieces; cell += 1) {
      const mine = tris.filter((t) => t.cell === cell);
      if (mine.length === 0) continue;
      const from = pos.length / 3;
      const edges = new Map<string, { a: THREE.Vector3; b: THREE.Vector3; t: Tri } | null>();
      for (const t of mine) {
        const [a, b, c] = t.p;
        const inside = t.p.map((p) => p.clone().addScaledVector(t.n, -wall));
        face(a, b, c, t.n, t, 1);
        face(inside[0], inside[2], inside[1], t.n.clone().negate(), t, 0.55);
        for (const [p, q] of [[a, b], [b, c], [c, a]]) {
          const back = `${key(q)}|${key(p)}`;
          if (edges.get(back)) edges.set(back, null);
          else edges.set(`${key(p)}|${key(q)}`, { a: p, b: q, t });
        }
      }
      // fresh fracture faces round the rim
      for (const e of edges.values()) {
        if (!e) continue;
        const a2 = e.a.clone().addScaledVector(e.t.n, -wall);
        const b2 = e.b.clone().addScaledVector(e.t.n, -wall);
        const n = new THREE.Vector3().subVectors(e.b, e.a).cross(e.t.n).normalize();
        face(e.a, a2, b2, n, e.t, 0.8);
        face(e.a, b2, e.b, n, e.t, 0.8);
      }
      const to = pos.length / 3;
      const c = new THREE.Vector3();
      for (let i = from; i < to; i += 1) c.add(mid.fromArray(pos, i * 3));
      c.divideScalar(to - from);
      let r = 0;
      for (let i = from; i < to; i += 1) {
        mid.fromArray(pos, i * 3).sub(c);
        r = Math.max(r, mid.length());
        mid.toArray(pos, i * 3);
      }
      const away = c.clone().sub(middle).setY(0).normalize();
      const near = Math.max(0.35, 1.3 - c.distanceTo(at) / (size.length() || 1));
      const v = away.multiplyScalar(burst * (0.4 + rand() * 0.7)).addScaledVector(dir, burst * near * (0.5 + rand())).add(new THREE.Vector3(0, burst * (0.3 + rand() * 0.8), 0));
      shards.push({ c, v, q: new THREE.Quaternion(), w: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(11 * near), r, from, to, asleep: false });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const b: Break = { mesh, local: new Float32Array(pos), normals: new Float32Array(nor), shards, age: 0, still: false };
    this.pose(b);
    this.breaks.push(b);
    this.group.add(mesh);
    if (this.breaks.length > MAX_BREAKS) this.drop(0);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = this.pending.length - 1; i >= 0; i -= 1) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t > 0) continue;
      this.pending.splice(i, 1);
      this.strike(p.c, new THREE.Vector3(p.c.x, this.ground(p.c.x, p.c.z), p.c.z), new THREE.Vector3(0, -0.4, 0));
    }
    for (let i = this.breaks.length - 1; i >= 0; i -= 1) {
      const b = this.breaks[i];
      b.age += dt;
      if (b.age > LIFE) {
        this.drop(i);
        continue;
      }
      const fading = b.age > LIFE - 1.5;
      if (b.still && !fading) continue;
      b.still = true;
      for (const s of b.shards) {
        if (fading) s.c.y -= dt * 0.12; // settle into the dust
        else if (!s.asleep) {
          const steps = Math.max(1, Math.ceil(dt / 0.02));
          for (let k = 0; k < steps && !s.asleep; k += 1) this.fly(s, dt / steps);
        }
        if (!s.asleep) b.still = false;
      }
      this.pose(b);
    }
  }

  private fly(s: Shard, h: number): void {
    s.v.y -= 9.8 * h;
    s.c.addScaledVector(s.v, h);
    const spin = s.w.length();
    if (spin > 1e-3) s.q.premultiply(TURN.setFromAxisAngle(AXIS.copy(s.w).divideScalar(spin), spin * h));
    // a flat shard lies lower than it stands: rest height between the two
    const floor = Math.max(this.ground(s.c.x, s.c.z), this.collision.supportAt(s.c.x, s.c.z, s.c.y, 0.05, 0)) + Math.min(0.08, s.r * 0.35);
    if (s.c.y > floor) return;
    s.c.y = floor;
    if (s.v.y < 0) s.v.y *= -0.32;
    s.v.x *= 0.62;
    s.v.z *= 0.62;
    s.w.multiplyScalar(0.55);
    if (s.v.length() < 0.35 && spin < 1.2) s.asleep = true;
  }

  private pose(b: Break): void {
    const P = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const N = b.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    for (const s of b.shards) {
      for (let i = s.from; i < s.to; i += 1) {
        p.fromArray(b.local, i * 3).applyQuaternion(s.q).add(s.c).toArray(P.array, i * 3);
        p.fromArray(b.normals, i * 3).applyQuaternion(s.q).toArray(N.array, i * 3);
      }
    }
    P.needsUpdate = true;
    N.needsUpdate = true;
  }

  private drop(i: number): void {
    const [b] = this.breaks.splice(i, 1);
    this.group.remove(b.mesh);
    b.mesh.geometry.dispose();
  }

  get shardCount(): number {
    return this.breaks.reduce((n, b) => n + b.shards.length, 0);
  }
}

const TURN = new THREE.Quaternion();
const AXIS = new THREE.Vector3();

/** Fold the prop's vertices in the merged mesh into one point: it is no longer drawn. */
export function hideProp(prop: Breakable): void {
  for (const piece of prop.pieces) {
    if (!piece.mesh) continue;
    const a = piece.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    a.array.fill(0, piece.start * 3, (piece.start + piece.count) * 3);
    a.addUpdateRange(piece.start * 3, piece.count * 3);
    a.needsUpdate = true;
  }
}

function collect(g: THREE.BufferGeometry, start: number, count: number, matrix: THREE.Matrix4 | null, out: Tri[]): void {
  const P = g.getAttribute('position');
  const C = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  const U = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  for (let i = start; i + 2 < start + count; i += 3) {
    const p = [0, 1, 2].map((k) => {
      const v = new THREE.Vector3().fromBufferAttribute(P as THREE.BufferAttribute, i + k);
      return matrix ? v.applyMatrix4(matrix) : v;
    });
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0]));
    if (n.lengthSq() < 1e-14) continue;
    out.push({
      p,
      n: n.normalize(),
      c: C ? [C.getX(i), C.getY(i), C.getZ(i)] : [1, 1, 1],
      uv: U ? [U.getX(i), U.getY(i), U.getX(i + 1), U.getY(i + 1), U.getX(i + 2), U.getY(i + 2)] : [0, 0, 0, 0, 0, 0],
      cell: 0,
    });
  }
}

/** Halve the longest edges until none is longer than `edge` (or the budget is spent). */
function refine(input: Tri[], edge: number, budget: number): Tri[] {
  const todo = input.slice();
  const out: Tri[] = [];
  while (todo.length) {
    const t = todo.pop() as Tri;
    const l = [0, 1, 2].map((k) => t.p[k].distanceTo(t.p[(k + 1) % 3]));
    const k = l.indexOf(Math.max(...l));
    if (l[k] <= edge || out.length + todo.length > budget) {
      out.push(t);
      continue;
    }
    const a = k;
    const b = (k + 1) % 3;
    const c = (k + 2) % 3;
    const m = t.p[a].clone().lerp(t.p[b], 0.5);
    const mu = [(t.uv[a * 2] + t.uv[b * 2]) / 2, (t.uv[a * 2 + 1] + t.uv[b * 2 + 1]) / 2];
    const u = (i: number) => [t.uv[i * 2], t.uv[i * 2 + 1]];
    todo.push({ ...t, p: [t.p[a], m, t.p[c]], uv: [...u(a), ...mu, ...u(c)] }, { ...t, p: [m, t.p[b], t.p[c]], uv: [...mu, ...u(b), ...u(c)] });
  }
  return out;
}
