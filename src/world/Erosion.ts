import { clamp } from '../utils/noise';
import { createSeededRandom } from '../utils/random';

/**
 * Hydraulic erosion of a square heightfield: thousands of raindrops run
 * downhill, pick up soil where they are fast and drop it where they slow,
 * which cuts gullies into slopes and lays fans at their feet.
 *
 * `strength(i, j)` (0..1) protects places that must keep their shape.
 * Returns the water that passed over each vertex, 0..1, for colouring gullies.
 */
export function erode(heights: Float32Array, n: number, cell: number, strength: (i: number, j: number) => number, drops: number, seed: number): Float32Array {
  const rng = createSeededRandom(seed);
  const flow = new Float32Array(n * n);
  const mask = new Float32Array(n * n);
  const sources: number[] = [];
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const m = i < 2 || j < 2 || i > n - 3 || j > n - 3 ? 0 : clamp(strength(i, j), 0, 1);
      mask[j * n + i] = m;
      if (m > 0.05) sources.push(j * n + i);
    }
  }
  if (sources.length === 0) return flow;
  const before = heights.slice();
  for (let d = 0; d < drops; d += 1) {
    const s = sources[Math.floor(rng() * sources.length)];
    let x = (s % n) + rng() * 0.98;
    let y = Math.floor(s / n) + rng() * 0.98;
    let dx = 0;
    let dy = 0;
    let speed = 1;
    let water = 1;
    let soil = 0;
    for (let life = 0; life < 48; life += 1) {
      const i = Math.floor(x);
      const j = Math.floor(y);
      if (i < 1 || j < 1 || i > n - 3 || j > n - 3) break;
      const u = x - i;
      const v = y - j;
      const o = j * n + i;
      const a = heights[o];
      const b = heights[o + 1];
      const c = heights[o + n];
      const e = heights[o + n + 1];
      const gx = ((b - a) * (1 - v) + (e - c) * v) / cell;
      const gy = ((c - a) * (1 - u) + (e - b) * u) / cell;
      const h = a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + e * u * v;
      dx = dx * 0.12 - gx * 0.88;
      dy = dy * 0.12 - gy * 0.88;
      const l = Math.hypot(dx, dy);
      if (l < 1e-5) break;
      dx /= l;
      dy /= l;
      const nx = x + dx;
      const ny = y + dy;
      const ni = Math.floor(nx);
      const nj = Math.floor(ny);
      if (ni < 0 || nj < 0 || ni > n - 2 || nj > n - 2) break;
      const nu = nx - ni;
      const nv = ny - nj;
      const p = nj * n + ni;
      const nh = heights[p] * (1 - nu) * (1 - nv) + heights[p + 1] * nu * (1 - nv) + heights[p + n] * (1 - nu) * nv + heights[p + n + 1] * nu * nv;
      const drop = h - nh;
      const capacity = Math.max(drop / cell, 0.01) * speed * water * 1.5;
      let amount: number;
      if (drop < 0) amount = Math.min(-drop, soil); // fill the hollow it is stuck in
      else if (soil > capacity) amount = (soil - capacity) * 0.3;
      else amount = -Math.min((capacity - soil) * 0.3, drop * 0.5);
      const m = mask[o];
      amount *= amount < 0 ? m : Math.min(1, m * 4);
      heights[o] += amount * (1 - u) * (1 - v);
      heights[o + 1] += amount * u * (1 - v);
      heights[o + n] += amount * (1 - u) * v;
      heights[o + n + 1] += amount * u * v;
      soil = Math.max(0, soil - amount);
      flow[o] += water;
      speed = Math.min(6, Math.sqrt(Math.max(0, speed * speed + drop * 1.2)));
      water *= 0.965;
      x = nx;
      y = ny;
    }
  }
  // keep the overall relief: no vertex strays further than its mask allows
  for (let k = 0; k < heights.length; k += 1) {
    const m = mask[k];
    heights[k] = before[k] + clamp(heights[k] - before[k], -9 * m, 2.5 * m);
    flow[k] = clamp(Math.log2(1 + flow[k]) / 7, 0, 1) * m;
  }
  return flow;
}
