import * as THREE from 'three';
import { PeriodicNoise, clamp } from '../utils/noise';
import { createSeededRandom } from '../utils/random';
import { normalRoughnessFrom, packedRoughness, type PbrOptions } from './Pbr';

export type MaterialRole =
  | 'plaster'
  | 'pise'
  | 'wood'
  | 'metal'
  | 'tile'
  | 'fabric'
  | 'stone'
  | 'foliage'
  | 'dark'
  | 'glow'
  | 'paper'
  | 'iron';

/**
 * Shared material roles (technical-art.md "material kit"). Every mesh that
 * plays the same part reuses one material; tint comes from vertex colours.
 */
export class MaterialLibrary {
  readonly materials: Record<MaterialRole, THREE.Material>;
  /** Night factor drives lantern/window glow. */
  private readonly glow: THREE.MeshStandardMaterial;

  constructor() {
    // Each painter fills the colour and, beside it, the height the relief is read from.
    // lime over earth: trowel sweeps, chopped straw, pits, hairline cracks
    const plasterTex = makeTexture(512, (ctx, size, rng, noise, h) => {
      paintNoise(ctx, size, noise, 0.88, 0.07, 0.05);
      paintNoise(h, size, noise, 0.62, 0.1, 0.07);
      grain(ctx, size, rng, 9);
      const sweeps = new Path2D();
      for (let i = 0; i < 46; i += 1) {
        const x = rng() * size;
        const y = rng() * size;
        const r = 40 + rng() * 70;
        const a0 = -0.5 + rng() * 0.5;
        sweeps.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r);
        sweeps.arc(x, y, r, a0, a0 + 0.5 + rng() * 0.8);
      }
      stroke(ctx, size, sweeps, 'rgba(255,240,220,0.07)', 7);
      stroke(h, size, sweeps, 'rgba(255,255,255,0.16)', 6);
      const straw = strands(size, rng, 420, 4, 13);
      stroke(ctx, size, straw, 'rgba(236,206,140,0.34)', 1.1);
      stroke(h, size, straw, 'rgba(255,255,255,0.3)', 1.2);
      const pits = dots(size, rng, 240, 0.7, 2.4);
      fill(ctx, size, pits, 'rgba(84,52,32,0.28)');
      fill(h, size, pits, 'rgba(0,0,0,0.5)');
      const cracks = crackle(size, rng, 5, 11);
      stroke(ctx, size, cracks, 'rgba(70,40,25,0.26)', 0.8);
      stroke(h, size, cracks, 'rgba(0,0,0,0.4)', 1.2);
    });

    // rammed earth: lifts of the formwork, layers beaten down, putlog holes, gravel
    const piseTex = makeTexture(512, (ctx, size, rng, noise, h) => {
      paintNoise(ctx, size, noise, 0.86, 0.08, 0.06);
      paintNoise(h, size, noise, 0.58, 0.12, 0.08);
      grain(ctx, size, rng, 12);
      const lift = size / 4;
      for (let k = 0; k < 4; k += 1) {
        const y = k * lift;
        // three or four beaten layers in each lift, darker where the earth was damper
        for (let j = 1; j < 5; j += 1) {
          const ly = y + (j * lift) / 5;
          for (let x = 0; x < size; x += 8) {
            const w = Math.sin((x / size) * Math.PI * 2 * (j + 1) + k * 2.1) * 3;
            ctx.fillStyle = `rgba(90,48,24,${rng() * 0.07})`;
            ctx.fillRect(x, ly + w, 8, 3 + rng() * 5);
            h.fillStyle = `rgba(0,0,0,${rng() * 0.09})`;
            h.fillRect(x, ly + w, 8, 4);
          }
        }
        ctx.fillStyle = 'rgba(60,30,15,0.15)';
        ctx.fillRect(0, y, size, 2);
        ctx.fillStyle = 'rgba(255,230,200,0.09)';
        ctx.fillRect(0, y + 3, size, 4);
        h.fillStyle = 'rgba(0,0,0,0.22)';
        h.fillRect(0, y, size, 3);
        h.fillStyle = 'rgba(255,255,255,0.14)';
        h.fillRect(0, y + 3, size, 5);
        const x = (((k * 2 + (k >> 1)) % 4) / 4 + 0.05 + rng() * 0.12) * size;
        ctx.fillStyle = 'rgba(30,15,8,0.5)';
        ctx.fillRect(x, y + 13, 8, 8);
        ctx.fillStyle = 'rgba(70,36,18,0.12)';
        ctx.fillRect(x + 1, y + 21, 5, 18 + rng() * 22);
        h.fillStyle = 'rgba(0,0,0,0.9)';
        h.fillRect(x, y + 13, 8, 8);
      }
      const gravel = dots(size, rng, 520, 0.9, 3.6);
      fill(ctx, size, gravel, 'rgba(255,232,204,0.13)');
      fill(h, size, gravel, 'rgba(255,255,255,0.34)');
      const pits = dots(size, rng, 360, 0.8, 2.8);
      fill(ctx, size, pits, 'rgba(80,40,20,0.2)');
      fill(h, size, pits, 'rgba(0,0,0,0.42)');
      const straw = strands(size, rng, 260, 4, 11);
      stroke(ctx, size, straw, 'rgba(230,196,128,0.28)', 1);
      stroke(h, size, straw, 'rgba(255,255,255,0.2)', 1.1);
      const cracks = crackle(size, rng, 3, 13);
      stroke(ctx, size, cracks, 'rgba(52,26,12,0.24)', 0.9);
      stroke(h, size, cracks, 'rgba(0,0,0,0.4)', 1.3);
    });

    // four planks, each its own tone: grain bending round the knots, splits, hand-made nails
    const woodTex = makeTexture(256, (ctx, size, rng, _noise, h) => {
      const plank = size / 4;
      const img = ctx.createImageData(size, size);
      const hi = h.createImageData(size, size);
      for (let p = 0; p < 4; p += 1) {
        const tone = 0.9 + rng() * 0.16;
        const phase = rng() * 9;
        const knots = [0, 1].map((k) => ({ x: (0.25 + rng() * 0.5) * plank, y: (k * 0.5 + 0.12 + rng() * 0.26) * size, r: 3 + rng() * 4 }));
        for (let x = 0; x < plank; x += 1) {
          for (let y = 0; y < size; y += 1) {
            let bend = Math.sin((y / size) * Math.PI * 2 + phase) * 2.2;
            let dark = 0;
            for (const k of knots) {
              const dy = Math.abs(y - k.y) > size / 2 ? size - Math.abs(y - k.y) : Math.abs(y - k.y);
              const d = Math.hypot(x - k.x, dy * 0.6);
              bend += Math.sign(x - k.x) * -7 * Math.exp(-d / (k.r * 2));
              if (d < k.r) dark = 1 - (d / k.r) * 0.5;
            }
            const g = x + bend;
            const line = Math.sin(g * 0.95 + phase) * 0.5 + Math.sin(g * 2.7 + phase * 2) * 0.28 + Math.sin(g * 0.31) * 0.3;
            const v = clamp(tone * (0.8 + line * 0.1) + (rng() - 0.5) * 0.06 - dark * 0.3, 0, 1);
            const edge = x < 2 ? 0.25 : x < 4 || x > plank - 3 ? 0.82 : 1;
            const o = (y * size + p * plank + x) * 4;
            img.data[o] = 205 * v * edge;
            img.data[o + 1] = 172 * v * edge;
            img.data[o + 2] = 138 * v * edge;
            img.data[o + 3] = 255;
            hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = clamp(0.62 + line * 0.14 - dark * 0.12, 0, 1) * 255 * edge;
            hi.data[o + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      h.putImageData(hi, 0, 0);
      for (let p = 0; p < 4; p += 1) {
        for (const y of [size * 0.08, size * 0.58]) {
          for (const x of [0.22, 0.78]) {
            const nx = (p + x) * plank;
            const ny = y + rng() * 6;
            ctx.fillStyle = 'rgba(70,38,20,0.3)';
            ctx.fillRect(nx - 1, ny, 2, 12 + rng() * 10);
            disc(ctx, nx, ny, 2.6, '#3b322b');
            disc(h, nx, ny, 3.4, '#606060');
            disc(h, nx, ny, 2.6, '#f4f4f4');
          }
        }
      }
    });

    // zellige: cut glazed pieces, no two fired alike, set a hair out of level in lime
    const zelligeTex = makeTexture(512, (ctx, size, rng, _noise, h) => {
      ctx.fillStyle = '#eee6d4';
      ctx.fillRect(0, 0, size, size);
      h.fillStyle = '#b0b0b0';
      h.fillRect(0, 0, size, size);
      const cell = size / 4;
      const piece = (cx: number, cy: number, outer: number, inner: number, color: string) => {
        drawStar(ctx, cx, cy, outer, inner, 8, color, 'rgba(66,56,44,0.75)');
        // each sherd takes the glaze a little differently
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
          const w = Math.PI / 8;
          const poly = (c: CanvasRenderingContext2D, fill: string) => {
            c.beginPath();
            c.moveTo(cx, cy);
            c.lineTo(cx + Math.cos(a - w) * inner, cy + Math.sin(a - w) * inner);
            c.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
            c.lineTo(cx + Math.cos(a + w) * inner, cy + Math.sin(a + w) * inner);
            c.closePath();
            c.fillStyle = fill;
            c.fill();
          };
          const t = rng();
          poly(ctx, t > 0.5 ? `rgba(255,255,255,${(t - 0.5) * 0.3})` : `rgba(0,0,0,${(0.5 - t) * 0.36})`);
          const lv = Math.round(190 + rng() * 50);
          poly(h, `rgb(${lv},${lv},${lv})`);
        }
        drawStar(h, cx, cy, outer, inner, 8, null, '#202020');
      };
      for (let gy = 0; gy < 4; gy += 1) {
        for (let gx = 0; gx < 4; gx += 1) {
          const cx = gx * cell + cell / 2;
          const cy = gy * cell + cell / 2;
          piece(cx, cy, cell * 0.46, cell * 0.3, (gx + gy) % 2 === 0 ? '#1f6b4e' : '#20406e');
          piece(cx, cy, cell * 0.2, cell * 0.12, '#d79a3b');
        }
      }
      for (let gy = 0; gy <= 4; gy += 1) {
        for (let gx = 0; gx <= 4; gx += 1) {
          disc(ctx, gx * cell, gy * cell, cell * 0.13, '#54483a');
          disc(ctx, gx * cell, gy * cell, cell * 0.118, '#7a1f22');
          disc(h, gx * cell, gy * cell, cell * 0.13, '#202020');
          disc(h, gx * cell, gy * cell, cell * 0.118, '#dadada');
        }
      }
      for (const [c, color] of [[ctx, 'rgba(66,56,44,0.6)'], [h, '#202020']] as const) {
        c.strokeStyle = color;
        c.lineWidth = 2;
        c.beginPath();
        for (let i = 0; i <= 4; i += 1) {
          // the joints stop at the stars: only the white pieces between them are cut
          for (let j = 0; j < 4; j += 1) {
            c.moveTo(i * cell, j * cell + cell * 0.13);
            c.lineTo(i * cell, (j + 1) * cell - cell * 0.13);
            c.moveTo(j * cell + cell * 0.13, i * cell);
            c.lineTo((j + 1) * cell - cell * 0.13, i * cell);
          }
        }
        c.stroke();
      }
      // chipped glaze, down to the biscuit
      const chips = dots(size, rng, 90, 0.8, 2.6);
      fill(ctx, size, chips, 'rgba(196,150,112,0.8)');
      fill(h, size, chips, '#404040');
    });

    // corrugated sheet: nail heads with their washers, rust run down from them
    const metalTex = makeTexture(256, (ctx, size, rng, _noise, h) => {
      for (let x = 0; x < size; x += 1) {
        const s = Math.sin((x / size) * Math.PI * 16);
        const g = Math.round((0.74 + s * 0.14) * 255);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(x, 0, 1, size);
        const k = Math.round((0.55 + s * 0.4) * 255);
        h.fillStyle = `rgb(${k},${k},${k})`;
        h.fillRect(x, 0, 1, size);
      }
      grain(ctx, size, rng, 14);
      for (let i = 0; i < 42; i += 1) {
        const x = rng() * size;
        const y = rng() * size * 0.7;
        const len = 24 + rng() * 90;
        const run = ctx.createLinearGradient(0, y, 0, y + len);
        run.addColorStop(0, `rgba(130,60,20,${0.18 + rng() * 0.3})`);
        run.addColorStop(1, 'rgba(130,60,20,0)');
        ctx.fillStyle = run;
        ctx.fillRect(x, y, 2 + rng() * 6, len);
      }
      const spots = dots(size, rng, 260, 0.6, 2.6);
      fill(ctx, size, spots, 'rgba(112,50,18,0.38)');
      fill(h, size, spots, 'rgba(0,0,0,0.14)');
      for (let k = 0; k < 4; k += 1) {
        for (const y of [18, 146]) {
          const x = ((k * 2 + 0.25) / 8) * size;
          disc(ctx, x, y, 4.4, 'rgba(90,44,20,0.7)');
          disc(ctx, x, y, 2.6, '#8d8a84');
          disc(h, x, y, 4, '#ffffff');
        }
      }
    });

    // hand-loomed wool: over and under, the yarn uneven
    const fabricTex = makeTexture(256, (ctx, size, rng, _noise, h) => {
      const img = ctx.createImageData(size, size);
      const hi = h.createImageData(size, size);
      const thick = Array.from({ length: size / 2 }, () => 0.94 + rng() * 0.1);
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const over = ((x >> 2) + (y >> 2)) % 2 === 0;
          const across = Math.sin((((over ? y : x) % 4) + 0.5) * (Math.PI / 4));
          const along = Math.sin((((over ? x : y) % 4) + 0.5) * (Math.PI / 4));
          const yarn = over ? thick[y >> 2] : thick[(x >> 2) + size / 4];
          const o = (y * size + x) * 4;
          const c = clamp((0.72 + across * 0.16 + along * 0.05) * yarn + (rng() - 0.5) * 0.05, 0, 1) * 255;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = c;
          hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = (0.2 + across * 0.45 + along * 0.3) * 255;
          img.data[o + 3] = hi.data[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      h.putImageData(hi, 0, 0);
    });

    // dressed stone and fired clay: grain, pits, the marks of the point
    const stoneTex = makeTexture(256, (ctx, size, rng, noise, h) => {
      paintNoise(ctx, size, noise, 0.84, 0.16, 0.05);
      paintNoise(h, size, noise, 0.6, 0.2, 0.08);
      grain(ctx, size, rng, 16);
      const marks = new Path2D();
      for (let i = 0; i < 170; i += 1) {
        const x = rng() * size;
        const y = rng() * size;
        const l = 4 + rng() * 7;
        marks.moveTo(x, y);
        marks.lineTo(x + l, y + l * (0.7 + rng() * 0.5));
      }
      stroke(ctx, size, marks, 'rgba(50,40,30,0.12)', 1.4);
      stroke(h, size, marks, 'rgba(0,0,0,0.26)', 1.6);
      const pits = dots(size, rng, 200, 0.6, 2.2);
      fill(ctx, size, pits, 'rgba(50,38,28,0.26)');
      fill(h, size, pits, 'rgba(0,0,0,0.45)');
    });

    const paperTex = makeLeafletTexture();

    this.glow = new THREE.MeshStandardMaterial({
      color: '#2a1a0a',
      emissive: '#ffb347',
      emissiveIntensity: 0.2,
      roughness: 0.6,
    });

    const std = (params: THREE.MeshStandardMaterialParameters) =>
      new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffffff', ...params });

    // each painted texture also gives its relief and roughness
    const pbr = (map: THREE.CanvasTexture, o: PbrOptions, params: THREE.MeshStandardMaterialParameters) =>
      packedRoughness(std({ map, normalMap: normalRoughnessFrom(map, o), ...params }));

    this.materials = {
      plaster: weathered(pbr(plasterTex, { relief: 3.2, high: 0.92, low: 1 }, { roughness: 1 })),
      pise: weathered(pbr(piseTex, { relief: 3.6, high: 0.95, low: 1 }, { roughness: 1 })),
      wood: pbr(woodTex, { relief: 2.6, high: 0.7, low: 1 }, { roughness: 0.95 }),
      metal: pbr(metalTex, { relief: 2.6, high: 0.75, low: 1 }, { roughness: 0.75, metalness: 0.55 }),
      // the glaze shines, the joints do not
      tile: pbr(zelligeTex, { relief: 1.1, high: 0.12, low: 1 }, { roughness: 0.95, metalness: 0.02 }),
      fabric: pbr(fabricTex, { relief: 0.9, high: 0.9, low: 1 }, { roughness: 1, side: THREE.DoubleSide }),
      stone: pbr(stoneTex, { relief: 3, high: 0.82, low: 1 }, { roughness: 0.95 }),
      foliage: std({ roughness: 0.85, side: THREE.DoubleSide }),
      dark: std({ roughness: 0.95 }),
      glow: this.glow,
      paper: new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.9, side: THREE.DoubleSide }),
      iron: std({ roughness: 0.45, metalness: 0.8 }),
    };
  }

  setNightFactor(night: number): void {
    this.glow.emissiveIntensity = 0.25 + night * 3.2;
  }
}

type Painter = (ctx: CanvasRenderingContext2D, size: number, rng: () => number, noise: PeriodicNoise, height: CanvasRenderingContext2D) => void;

let textureSeed = 11;
function makeTexture(size: number, paint: Painter): THREE.CanvasTexture {
  const [ctx, height] = [0, 1].map(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c) throw new Error('2D canvas unavailable');
    return c;
  });
  textureSeed += 1;
  paint(ctx, size, createSeededRandom(textureSeed), new PeriodicNoise(textureSeed), height);
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.userData.height = height.canvas;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Earth walls repeat their texture every three metres. The same map read again,
 * very large and then drawn out downwards, breaks the repeat and leaves the
 * stains of old rains, for two more reads and no more memory.
 */
function weathered(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const packed = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    packed.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float broad = texture2D( map, vMapUv * 0.131 + 0.37, 1.5 ).g;
      float rain = texture2D( map, vMapUv * vec2( 0.19, 0.021 ) + 0.11, 1.5 ).g;
      diffuseColor.rgb *= 1.0 + ( broad - 0.7 ) * 0.85;
      diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.8, 0.76, 0.72 ), smoothstep( 0.73, 0.6, rain ) * 0.5 );`,
    );
  };
  m.customProgramCacheKey = () => 'packed-roughness-weathered';
  return m;
}

/** Draw a path so that what leaves the tile on one side comes back on the other. */
function around(ctx: CanvasRenderingContext2D, size: number, draw: () => void): void {
  for (let j = -1; j <= 1; j += 1) {
    for (let i = -1; i <= 1; i += 1) {
      ctx.setTransform(1, 0, 0, 1, i * size, j * size);
      draw();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function stroke(ctx: CanvasRenderingContext2D, size: number, path: Path2D, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  around(ctx, size, () => ctx.stroke(path));
}

function fill(ctx: CanvasRenderingContext2D, size: number, path: Path2D, color: string): void {
  ctx.fillStyle = color;
  around(ctx, size, () => ctx.fill(path));
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Pits and pebbles, many small for one large. */
function dots(size: number, rng: () => number, count: number, min: number, max: number): Path2D {
  const path = new Path2D();
  for (let i = 0; i < count; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const r = min + (max - min) * rng() ** 3;
    const turn = rng() * Math.PI;
    path.moveTo(x + Math.cos(turn) * r, y + Math.sin(turn) * r);
    path.ellipse(x, y, r, r * (0.55 + rng() * 0.45), turn, 0, Math.PI * 2);
  }
  return path;
}

/** Chopped straw, lying every way. */
function strands(size: number, rng: () => number, count: number, min: number, max: number): Path2D {
  const path = new Path2D();
  for (let i = 0; i < count; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const a = rng() * Math.PI;
    const l = min + rng() * (max - min);
    path.moveTo(x, y);
    path.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rng() * 2, y + Math.sin(a) * l * 0.5 + rng() * 2, x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  return path;
}

/** Drying cracks: they wander downwards and fork. */
function crackle(size: number, rng: () => number, count: number, step: number): Path2D {
  const path = new Path2D();
  const run = (x0: number, y0: number, a0: number, n: number, fork: boolean) => {
    let x = x0;
    let y = y0;
    let a = a0;
    path.moveTo(x, y);
    for (let s = 0; s < n; s += 1) {
      a += (rng() - 0.5) * 1.1;
      x += Math.cos(a) * step * (0.4 + rng() * 0.6);
      y += Math.sin(a) * step * (0.4 + rng() * 0.6);
      path.lineTo(x, y);
      if (fork && rng() < 0.28) {
        run(x, y, a + (rng() < 0.5 ? -0.9 : 0.9), 3, false);
        path.moveTo(x, y);
      }
    }
  };
  for (let i = 0; i < count; i += 1) run(rng() * size, rng() * size, rng() * Math.PI, 5 + Math.floor(rng() * 5), true);
  return path;
}

/** Fine dust over everything already painted. */
function grain(ctx: CanvasRenderingContext2D, size: number, rng: () => number, amount: number): void {
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const d = (rng() - 0.5) * 2 * amount;
    img.data[i] += d;
    img.data[i + 1] += d;
    img.data[i + 2] += d;
  }
  ctx.putImageData(img, 0, 0);
}

/** Cloudy base, worked out at 256 texels at most and enlarged: the detail comes from what is drawn over it. */
function paintNoise(ctx: CanvasRenderingContext2D, size: number, noise: PeriodicNoise, base: number, amp: number, fine: number): void {
  const n = Math.min(size, 256);
  const img = ctx.createImageData(n, n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const u = x / n;
      const v = y / n;
      const val = clamp(base + noise.fbm(u, v, 4, 4) * amp * 2 + noise.fbm(u, v, 32, 2) * fine * 2, 0, 1);
      const o = (y * n + x) * 4;
      img.data[o] = Math.round(val * 255);
      img.data[o + 1] = Math.round(val * 250);
      img.data[o + 2] = Math.round(val * 244);
      img.data[o + 3] = 255;
    }
  }
  if (n === size) {
    ctx.putImageData(img, 0, 0);
    return;
  }
  const small = document.createElement('canvas');
  small.width = small.height = n;
  small.getContext('2d')?.putImageData(img, 0, 0);
  const k = size / n;
  ctx.drawImage(small, 0, 0, n * k, n * k);
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  points: number,
  color: string | null,
  joint?: string,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  if (color) {
    ctx.fillStyle = color;
    ctx.fill();
  }
  if (joint) {
    ctx.strokeStyle = joint;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** Independence leaflet: hand-printed tract with Arabic and French text. */
function makeLeafletTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = '#efe6cf';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(120,90,50,0.15)';
  for (let i = 0; i < 400; i += 1) ctx.fillRect((i * 97) % w, (i * 53) % h, 2, 2);
  ctx.fillStyle = '#9c1c1c';
  ctx.fillRect(14, 14, w - 28, 70);
  // green pentagram (Moroccan flag, 1915)
  ctx.strokeStyle = '#1d6b3a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = 0; i <= 5; i += 1) {
    const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
    const x = w / 2 + Math.cos(a) * 26;
    const y = 49 + Math.sin(a) * 26;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#1b140c';
  ctx.textAlign = 'center';
  ctx.font = 'bold 30px serif';
  ctx.fillText('الاستقلال', w / 2, 130);
  ctx.font = 'bold 20px serif';
  ctx.fillText('INDÉPENDANCE', w / 2, 162);
  ctx.font = '14px serif';
  const lines = ['Le peuple marocain', 'réclame sa liberté', '— 11 janvier 1944 —', '', 'عاش المغرب حرا', 'Vive le Maroc libre'];
  lines.forEach((line, i) => ctx.fillText(line, w / 2, 200 + i * 24));
  ctx.strokeStyle = '#1b140c';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
