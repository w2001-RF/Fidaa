import * as THREE from 'three';
import { PeriodicNoise, clamp } from '../utils/noise';

export type PbrOptions = {
  /** relief height: how steep the brightest-to-darkest step reads */
  relief: number;
  /** roughness multiplier on raised (light) and sunken (dark) texels */
  high: number;
  low: number;
};

/**
 * Normal map (rgb) with roughness packed in alpha, derived from a painted
 * texture by reading its brightness as height (or the height painted beside it,
 * in `userData.height`). One texture fetch gives both.
 */
export function normalRoughnessFrom(source: THREE.CanvasTexture, o: PbrOptions): THREE.DataTexture {
  const canvas = (source.userData.height ?? source.image) as HTMLCanvasElement;
  const n = canvas.width;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const px = ctx.getImageData(0, 0, n, n).data;
  const h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i += 1) h[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
  return packNormals(h, n, o.relief, (v) => o.low + (o.high - o.low) * v, true);
}

function packNormals(h: Float32Array, n: number, relief: number, rough: (height: number, i: number) => number, flipY: boolean): THREE.DataTexture {
  const out = new Uint8Array(n * n * 4);
  const at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * relief;
      const dy = (at(x, y + 1) - at(x, y - 1)) * relief * (flipY ? -1 : 1);
      const l = 1 / Math.hypot(dx, dy, 1);
      // canvas textures are flipped on upload, data textures are not
      const o = ((flipY ? n - 1 - y : y) * n + x) * 4;
      out[o] = (-dx * l * 0.5 + 0.5) * 255;
      out[o + 1] = (-dy * l * 0.5 + 0.5) * 255;
      out[o + 2] = (l * 0.5 + 0.5) * 255;
      out[o + 3] = clamp(rough(at(x, y), y * n + x), 0, 1) * 255;
    }
  }
  return dataTexture(out, n);
}

function dataTexture(data: Uint8Array, n: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Make a standard material read its roughness from the normal map's alpha. */
export function packedRoughness(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      'float roughnessFactor = roughness * texture2D( normalMap, vNormalMapUv ).a;',
    );
  };
  m.customProgramCacheKey = () => 'packed-roughness';
  return m;
}

/**
 * Ground layers for the terrain shader. RG: slope of the surface, B: height
 * (for displacement and blending), A: brightness.
 */
export function groundLayers(): { soil: THREE.DataTexture; rock: THREE.DataTexture } {
  const n = 512;
  const noise = new PeriodicNoise(7);
  const h = new Float32Array(n * n);

  // soil: rippled sand, with half-buried pebbles
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const u = x / n;
      const v = y / n;
      const warp = noise.fbm(u, v, 3, 3) * 0.5;
      const ripple = 0.5 + 0.5 * Math.sin((v * 14 + warp * 3) * Math.PI * 2);
      h[y * n + x] = 0.34 + noise.fbm(u, v, 5, 4) * 0.22 + ripple * 0.05 + noise.fbm(u, v, 48, 2) * 0.05;
    }
  }
  let seed = 41;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tone = new Float32Array(n * n).fill(1);
  for (let k = 0; k < 520; k += 1) {
    const r = 1.6 + rnd() ** 5 * 8;
    const cx = rnd() * n;
    const cy = rnd() * n;
    const sx = 0.7 + rnd() * 0.6;
    const a = rnd() * Math.PI;
    const top = 0.24 + (r / 10) * 0.26;
    const shade = 0.8 + rnd() * 0.32;
    const R = Math.ceil(r * 1.6);
    for (let j = -R; j <= R; j += 1) {
      for (let i = -R; i <= R; i += 1) {
        const p = (i * Math.cos(a) + j * Math.sin(a)) / (r * sx);
        const q = (-i * Math.sin(a) + j * Math.cos(a)) / r;
        const d = p * p + q * q;
        if (d >= 1) continue;
        const o = ((Math.floor(cy) + j + n) % n) * n + ((Math.floor(cx) + i + n) % n);
        const y = 0.3 + top * Math.sqrt(1 - d);
        if (y > h[o]) {
          h[o] = y;
          tone[o] = shade;
        }
      }
    }
  }
  const pack = (relief: number, bright: (i: number) => number) => {
    const t = packNormals(h, n, relief, () => 0, false);
    const d = t.image.data as Uint8Array;
    for (let i = 0; i < n * n; i += 1) {
      d[i * 4 + 2] = clamp(h[i], 0, 1) * 255;
      d[i * 4 + 3] = clamp(bright(i), 0, 1) * 255;
    }
    return t;
  };
  const soil = pack(6, (i) => (0.6 + h[i] * 0.42) * tone[i]);

  // rock: blocky fractured slabs, cracks between them
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const u = x / n;
      const v = y / n;
      const a = noise.fbm(u, v, 4, 5);
      const b = Math.abs(noise.fbm(u, v, 6, 3));
      const c = Math.abs(noise.fbm(u, v, 13, 2));
      const terrace = Math.round((a * 0.5 + 0.5) * 7) / 7;
      h[y * n + x] = clamp(0.25 + terrace * 0.5 + a * 0.2 - Math.max(0, 0.08 - b) * 3 - Math.max(0, 0.05 - c) * 2 + noise.fbm(u, v, 40, 2) * 0.06, 0, 1);
    }
  }
  const rock = pack(7, (i) => 0.5 + h[i] * 0.5);
  return { soil, rock };
}
