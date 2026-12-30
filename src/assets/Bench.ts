import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp } from '../utils/noise';
import { Assembly, tube, type Paint, type Surface } from './Sculpt';

/** The workbench where vehicles, weapons, tools and camp gear are put together. */

export type V = [number, number, number];
const H = Math.PI / 2;

/** The parts bin: shapes placed, painted and hinged into one assembly. */
export class Bench {
  readonly A = new Assembly();
  private hinge: { id: number; at: V; axis: V } = { id: 0, at: [0, 0, 0], axis: [1, 0, 0] };
  /** what follows is placed in this frame */
  frame: THREE.Matrix4 | null = null;
  constructor(readonly near: boolean) {}

  /** What follows moves with this part, about `axis` through `at` (for the rod: `axis` is the crank). */
  on(part: number, at: V = [0, 0, 0], axis: V = [1, 0, 0]): this {
    this.hinge = { id: part, at, axis };
    return this;
  }
  add(g: THREE.BufferGeometry, surface: Surface, paint: Paint, at: V = [0, 0, 0], rot: V = [0, 0, 0], scale: V = [1, 1, 1]): this {
    const { id, at: h, axis } = this.hinge;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    if (this.frame) m.premultiply(this.frame);
    this.A.add(g, surface, paint, (_p, a, b) => {
      [a[0], a[1], a[2]] = h;
      a[3] = id;
      [b[0], b[1], b[2]] = axis;
    }, m);
    return this;
  }
  box(w: number, h: number, d: number, at: V, surface: Surface, paint: Paint, rot?: V, bevel = 0.012): this {
    const r = Math.min(bevel, w * 0.4, h * 0.4, d * 0.4);
    return this.add(this.near && r > 0.003 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), surface, paint, at, rot);
  }
  /** A cylinder along x, y or z. */
  rod(axis: 'x' | 'y' | 'z', r: number | [number, number], len: number, at: V, surface: Surface, paint: Paint, seg = 10): this {
    const [a, b] = typeof r === 'number' ? [r, r] : r;
    return this.add(new THREE.CylinderGeometry(a, b, len, this.near ? seg : Math.max(5, Math.ceil(seg / 2))), surface, paint, at, axis === 'x' ? [0, 0, -H] : axis === 'z' ? [H, 0, 0] : [0, 0, 0]);
  }
  pipe(points: V[], r: number, surface: Surface, paint: Paint, seg = 6): this {
    return this.add(tube(points, points.map(() => r), this.near ? seg : 4), surface, paint);
  }
  /** A turned part: profile of [radius, along] about an axis; `face` says which way along it an open dish looks. */
  turned(profile: [number, number][], at: V, surface: Surface, paint: Paint, seg = 20, axis: 'x' | 'y' | 'z' = 'z', face = 0): this {
    let out = 0;
    for (let i = 1; i < profile.length; i += 1) out += face ? (profile[i - 1][0] - profile[i][0]) * face : (profile[i - 1][0] + profile[i][0]) * (profile[i][1] - profile[i - 1][1]);
    if (out < 0) profile = profile.slice().reverse();
    const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), this.near ? seg : Math.max(7, Math.ceil(seg / 2)));
    return this.add(g, surface, paint, at, axis === 'x' ? [0, 0, -H] : axis === 'z' ? [H, 0, 0] : [0, 0, 0]);
  }
  /** A sheet cut to an outline drawn in the (z, y) plane, `t` thick along x. */
  plate(outline: [number, number][], x: number, t: number, surface: Surface, paint: Paint, holes: [number, number][][] = []): this {
    const s = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
    for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 6 });
    // (z, y, along x) → (x, y, z)
    g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
    return this.add(g, surface, paint, [x + t / 2, 0, 0]);
  }
  /** A curved roof `w` wide springing from height `y`, `len` long about `z`: a sheet with a rim, filled at its ends. */
  vault(r: number, w: number, y: number, len: number, z: number, surface: Surface, paint: Paint): this {
    const half = Math.asin(w / 2 / r);
    const s = new THREE.Shape();
    s.absarc(0, 0, r, H + half, H - half, true);
    s.lineTo(w / 2, r * Math.cos(half) - 0.05);
    s.lineTo(-w / 2, r * Math.cos(half) - 0.05);
    const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: this.near ? 14 : 5 });
    return this.add(g, surface, paint, [0, y - r * Math.cos(half), z - len / 2]);
  }
  /** Rivet heads along a line. */
  rivets(from: V, to: V, n: number, r: number, paint: Paint): this {
    if (this.near) for (let i = 0; i < n; i += 1) {
      const t = n > 1 ? i / (n - 1) : 0;
      this.add(new THREE.OctahedronGeometry(r), 'metal', paint, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t]);
    }
    return this;
  }
  build(kind: 'limbs' | 'still' = 'still'): THREE.BufferGeometry {
    const g = this.A.build(kind);
    g.computeBoundingSphere();
    return g;
  }
}

export const noise = (p: THREE.Vector3) => Math.sin(p.x * 5.1 + Math.sin(p.z * 3.7) * 1.7) * Math.sin(p.y * 6.3 + p.x * 2.1) * Math.sin(p.z * 4.9 + p.y * 3.3);
const MUD = new THREE.Color('#8a6a48');
/** Paint weathered by use: faded on top, streaked, dust climbing from the ground up to `mud`. */
export const worn = (hex: string, mud = 0.8, fade = 0.1): Paint => {
  const base = new THREE.Color(hex);
  return (p, c, n) => {
    c.copy(base).multiplyScalar(1 + fade * n.y + 0.12 * noise(p));
    c.lerp(MUD, clamp((mud - p.y) / mud, 0, 1) * (0.55 + 0.35 * noise(p)));
  };
};
/** Planks across `axis`, `w` wide: each its own shade, dark in the gaps. */
export const planks = (hex: string, axis: 'x' | 'y' | 'z', w: number): Paint => {
  const base = new THREE.Color(hex);
  return (p, c) => {
    const k = Math.floor(p[axis] / w + 1e-3);
    c.copy(base).multiplyScalar(0.8 + 0.35 * Math.abs(Math.sin(k * 12.9 + 4)) + 0.06 * noise(p));
  };
};
