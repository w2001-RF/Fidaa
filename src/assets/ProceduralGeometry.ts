import * as THREE from 'three';
import { Noise2D, smoothstep } from '../utils/noise';

/**
 * Generated building shapes: hand-laid earth walls, ribbed domes, worn merlons
 * and corrugated sheet. Irregularity comes from noise at the piece's own place in
 * the world, never from the world's random sequence, so the layout stays the same.
 */
const NOISE = new Noise2D(1945);
/** deepest hollow in a hand-laid wall (m) */
const HOLLOW = 0.12;

/** 0..1, fixed for a spot in the world. */
export function placeHash(x: number, y: number, z: number): number {
  const s = Math.sin(x * 12.9898 + y * 37.719 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export type EarthOpts = {
  /** how far the walls lean in from bottom to top (m) */
  batter?: number;
  /** corner radius */
  round?: number;
  /** walls rise this far above the roof, `rim` thick */
  parapet?: number;
  rim?: number;
  /** leave the two ends (±x) plumb, for pieces built in a row */
  plumbEnds?: boolean;
  /** metres between vertices */
  cell?: number;
  /** strength of the hollows, 0..1 */
  worn?: number;
};

/** How far in from the plan's edge an earth wall stands at height fraction t, hollows aside. */
export function earthInset(t: number, batter: number): number {
  return batter * Math.min(1, Math.max(0, t));
}

/**
 * A hollow-topped (or flat) earth block, w × h × d with its base at y = 0 and the
 * roof at y = h. The surface only ever moves inward, so whatever is set
 * on the plan's faces (frames, bands, colliders) still covers it. (ox, oy, oz) is
 * where it stands, which decides its irregularities.
 */
export function earthGeo(w: number, h: number, d: number, ox: number, oy: number, oz: number, opts: EarthOpts = {}): THREE.BufferGeometry {
  const { batter = 0, round = 0.2, parapet = 0, rim = 0.24, plumbEnds = false, cell = 1.8, worn = 1 } = opts;
  const r = Math.min(round, w / 4, d / 4);
  // the plan, counter-clockwise seen from above: x, z, outward normal, closeness to a corner
  const plan: { x: number; z: number; nx: number; nz: number; corner: number }[] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, d / 2 - r, 0],
    [w / 2 - r, -(d / 2 - r), 1],
    [-(w / 2 - r), -(d / 2 - r), 2],
    [-(w / 2 - r), d / 2 - r, 3],
  ];
  for (let k = 0; k < 4; k += 1) {
    const [cx, cz, q] = corners[k];
    for (let i = 0; i <= 2; i += 1) {
      // two chamfers a corner: with smooth normals it reads as round
      const a = Math.PI / 2 - (q + i / 2) * (Math.PI / 2);
      plan.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a), corner: 1 });
    }
    const from = plan[plan.length - 1];
    const [ex, ez] = corners[(k + 1) % 4];
    const tx = ex + from.nx * r;
    const tz = ez + from.nz * r;
    const run = Math.hypot(tx - from.x, tz - from.z);
    const n = Math.max(1, Math.round(run / cell));
    for (let i = 1; i < n; i += 1) {
      const t = i / n;
      const edge = Math.min(t, 1 - t) * run;
      plan.push({ x: from.x + (tx - from.x) * t, z: from.z + (tz - from.z) * t, nx: from.nx, nz: from.nz, corner: 1 - smoothstep(0, 1.6, edge) });
    }
  }

  const H = h + parapet;
  const roll = Math.min(0.09, H * 0.2);
  const rows: { y: number; inset: number; hollow: number; sag: number }[] = [];
  const lifts = Math.max(1, Math.round((H - roll) / cell));
  for (let i = 0; i <= lifts; i += 1) {
    const y = ((H - roll) * i) / lifts;
    rows.push({ y, inset: earthInset(y / H, batter), hollow: i === 0 ? 0 : 1, sag: i === lifts ? 1 : 0 });
  }
  rows.push({ y: H, inset: batter + roll, hollow: 1, sag: 1 });
  if (parapet > 0) rows.push({ y: h, inset: batter + rim, hollow: 0, sag: 0 });

  const M = plan.length;
  const pos: number[] = [];
  for (const row of rows) {
    for (const p of plan) {
      const n = NOISE.noise((ox + p.x + oz - p.z) * 0.33 + p.nx * 5, (oy + row.y) * 0.42 + (oz + p.z) * 0.21);
      const inset = row.inset + (0.5 + 0.5 * n) * HOLLOW * worn * row.hollow;
      // rain has worn the top between the corners
      const m = NOISE.noise((ox + p.x) * 0.5 + 31, (oz + p.z) * 0.5);
      const sag = row.sag * worn * (1 - p.corner) * (0.05 + 0.05 * m) * (parapet > 0 ? 2.8 : 0.6);
      pos.push(p.x - p.nx * inset * (plumbEnds ? 0 : 1), row.y - sag, p.z - p.nz * inset);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < rows.length - 1; j += 1) {
    for (let i = 0; i < M; i += 1) {
      const a = j * M + i;
      const b = j * M + ((i + 1) % M);
      // cut each quad along alternating diagonals so hollows show no grain
      if ((i + j) % 2) index.push(a, b, a + M, b, b + M, a + M);
      else index.push(a, b + M, a + M, a, b, b + M);
    }
  }
  // the roof has its own vertices, so its edge stays crisp
  const last = (rows.length - 1) * M;
  const roof = pos.length / 3;
  for (let i = 0; i < M; i += 1) pos.push(pos[(last + i) * 3], pos[(last + i) * 3 + 1], pos[(last + i) * 3 + 2]);
  for (let i = 1; i < M - 1; i += 1) index.push(roof, roof + i, roof + i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The same block for the distance: plain leaning faces, same outline. */
export function earthLowGeo(w: number, h: number, d: number, opts: EarthOpts = {}): THREE.BufferGeometry {
  const { batter = 0, parapet = 0, rim = 0.24, plumbEnds = false } = opts;
  const pos: number[] = [];
  const ring = (y: number, inset: number) => {
    const x = w / 2 - (plumbEnds ? 0 : inset);
    const z = d / 2 - inset;
    return [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]];
  };
  const rings = [ring(0, 0), ring(h + parapet, batter)];
  if (parapet > 0) rings.push(ring(h + parapet, batter + rim), ring(h, batter + rim));
  for (let j = 0; j < rings.length - 1; j += 1) {
    for (let i = 0; i < 4; i += 1) {
      const [a, b, e, f] = [rings[j][i], rings[j][(i + 1) % 4], rings[j + 1][(i + 1) % 4], rings[j + 1][i]];
      pos.push(...a, ...b, ...e, ...a, ...e, ...f);
    }
  }
  const [a, b, e, f] = rings[rings.length - 1];
  pos.push(...a, ...b, ...e, ...a, ...e, ...f);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A stepped merlon in one piece, its blocks leaning in and worn unevenly. Base at y = 0. */
export function merlonGeo(size: number, ox: number, oy: number, oz: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const wear = (k: number) => placeHash(ox + k * 1.7, oy, oz - k * 2.3) - 0.5;
  let y = 0;
  [[1, 0.9, 0.55], [0.62, 0.45, 0.5], [0.28, 0.3, 0.45]].forEach(([w, h, d], k) => {
    const hw = (w * size) / 2;
    const hd = (d * size) / 2;
    const top = y + h * size * (1 + wear(k) * 0.14);
    const lean = size * 0.035;
    const shift = wear(k + 5) * size * 0.05;
    const c = (sx: number, sz: number, up: boolean): [number, number, number] => [sx * (hw - (up ? lean : 0)) + shift, up ? top : y, sz * (hd - (up ? lean : 0))];
    const quad = (a: number[], b: number[], e: number[], f: number[]) => pos.push(...a, ...b, ...e, ...a, ...e, ...f);
    quad(c(-1, 1, false), c(1, 1, false), c(1, 1, true), c(-1, 1, true));
    quad(c(1, -1, false), c(-1, -1, false), c(-1, -1, true), c(1, -1, true));
    quad(c(1, 1, false), c(1, -1, false), c(1, -1, true), c(1, 1, true));
    quad(c(-1, -1, false), c(-1, 1, false), c(-1, 1, true), c(-1, -1, true));
    quad(c(-1, 1, true), c(1, 1, true), c(1, -1, true), c(-1, -1, true));
    y = top - size * 0.01;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Gadrooned dome: a slightly pointed half-sphere of radius r with raised ribs. Base at y = 0. */
export function ribbedDomeGeo(r: number, ribs = 12, rings = 6): THREE.BufferGeometry {
  const seg = ribs * 2;
  const g = new THREE.SphereGeometry(1, seg, rings, 0, Math.PI * 2, 0, Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const ring = Math.floor(i / (seg + 1));
    const col = i % (seg + 1);
    const y = pos.getY(i);
    const flute = col % 2 ? 1 - 0.09 * Math.sin((ring / rings) * Math.PI * 0.5) : 1;
    pos.setXYZ(i, pos.getX(i) * r * flute, r * (y + 0.12 * y ** 6), pos.getZ(i) * r * flute);
  }
  g.computeVertexNormals();
  return g;
}

/** Corrugated roofing sheet, w (across the waves) × d, centred. */
export function corrugatedGeo(w: number, d: number, pitch = 0.7, amp = 0.05): THREE.BufferGeometry {
  const n = Math.max(4, Math.round((w / pitch) * 3));
  const g = new THREE.BoxGeometry(w, 0.05, d, n, 1, 1);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) pos.setY(i, pos.getY(i) + Math.sin((pos.getX(i) / pitch) * Math.PI * 2) * amp);
  g.computeVertexNormals();
  return g;
}
