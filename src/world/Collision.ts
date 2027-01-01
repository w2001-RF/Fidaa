import * as THREE from 'three';
import type { Breakable } from '../assets/GeometryKit';

export type BoxCollider = {
  kind: 'box';
  id: number;
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** rotation about Y in radians */
  angle: number;
  cos: number;
  sin: number;
  y0: number;
  y1: number;
  enabled: boolean;
  /** true for things you can't see through (walls, houses); false for e.g. thin fences */
  opaque: boolean;
  tag?: string;
  /** what breaks when this is struck */
  prop?: Breakable;
};

export type CircleCollider = {
  kind: 'circle';
  id: number;
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
  enabled: boolean;
  opaque: boolean;
  tag?: string;
  /** what breaks when this is struck */
  prop?: Breakable;
};

export type Collider = BoxCollider | CircleCollider;

const CELL = 8;

/**
 * Static collision world (custom collision rung of the physics ladder):
 * characters are vertical capsules resolved in XZ against oriented boxes and
 * cylinders; bullets, sight lines and the camera use segment queries.
 */
export class CollisionWorld {
  readonly colliders: Collider[] = [];
  private readonly grid = new Map<number, number[]>();
  /** what the last raycast struck */
  lastHit: Collider | null = null;
  private stamp = 1;
  private readonly marks: number[] = [];

  addBox(
    x: number,
    z: number,
    hx: number,
    hz: number,
    angle: number,
    y0: number,
    y1: number,
    opaque = true,
    tag?: string,
  ): BoxCollider {
    const c: BoxCollider = {
      kind: 'box',
      id: this.colliders.length,
      x,
      z,
      hx,
      hz,
      angle,
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      y0,
      y1,
      enabled: true,
      opaque,
      tag,
    };
    this.insert(c);
    return c;
  }

  addCircle(x: number, z: number, r: number, y0: number, y1: number, opaque = true, tag?: string): CircleCollider {
    const c: CircleCollider = { kind: 'circle', id: this.colliders.length, x, z, r, y0, y1, enabled: true, opaque, tag };
    this.insert(c);
    return c;
  }

  /**
   * Push a vertical capsule (feet y .. y+height) out of colliders. Returns true
   * when it touched something. Two passes, so a push out of one collider into
   * its neighbour (corners, a tree beside a wall) is settled in the same frame.
   */
  resolveCircle(pos: THREE.Vector3, radius: number, height: number): boolean {
    const a = this.resolvePass(pos, radius, height);
    return (a && this.resolvePass(pos, radius, height)) || a;
  }

  private resolvePass(pos: THREE.Vector3, radius: number, height: number): boolean {
    let touched = false;
    const ids = this.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius);
    for (const id of ids) {
      const c = this.colliders[id];
      if (!c.enabled) continue;
      // step-over: low colliders (< 0.45 above feet) don't block
      if (c.y1 < pos.y + 0.45 || c.y0 > pos.y + height) continue;
      if (c.kind === 'circle') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const min = c.r + radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 0.0001;
          pos.x = c.x + (dx / d) * min;
          pos.z = c.z + (dz / d) * min;
          touched = true;
        }
      } else {
        // to local
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const lx = dx * c.cos - dz * c.sin;
        const lz = dx * c.sin + dz * c.cos;
        const cx = Math.max(-c.hx, Math.min(c.hx, lx));
        const cz = Math.max(-c.hz, Math.min(c.hz, lz));
        let ox = lx - cx;
        let oz = lz - cz;
        const d2 = ox * ox + oz * oz;
        if (d2 >= radius * radius) continue;
        let nlx: number;
        let nlz: number;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nlx = cx + (ox / d) * radius;
          nlz = cz + (oz / d) * radius;
        } else {
          // centre inside the box: push out along the shallowest axis
          const px = c.hx - Math.abs(lx);
          const pz = c.hz - Math.abs(lz);
          if (px < pz) {
            nlx = Math.sign(lx || 1) * (c.hx + radius);
            nlz = lz;
          } else {
            nlx = lx;
            nlz = Math.sign(lz || 1) * (c.hz + radius);
          }
          ox = 0;
          oz = 0;
        }
        // back to world (inverse rotation)
        pos.x = c.x + nlx * c.cos + nlz * c.sin;
        pos.z = c.z - nlx * c.sin + nlz * c.cos;
        touched = true;
      }
    }
    return touched;
  }

  /**
   * The top a character standing at (x, z) with its feet at `feetY` can stand
   * on: the highest collider top no more than a step (`step`) above the feet
   * whose footprint holds the character's centre (with `inset` of overhang
   * allowed). -Infinity when there is none: the terrain carries it.
   */
  supportAt(x: number, z: number, feetY: number, step: number, inset: number): number {
    let best = -Infinity;
    const ids = this.query(x - inset, z - inset, x + inset, z + inset);
    for (const id of ids) {
      const c = this.colliders[id];
      if (!c.enabled || c.y1 > feetY + step || c.y1 <= best) continue;
      if (c.kind === 'circle') {
        if (Math.hypot(x - c.x, z - c.z) > c.r + inset) continue;
      } else {
        const dx = x - c.x;
        const dz = z - c.z;
        const lx = dx * c.cos - dz * c.sin;
        const lz = dx * c.sin + dz * c.cos;
        if (Math.abs(lx) > c.hx + inset || Math.abs(lz) > c.hz + inset) continue;
      }
      best = c.y1;
    }
    return best;
  }

  /**
   * A climbable wall or fence (by `tags`) right in front of a body at (x, z)
   * facing (dx, dz): a box whose face is within `reach`, met roughly head-on,
   * standing on the ground at the feet. Returns the box and its face normal
   * pointing away from the body (into the wall), or null.
   */
  climbable(x: number, z: number, dx: number, dz: number, reach: number, feetY: number, tags: ReadonlySet<string>): { box: BoxCollider; nx: number; nz: number } | null {
    const ex = x + dx * reach;
    const ez = z + dz * reach;
    const ids = this.query(Math.min(x, ex) - 0.2, Math.min(z, ez) - 0.2, Math.max(x, ex) + 0.2, Math.max(z, ez) + 0.2);
    for (const id of ids) {
      const c = this.colliders[id];
      if (!c.enabled || c.kind !== 'box' || !c.tag || !tags.has(c.tag)) continue;
      if (c.y0 > feetY + 0.5 || c.y1 < feetY + 0.45) continue;
      // anywhere along the reach (a thin fence lies between the body and the end of it)
      let inside = false;
      for (let t = 0.25; t <= 1.0001 && !inside; t += 0.125) {
        const ox = x + dx * reach * t - c.x;
        const oz = z + dz * reach * t - c.z;
        const lx = ox * c.cos - oz * c.sin;
        const lz = ox * c.sin + oz * c.cos;
        inside = Math.abs(lx) <= c.hx + 0.05 && Math.abs(lz) <= c.hz + 0.05;
      }
      if (!inside) continue;
      // the thin local axis is the wall's face normal (local x = (cos, -sin), local z = (sin, cos))
      let nx = c.hx < c.hz ? c.cos : c.sin;
      let nz = c.hx < c.hz ? -c.sin : c.cos;
      if (nx * dx + nz * dz < 0) {
        nx = -nx;
        nz = -nz;
      }
      if (nx * dx + nz * dz < 0.5) continue;
      return { box: c, nx, nz };
    }
    return null;
  }

  /** True when a point footprint overlaps any enabled collider taller than knee height. */
  blockedAt(x: number, z: number, radius: number, groundY: number): boolean {
    const ids = this.query(x - radius, z - radius, x + radius, z + radius);
    for (const id of ids) {
      const c = this.colliders[id];
      if (!c.enabled || c.y1 < groundY + 0.45 || c.y0 > groundY + 1.8) continue;
      if (c.kind === 'circle') {
        if (Math.hypot(x - c.x, z - c.z) < c.r + radius) return true;
      } else {
        const dx = x - c.x;
        const dz = z - c.z;
        const lx = dx * c.cos - dz * c.sin;
        const lz = dx * c.sin + dz * c.cos;
        if (Math.abs(lx) < c.hx + radius && Math.abs(lz) < c.hz + radius) return true;
      }
    }
    return false;
  }

  /**
   * First hit along from→to (0..1), or -1. `opaqueOnly` ignores see-through
   * colliders (fences) for sight lines.
   */
  raycast(from: THREE.Vector3, to: THREE.Vector3, opaqueOnly = false): number {
    const ids = this.querySegment(from.x, from.z, to.x, to.z);
    let best = -1;
    this.lastHit = null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    for (const id of ids) {
      const c = this.colliders[id];
      if (!c.enabled || (opaqueOnly && !c.opaque)) continue;
      const t = c.kind === 'box' ? segBox(c, from, dx, dy, dz) : segCircle(c, from, dx, dy, dz);
      if (t < 0 || (best >= 0 && t >= best)) continue;
      best = t;
      this.lastHit = c;
    }
    return best;
  }

  /** Outward normal of a collider at a point on its skin. */
  normalAt(c: Collider, p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const top = Math.min(Math.abs(p.y - c.y1), Math.abs(p.y - c.y0));
    const up = p.y > (c.y0 + c.y1) / 2 ? 1 : -1;
    if (c.kind === 'circle') {
      const d = Math.hypot(dx, dz) || 1;
      return top < Math.abs(d - c.r) ? out.set(0, up, 0) : out.set(dx / d, 0, dz / d);
    }
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    const ex = Math.abs(Math.abs(lx) - c.hx);
    const ez = Math.abs(Math.abs(lz) - c.hz);
    if (top < ex && top < ez) return out.set(0, up, 0);
    if (ex < ez) return out.set(c.cos, 0, -c.sin).multiplyScalar(Math.sign(lx) || 1);
    return out.set(c.sin, 0, c.cos).multiplyScalar(Math.sign(lz) || 1);
  }

  /** How far a straight line goes on inside a collider from a point on its skin (m, at most 12). */
  depth(c: Collider, at: THREE.Vector3, dir: THREE.Vector3): number {
    const far = 12;
    const from = at.clone().addScaledVector(dir, far);
    const t = c.kind === 'box' ? segBox(c, from, -dir.x * far, -dir.y * far, -dir.z * far) : segCircle(c, from, -dir.x * far, -dir.y * far, -dir.z * far);
    return t < 0 ? 0 : far * (1 - t);
  }

  private insert(c: Collider): void {
    this.colliders.push(c);
    let minX: number;
    let maxX: number;
    let minZ: number;
    let maxZ: number;
    if (c.kind === 'circle') {
      minX = c.x - c.r;
      maxX = c.x + c.r;
      minZ = c.z - c.r;
      maxZ = c.z + c.r;
    } else {
      const ex = Math.abs(c.hx * c.cos) + Math.abs(c.hz * c.sin);
      const ez = Math.abs(c.hx * c.sin) + Math.abs(c.hz * c.cos);
      minX = c.x - ex;
      maxX = c.x + ex;
      minZ = c.z - ez;
      maxZ = c.z + ez;
    }
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx += 1) {
      for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz += 1) {
        const key = cellKey(gx, gz);
        let list = this.grid.get(key);
        if (!list) {
          list = [];
          this.grid.set(key, list);
        }
        list.push(c.id);
      }
    }
    this.marks.push(0);
  }

  private readonly result: number[] = [];

  private query(minX: number, minZ: number, maxX: number, maxZ: number): number[] {
    this.stamp += 1;
    this.result.length = 0;
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx += 1) {
      for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz += 1) {
        const list = this.grid.get(cellKey(gx, gz));
        if (!list) continue;
        for (const id of list) {
          if (this.marks[id] === this.stamp) continue;
          this.marks[id] = this.stamp;
          this.result.push(id);
        }
      }
    }
    return this.result;
  }

  private querySegment(ax: number, az: number, bx: number, bz: number): number[] {
    this.stamp += 1;
    this.result.length = 0;
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / (CELL * 0.5)));
    let lastKey = Number.NaN;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const cgx = Math.floor(x / CELL);
      const cgz = Math.floor(z / CELL);
      const key = cellKey(cgx, cgz);
      if (key === lastKey) continue;
      lastKey = key;
      // include the 3x3 neighbourhood so diagonal crossings are never missed
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oz = -1; oz <= 1; oz += 1) {
          const list = this.grid.get(cellKey(cgx + ox, cgz + oz));
          if (!list) continue;
          for (const id of list) {
            if (this.marks[id] === this.stamp) continue;
            this.marks[id] = this.stamp;
            this.result.push(id);
          }
        }
      }
    }
    return this.result;
  }
}

function cellKey(gx: number, gz: number): number {
  return (gx + 4096) * 8192 + (gz + 4096);
}

function segBox(c: BoxCollider, from: THREE.Vector3, dx: number, dy: number, dz: number): number {
  // into local space
  const ox = from.x - c.x;
  const oz = from.z - c.z;
  const lox = ox * c.cos - oz * c.sin;
  const loz = ox * c.sin + oz * c.cos;
  const ldx = dx * c.cos - dz * c.sin;
  const ldz = dx * c.sin + dz * c.cos;
  let tmin = 0;
  let tmax = 1;
  // x slab
  if (Math.abs(ldx) < 1e-9) {
    if (lox < -c.hx || lox > c.hx) return -1;
  } else {
    let t1 = (-c.hx - lox) / ldx;
    let t2 = (c.hx - lox) / ldx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  // z slab
  if (Math.abs(ldz) < 1e-9) {
    if (loz < -c.hz || loz > c.hz) return -1;
  } else {
    let t1 = (-c.hz - loz) / ldz;
    let t2 = (c.hz - loz) / ldz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  // y slab
  if (Math.abs(dy) < 1e-9) {
    if (from.y < c.y0 || from.y > c.y1) return -1;
  } else {
    let t1 = (c.y0 - from.y) / dy;
    let t2 = (c.y1 - from.y) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  return tmin;
}

/** Segment against a capped vertical cylinder: the side wall and the top and bottom caps. */
function segCircle(c: CircleCollider, from: THREE.Vector3, dx: number, dy: number, dz: number): number {
  const fx = from.x - c.x;
  const fz = from.z - c.z;
  const a = dx * dx + dz * dz;
  let tmin = 0;
  let tmax = 1;
  if (a < 1e-9) {
    // vertical segment: inside the disc or not at all
    if (fx * fx + fz * fz > c.r * c.r) return -1;
  } else {
    const b = 2 * (fx * dx + fz * dz);
    const cc = fx * fx + fz * fz - c.r * c.r;
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return -1;
    const s = Math.sqrt(disc);
    tmin = Math.max(tmin, (-b - s) / (2 * a));
    tmax = Math.min(tmax, (-b + s) / (2 * a));
    if (tmin > tmax) return -1;
  }
  if (Math.abs(dy) < 1e-9) {
    if (from.y < c.y0 || from.y > c.y1) return -1;
  } else {
    let t1 = (c.y0 - from.y) / dy;
    let t2 = (c.y1 - from.y) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  return tmin;
}

/** Push a moving circle out of another circle (characters, animals, parked rides). */
export function pushApart(pos: THREE.Vector3, r: number, x: number, z: number, r2: number): boolean {
  const dx = pos.x - x;
  const dz = pos.z - z;
  const min = r + r2;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2);
  if (d < 1e-4) {
    pos.x = x + min;
    return true;
  }
  pos.x = x + (dx / d) * min;
  pos.z = z + (dz / d) * min;
  return true;
}
