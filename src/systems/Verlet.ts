/**
 * Verlet points held together by distance constraints: the cloth and the
 * horses' hair. Positions and previous positions live in flat arrays; a
 * point with inverse mass 0 is pinned.
 */
export class Verlet {
  readonly pos: Float32Array;
  readonly prev: Float32Array;
  readonly free: Uint8Array;
  private readonly links: number[] = [];
  private readonly rest: number[] = [];

  constructor(readonly count: number) {
    this.pos = new Float32Array(count * 3);
    this.prev = new Float32Array(count * 3);
    this.free = new Uint8Array(count).fill(1);
  }

  place(i: number, x: number, y: number, z: number): void {
    this.pos.set([x, y, z], i * 3);
    this.prev.set([x, y, z], i * 3);
  }

  /** Hold a and b at the distance they are now. */
  link(a: number, b: number): void {
    const p = this.pos;
    this.links.push(a * 3, b * 3);
    this.rest.push(Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]));
  }

  /**
   * The body wearing points first..first+n went (dx, dy, dz): whatever is beyond `most` metres takes
   * them along. They feel the wind of a run, never that of a gallop, a jeep or a plane, which would
   * turn a robe inside out.
   */
  carry(first: number, n: number, dx: number, dy: number, dz: number, most: number): void {
    const far = Math.hypot(dx, dy, dz);
    if (far <= most) return;
    const k = 1 - most / far;
    const by = [dx * k, dy * k, dz * k];
    for (let o = first * 3; o < (first + n) * 3; o += 1) {
      this.pos[o] += by[o % 3];
      this.prev[o] += by[o % 3];
    }
  }

  /** Coast on (losing `damping` of the speed) under an acceleration; `force` returns it for point i in `out`. */
  integrate(dt: number, damping: number, force: (i: number, out: Float32Array) => void): void {
    const { pos, prev } = this;
    const f = this.acc;
    for (let i = 0; i < this.count; i += 1) {
      if (!this.free[i]) continue;
      force(i, f);
      for (let k = 0; k < 3; k += 1) {
        const o = i * 3 + k;
        const v = (pos[o] - prev[o]) * (1 - damping);
        prev[o] = pos[o];
        pos[o] += v + f[k] * dt * dt;
      }
    }
  }
  private readonly acc = new Float32Array(3);

  satisfy(iterations: number): void {
    const { pos, free, links, rest } = this;
    for (let it = 0; it < iterations; it += 1) {
      for (let l = 0; l < rest.length; l += 1) {
        const a = links[l * 2];
        const b = links[l * 2 + 1];
        const wa = free[a / 3];
        const wb = free[b / 3];
        if (!wa && !wb) continue;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const k = (d - rest[l]) / d / (wa + wb);
        pos[a] += dx * k * wa;
        pos[a + 1] += dy * k * wa;
        pos[a + 2] += dz * k * wa;
        pos[b] -= dx * k * wb;
        pos[b + 1] -= dy * k * wb;
        pos[b + 2] -= dz * k * wb;
      }
    }
  }
}

/** The breeze (m/s) at a place and time: a steady westerly with gusts travelling through it. */
export function wind(x: number, z: number, t: number, out: Float32Array): void {
  const gust = 0.55 + 0.3 * Math.sin(t * 0.9 - x * 0.05) + 0.25 * Math.sin(t * 2.3 - x * 0.11 + z * 0.07);
  out[0] = 5.5 * gust;
  out[1] = 0.5 * Math.sin(t * 3.1 + x * 0.4);
  out[2] = 2.2 * Math.sin(t * 0.7 + z * 0.05) + 1.2 * Math.sin(t * 2.9 + x * 0.3);
}
