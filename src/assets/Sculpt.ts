import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';

/**
 * Digital clay for people and animals: soft volumes melted together and
 * meshed (`sculpt`), cloth and limbs lofted through rings (`loft`, `tube`),
 * collected with their colour, surface and bone weights into one geometry.
 */

/** A soft volume: a capsule tapering from `ra` to `rb`, melted into the rest over `k` metres. */
export type Blob = {
  a: [number, number, number];
  b?: [number, number, number];
  ra: number;
  rb?: number;
  /** how far it blends with what is already there */
  k?: number;
  /** stretch of its cross-section along x, y, z */
  s?: [number, number, number];
  /** carve it out instead of adding it */
  cut?: boolean;
};

/** Mirror volumes to the other side of the body (those off the middle). */
export const both = (blobs: Blob[]): Blob[] =>
  blobs.flatMap((o) => [o, { ...o, a: [-o.a[0], o.a[1], o.a[2]], b: o.b && [-o.b[0], o.b[1], o.b[2]] } as Blob]);

const FAR = 1;

/** How far a point lies outside the melted volumes (negative inside), m: the surface `sculpt` meshes. */
export function outside(blobs: Blob[], x: number, y: number, z: number): number {
  let field = FAR;
  for (const o of blobs) {
    const b = o.b ?? o.a;
    const rb = o.rb ?? o.ra;
    const s = o.s ?? [1, 1, 1];
    const k = Math.max(o.k ?? 0, 1e-4);
    const [dx, dy, dz] = [b[0] - o.a[0], b[1] - o.a[1], b[2] - o.a[2]];
    const [px, py, pz] = [x - o.a[0], y - o.a[1], z - o.a[2]];
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1)));
    const d = (Math.hypot((px - dx * t) / s[0], (py - dy * t) / s[1], (pz - dz * t) / s[2]) - (o.ra + (rb - o.ra) * t)) * Math.min(...s);
    const f = o.cut ? -field : field;
    const h = Math.max(k - Math.abs(f - d), 0) / k;
    const m = Math.min(f, d) - h * h * k * 0.25;
    field = o.cut ? -m : m;
  }
  return field;
}

/** Move a point to `lift` metres off the surface; `out`: only if it lies deeper than that. */
export function settleOn(blobs: Blob[], p: [number, number, number], lift: number, out = false): [number, number, number] {
  const q: [number, number, number] = [...p];
  const e = 0.002;
  for (let i = 0; i < 8; i += 1) {
    const f = outside(blobs, ...q) - lift;
    if (Math.abs(f) < 5e-4 || (out && f > 0)) break;
    const g = [0, 1, 2].map((k) => {
      const [u, v]: [number, number, number][] = [[...q], [...q]];
      u[k] += e;
      v[k] -= e;
      return (outside(blobs, ...u) - outside(blobs, ...v)) / (2 * e);
    });
    const l2 = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
    if (l2 < 1e-4) break;
    const go = Math.max(-0.08, Math.min(0.08, -f / Math.max(l2, 0.25)));
    for (let k = 0; k < 3; k += 1) q[k] += g[k] * go;
  }
  return q;
}

/** Mesh the melted volumes with surface nets on a grid of `cell` metres. */
export function sculpt(blobs: Blob[], cell: number): THREE.BufferGeometry {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const o of blobs) {
    if (o.cut) continue;
    const b = o.b ?? o.a;
    const s = o.s ?? [1, 1, 1];
    for (let i = 0; i < 3; i += 1) {
      lo[i] = Math.min(lo[i], o.a[i] - o.ra * s[i], b[i] - (o.rb ?? o.ra) * s[i]);
      hi[i] = Math.max(hi[i], o.a[i] + o.ra * s[i], b[i] + (o.rb ?? o.ra) * s[i]);
    }
  }
  const n = [0, 1, 2].map((i) => {
    // node 0 sits a whole number of cells either side of the middle, so mirrored bodies mesh evenly
    const from = Math.floor(lo[i] / cell - 2);
    lo[i] = from * cell;
    return Math.ceil(hi[i] / cell + 2) - from + 1;
  });
  const [nx, ny, nz] = n;
  const field = new Float32Array(nx * ny * nz).fill(FAR);
  for (const o of blobs) {
    const b = o.b ?? o.a;
    const rb = o.rb ?? o.ra;
    const s = o.s ?? [1, 1, 1];
    const k = Math.max(o.k ?? 0, 1e-4);
    const least = Math.min(s[0], s[1], s[2]);
    const dx = b[0] - o.a[0];
    const dy = b[1] - o.a[1];
    const dz = b[2] - o.a[2];
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    const from = [0, 1, 2].map((i) => Math.max(0, Math.floor((Math.min(o.a[i] - o.ra * s[i], b[i] - rb * s[i]) - ((k + cell * 2) * s[i]) / least - lo[i]) / cell)));
    const to = [0, 1, 2].map((i) => Math.min(n[i] - 1, Math.ceil((Math.max(o.a[i] + o.ra * s[i], b[i] + rb * s[i]) + ((k + cell * 2) * s[i]) / least - lo[i]) / cell)));
    for (let z = from[2]; z <= to[2]; z += 1) {
      const pz = lo[2] + z * cell - o.a[2];
      for (let y = from[1]; y <= to[1]; y += 1) {
        const py = lo[1] + y * cell - o.a[1];
        for (let x = from[0]; x <= to[0]; x += 1) {
          const px = lo[0] + x * cell - o.a[0];
          const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l2));
          const d = (Math.hypot((px - dx * t) / s[0], (py - dy * t) / s[1], (pz - dz * t) / s[2]) - (o.ra + (rb - o.ra) * t)) * least;
          const i = (z * ny + y) * nx + x;
          // smooth minimum; carving is the same on the negated field
          const f = o.cut ? -field[i] : field[i];
          const h = Math.max(k - Math.abs(f - d), 0) / k;
          const m = Math.min(f, d) - h * h * k * 0.25;
          field[i] = o.cut ? -m : m;
        }
      }
    }
  }

  const position: number[] = [];
  const index: number[] = [];
  const at = new Int32Array(nx * ny * nz).fill(-1);
  const step = [1, nx, nx * ny];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  for (let z = 0; z < nz - 1; z += 1) {
    for (let y = 0; y < ny - 1; y += 1) {
      for (let x = 0; x < nx - 1; x += 1) {
        const i = (z * ny + y) * nx + x;
        let inside = 0;
        for (let c = 0; c < 8; c += 1) if (field[i + corner[c]] < 0) inside += 1;
        if (inside === 0 || inside === 8) continue;
        // the vertex sits at the mean of the crossings on the cell's edges
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        for (let c = 0; c < 8; c += 1) {
          for (let e = 0; e < 3; e += 1) {
            if (c & (1 << e)) continue;
            const f0 = field[i + corner[c]];
            const f1 = field[i + corner[c | (1 << e)]];
            if (f0 < 0 === f1 < 0) continue;
            const t = f0 / (f0 - f1);
            sx += (c & 1) + (e === 0 ? t : 0);
            sy += ((c >> 1) & 1) + (e === 1 ? t : 0);
            sz += ((c >> 2) & 1) + (e === 2 ? t : 0);
            count += 1;
          }
        }
        at[i] = position.length / 3;
        position.push(lo[0] + (x + sx / count) * cell, lo[1] + (y + sy / count) * cell, lo[2] + (z + sz / count) * cell);
      }
    }
  }
  for (let z = 1; z < nz - 1; z += 1) {
    for (let y = 1; y < ny - 1; y += 1) {
      for (let x = 1; x < nx - 1; x += 1) {
        const i = (z * ny + y) * nx + x;
        for (let e = 0; e < 3; e += 1) {
          const inA = field[i] < 0;
          if (inA === field[i + step[e]] < 0) continue;
          const u = step[(e + 1) % 3];
          const v = step[(e + 2) % 3];
          const q = [at[i - u - v], at[i - v], at[i], at[i - u]];
          if (inA) index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
          else index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Texture coordinates in metres: `along` runs with the hair (down a head, back along a body). */
export function wrapUv(g: THREE.BufferGeometry, axis: 'y' | 'z', cy = 0, cz = 0): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 1) {
    const across = axis === 'y' ? Math.atan2(p.getX(i), p.getZ(i) - cz) : Math.atan2(p.getX(i), p.getY(i) - cy);
    uv[i * 2] = axis === 'y' ? p.getY(i) : p.getZ(i);
    uv[i * 2 + 1] = across * (axis === 'y' ? 0.09 : 0.3);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export type Ring = { y: number; rx: number; rz: number; x?: number; z?: number };
export type LoftOptions = {
  /** outward displacement at an angle (0 = front, +x at a quarter) and a fraction 0..1 down the rings */
  fold?: (angle: number, t: number) => number;
  /** only this part of the way round */
  arc?: [number, number];
  /** drop of the last ring, worn unevenly (m) */
  fray?: number;
};

/** A skin through horizontal rings, top to bottom: torsos, robes, cloaks, hats. */
export function loft(rings: Ring[], seg: number, o: LoftOptions = {}): THREE.BufferGeometry {
  const [from, to] = o.arc ?? [-Math.PI, Math.PI];
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const rnd = createSeededRandom(97);
  const wear = Array.from({ length: seg + 1 }, () => rnd());
  if (!o.arc) wear[seg] = wear[0];
  let down = 0;
  rings.forEach((r, j) => {
    const t = rings.length > 1 ? j / (rings.length - 1) : 0;
    if (j) down += Math.hypot(rings[j - 1].y - r.y, rings[j - 1].rx - r.rx);
    for (let i = 0; i <= seg; i += 1) {
      const a = from + ((to - from) * i) / seg;
      const f = o.fold?.(a, t) ?? 0;
      const drop = j === rings.length - 1 && o.fray ? (wear[i] - 0.5) * o.fray : 0;
      position.push((r.x ?? 0) + Math.sin(a) * (r.rx + f), r.y + drop, (r.z ?? 0) + Math.cos(a) * (r.rz + f));
      uv.push(a * (r.rx + r.rz) * 0.5, down);
    }
  });
  const row = seg + 1;
  for (let j = 0; j < rings.length - 1; j += 1) {
    for (let i = 0; i < seg; i += 1) {
      const p = j * row + i;
      index.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
    }
  }
  return smooth(position, uv, index, o.arc ? 0 : row);
}

/** A tube through points, `r` per point (or [across, along-up]); ends closed by a cone to the axis when `cap` (`'end'`: the last one only). */
export function tube(points: [number, number, number][], r: (number | [number, number])[], seg: number, cap: boolean | 'end' = true, up = new THREE.Vector3(0, 0, 1)): THREE.BufferGeometry {
  const P = points.map((p) => new THREE.Vector3(...p));
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const t = new THREE.Vector3();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3().copy(up);
  let along = 0;
  P.forEach((p, j) => {
    t.subVectors(P[Math.min(j + 1, P.length - 1)], P[Math.max(j - 1, 0)]).normalize();
    x.crossVectors(y, t);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    y.crossVectors(t, x).normalize();
    if (j) along += p.distanceTo(P[j - 1]);
    const q = r[j];
    const [rx, ry] = typeof q === 'number' ? [q, q] : q;
    for (let i = 0; i <= seg; i += 1) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a) * rx;
      const s = Math.sin(a) * ry;
      position.push(p.x + x.x * c + y.x * s, p.y + x.y * c + y.y * s, p.z + x.z * c + y.z * s);
      uv.push(along, a * Math.max(rx, ry));
    }
  });
  const row = seg + 1;
  for (let j = 0; j < P.length - 1; j += 1) {
    for (let i = 0; i < seg; i += 1) {
      const p = j * row + i;
      index.push(p, p + 1, p + row, p + 1, p + row + 1, p + row);
    }
  }
  if (cap) {
    for (const j of cap === 'end' ? [P.length - 1] : [0, P.length - 1]) {
      const q = r[j];
      const rad = typeof q === 'number' ? q : Math.min(...q);
      t.subVectors(P[j], P[j ? j - 1 : 1]).normalize().multiplyScalar(rad * 0.45).add(P[j]);
      const c = position.length / 3;
      position.push(t.x, t.y, t.z);
      uv.push(j ? along : 0, 0);
      for (let i = 0; i < seg; i += 1) {
        const p = j * row + i;
        if (j) index.push(p, p + 1, c);
        else index.push(p + 1, p, c);
      }
    }
  }
  return smooth(position, uv, index, row);
}

/** Smooth normals, equal on both sides of the seam where a ring closes on itself (`row` vertices to a ring). */
function smooth(position: number[], uv: number[], index: number[], row: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (row) {
    const n = g.getAttribute('normal');
    const v = new THREE.Vector3();
    for (let a = 0; a + row - 1 < n.count; a += row) {
      const b = a + row - 1;
      v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

/** What a surface is made of: picks its relief, roughness and sheen in the shader (see Hide.ts). */
export const SURFACE = { skin: 0, wool: 1, striped: 2, cotton: 3, leather: 4, hair: 5, wet: 6, metal: 7, horn: 8, paint: 9, wood: 10, rubber: 11, glass: 12, lamp: 13 } as const;
export type Surface = keyof typeof SURFACE;

export type Paint = string | ((p: THREE.Vector3, c: THREE.Color, n: THREE.Vector3) => void);
/** Bone weights (or limb weights) of a vertex: writes 4 + 4 numbers. */
export type Weigh = (p: THREE.Vector3, a: number[], b: number[]) => void;

/** Everything welded into one geometry. */
export class Assembly {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly kind: number[] = [];
  private readonly a: number[] = [];
  private readonly b: number[] = [];
  private readonly index: number[] = [];

  add(g: THREE.BufferGeometry, surface: Surface, paint: Paint, weigh: Weigh, m?: THREE.Matrix4, keep?: (p: THREE.Vector3) => boolean): void {
    if (m) g.applyMatrix4(m);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const first = this.position.length / 3;
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const c = new THREE.Color();
    const base = typeof paint === 'string' ? new THREE.Color(paint) : null;
    const kept = new Uint8Array(pos.count).fill(1);
    for (let i = 0; i < pos.count; i += 1) {
      p.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i);
      if (keep && !keep(p)) kept[i] = 0;
      if (base) c.copy(base);
      else (paint as Exclude<Paint, string>)(p, c, n);
      const a = [0, 0, 0, 0];
      const b = [0, 0, 0, 0];
      weigh(p, a, b);
      this.position.push(p.x, p.y, p.z);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      this.color.push(c.r, c.g, c.b);
      this.kind.push(SURFACE[surface]);
      this.a.push(...a);
      this.b.push(...b);
    }
    const ix = g.index;
    const flip = m !== undefined && m.determinant() < 0;
    const count = ix ? ix.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const [u, v, w] = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k));
      if (!kept[u] && !kept[v] && !kept[w]) continue;
      this.index.push(first + u, first + (flip ? w : v), first + (flip ? v : w));
    }
    g.dispose();
  }

  /** `skinIndex`/`skinWeight` for a skeleton, or `limb`/`flex` for the animals' vertex shader; `still` things only have a `surface`. */
  build(kind: 'skeleton' | 'limbs' | 'still'): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    if (kind !== 'limbs') g.setAttribute('surface', new THREE.Float32BufferAttribute(this.kind, 1));
    if (kind === 'skeleton') {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.a, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.b, 4));
    } else if (kind === 'limbs') {
      // the surface rides in the spare fourth number: instanced animals are short of attributes
      this.kind.forEach((k, i) => (this.b[i * 4 + 3] = k));
      g.setAttribute('limb', new THREE.Float32BufferAttribute(this.a, 4));
      g.setAttribute('flex', new THREE.Float32BufferAttribute(this.b, 4));
    }
    g.setIndex(this.index);
    return g;
  }
}
