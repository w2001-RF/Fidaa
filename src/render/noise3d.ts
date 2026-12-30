import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';

const SIZE = 48;

/**
 * Tileable 3D noise for the ray-marched clouds: R is billowy base shape
 * (Perlin-like value noise carved by Worley cells), G is finer Worley erosion.
 */
export function cloudNoiseTexture(): THREE.Data3DTexture {
  const lattice = (cells: number, seed: number) => {
    const rng = createSeededRandom(seed);
    return Float32Array.from({ length: cells ** 3 * 3 }, () => rng());
  };
  const worley = (cells: number, seed: number) => {
    const pts = lattice(cells, seed);
    return (x: number, y: number, z: number) => {
      const px = x * cells;
      const py = y * cells;
      const pz = z * cells;
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      const iz = Math.floor(pz);
      let best = 9;
      for (let k = -1; k <= 1; k += 1) {
        for (let j = -1; j <= 1; j += 1) {
          for (let i = -1; i <= 1; i += 1) {
            const cx = (ix + i + cells) % cells;
            const cy = (iy + j + cells) % cells;
            const cz = (iz + k + cells) % cells;
            const o = ((cz * cells + cy) * cells + cx) * 3;
            const dx = ix + i + pts[o] - px;
            const dy = iy + j + pts[o + 1] - py;
            const dz = iz + k + pts[o + 2] - pz;
            const d = dx * dx + dy * dy + dz * dz;
            if (d < best) best = d;
          }
        }
      }
      return 1 - Math.min(1, Math.sqrt(best));
    };
  };
  const value = (cells: number, seed: number) => {
    const v = lattice(cells, seed);
    const at = (x: number, y: number, z: number) => v[(((z % cells) * cells + (y % cells)) * cells + (x % cells)) * 3];
    return (x: number, y: number, z: number) => {
      const px = x * cells;
      const py = y * cells;
      const pz = z * cells;
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      const iz = Math.floor(pz);
      const s = (t: number) => t * t * (3 - 2 * t);
      const fx = s(px - ix);
      const fy = s(py - iy);
      const fz = s(pz - iz);
      const l = (a: number, b: number, t: number) => a + (b - a) * t;
      const plane = (k: number) =>
        l(l(at(ix, iy, k), at(ix + 1, iy, k), fx), l(at(ix, iy + 1, k), at(ix + 1, iy + 1, k), fx), fy);
      return l(plane(iz), plane(iz + 1), fz);
    };
  };

  const v1 = value(4, 1);
  const v2 = value(8, 2);
  const w1 = worley(4, 3);
  const w2 = worley(8, 4);
  const w3 = worley(12, 5);
  const data = new Uint8Array(SIZE ** 3 * 2);
  let o = 0;
  for (let z = 0; z < SIZE; z += 1) {
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const u = x / SIZE;
        const v = y / SIZE;
        const w = z / SIZE;
        const mid = w2(u, v, w);
        data[o] = 255 * (0.38 * v1(u, v, w) + 0.14 * v2(u, v, w) + 0.34 * w1(u, v, w) + 0.14 * mid);
        data[o + 1] = 255 * (0.55 * mid + 0.45 * w3(u, v, w));
        o += 2;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  tex.format = THREE.RGFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 2;
  tex.needsUpdate = true;
  return tex;
}
