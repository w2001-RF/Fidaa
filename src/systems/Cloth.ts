import * as THREE from 'three';
import { Verlet, wind } from './Verlet';

/** A rectangle of cloth: its top left corner, which way its top edge runs (rotation about Y), its size. */
export type ClothSpec = { x: number; y: number; z: number; angle: number; w: number; h: number; color?: string; /** held by the left side (a flag) or the top (washing) */ hold: 'side' | 'top' };
type Sheet = { v: Verlet; nx: number; ny: number; first: number; cx: number; cy: number; cz: number; r: number; awake: boolean };

const STEP = 1 / 60;
const RANGE = 75;

/**
 * Cloth simulated as a net of points: threads (structural links) keep their
 * length, diagonals resist shear, the wind pushes on each patch by how squarely
 * it faces it, and bodies push it aside. Several sheets share one mesh.
 */
export class Cloth {
  readonly mesh: THREE.Mesh;
  private readonly sheets: Sheet[] = [];
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly air = new Float32Array(3);
  private lag = 0;
  private time = 0;

  constructor(specs: ClothSpec[], material: THREE.Material, cell = 0.16) {
    const uv: number[] = [];
    const color: number[] = [];
    const index: number[] = [];
    let first = 0;
    const c = new THREE.Color();
    for (const s of specs) {
      const nx = Math.max(4, Math.round(s.w / cell) + 1);
      const ny = Math.max(4, Math.round(s.h / cell) + 1);
      const v = new Verlet(nx * ny);
      c.set(s.color ?? '#ffffff');
      const dx = Math.cos(s.angle);
      const dz = -Math.sin(s.angle);
      for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const u = (i / (nx - 1)) * s.w;
          const k = j * nx + i;
          v.place(k, s.x + dx * u, s.y - (j / (ny - 1)) * s.h, s.z + dz * u);
          if (s.hold === 'side' ? i === 0 : j === 0) v.free[k] = 0;
          uv.push(i / (nx - 1), 1 - j / (ny - 1));
          color.push(c.r, c.g, c.b);
          if (i > 0) v.link(k - 1, k);
          if (j > 0) v.link(k - nx, k);
          if (i > 0 && j > 0) {
            v.link(k - nx - 1, k);
            v.link(k - nx, k - 1);
            const o = first + k;
            index.push(o - nx - 1, o - 1, o, o - nx - 1, o, o - nx);
          }
        }
      }
      this.sheets.push({ v, nx, ny, first, cx: s.x + (dx * s.w) / 2, cy: s.y - s.h / 2, cz: s.z + (dz * s.w) / 2, r: Math.hypot(s.w, s.h), awake: false });
      first += nx * ny;
    }
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(first * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.normal = new THREE.BufferAttribute(new Float32Array(first * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.setIndex(index);
    // let every sheet settle into the wind before it is first seen
    for (let k = 0; k < 45; k += 1) for (const s of this.sheets) this.step(s, null);
    for (const s of this.sheets) this.write(s);
    g.computeBoundingSphere();
    if (g.boundingSphere) g.boundingSphere.radius += 1.5;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  /** `body`: the feet of whoever may walk (or ride) into it. */
  update(dt: number, camera: THREE.Vector3, body: THREE.Vector3): void {
    if (dt <= 0) return;
    this.lag = Math.min(this.lag + dt, STEP * 3);
    let moved = false;
    while (this.lag >= STEP) {
      this.lag -= STEP;
      this.time += STEP;
      for (const s of this.sheets) {
        s.awake = Math.hypot(s.cx - camera.x, s.cz - camera.z) < RANGE;
        if (!s.awake) continue;
        this.step(s, body);
        moved = true;
      }
    }
    if (!moved) return;
    for (const s of this.sheets) if (s.awake) this.write(s);
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }

  private step(s: Sheet, body: THREE.Vector3 | null): void {
    const { v, nx } = s;
    wind(s.cx, s.cz, this.time, this.air);
    const [wx, wy, wz] = this.air;
    const N = this.normal.array;
    const p = v.pos;
    const q = v.prev;
    v.integrate(STEP, 0.012, (i, out) => {
      const o = i * 3;
      const n = (s.first + i) * 3;
      // the air pushes along the cloth's normal, by its speed relative to the cloth
      const flutter = 1 + 0.5 * Math.sin(this.time * 7 + (i % nx) * 0.9 + s.cx);
      const rx = wx * flutter - (p[o] - q[o]) / STEP;
      const ry = wy - (p[o + 1] - q[o + 1]) / STEP;
      const rz = wz + (flutter - 1) * 2.5 - (p[o + 2] - q[o + 2]) / STEP;
      const push = (rx * N[n] + ry * N[n + 1] + rz * N[n + 2]) * 2.6;
      out[0] = N[n] * push + rx * 0.35;
      out[1] = N[n + 1] * push - 9.8;
      out[2] = N[n + 2] * push + rz * 0.35;
    });
    if (body && Math.hypot(body.x - s.cx, body.z - s.cz) < s.r + 1 && body.y < s.cy + s.r && body.y + 1.9 > s.cy - s.r) {
      for (let i = 0; i < v.count; i += 1) {
        const o = i * 3;
        if (!v.free[i] || p[o + 1] < body.y || p[o + 1] > body.y + 1.85) continue;
        const dx = p[o] - body.x;
        const dz = p[o + 2] - body.z;
        const d = Math.hypot(dx, dz) || 1e-4;
        if (d >= 0.34) continue;
        p[o] = body.x + (dx / d) * 0.34;
        p[o + 2] = body.z + (dz / d) * 0.34;
      }
    }
    v.satisfy(5);
    this.normals(s);
  }

  private normals(s: Sheet): void {
    const { v, nx, ny } = s;
    const p = v.pos;
    const N = this.normal.array;
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const l = (j * nx + Math.max(0, i - 1)) * 3;
        const r = (j * nx + Math.min(nx - 1, i + 1)) * 3;
        const u = (Math.max(0, j - 1) * nx + i) * 3;
        const d = (Math.min(ny - 1, j + 1) * nx + i) * 3;
        const ax = p[r] - p[l];
        const ay = p[r + 1] - p[l + 1];
        const az = p[r + 2] - p[l + 2];
        const bx = p[u] - p[d];
        const by = p[u + 1] - p[d + 1];
        const bz = p[u + 2] - p[d + 2];
        const x = ay * bz - az * by;
        const y = az * bx - ax * bz;
        const z = ax * by - ay * bx;
        const m = Math.hypot(x, y, z) || 1;
        const o = (s.first + j * nx + i) * 3;
        N[o] = x / m;
        N[o + 1] = y / m;
        N[o + 2] = z / m;
      }
    }
  }

  private write(s: Sheet): void {
    this.position.array.set(s.v.pos, s.first * 3);
  }
}
