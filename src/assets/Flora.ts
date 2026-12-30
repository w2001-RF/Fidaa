import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Noise2D, clamp } from '../utils/noise';
import { createSeededRandom } from '../utils/random';
import { tube } from './Sculpt';

/**
 * Plants and stones seen from a few steps away. Each keeps the shape its
 * instanced version has in the distance (the shared plans below), but is made
 * of what is really there: bark, twigs, single leaves, spines, dates, blades.
 */

// ---------------------------------------------------------------- shared plans

export type CrownBlob = { x: number; y: number; z: number; size: number };
/** Where the masses of leaves of an olive or argan crown are. */
export function crownPlan(blobs: number, spread: number, y: number): CrownBlob[] {
  const rng = createSeededRandom(blobs * 13 + y);
  return Array.from({ length: blobs }, (_, i) => {
    const a = (i / blobs) * Math.PI * 2 + rng();
    const r = i === 0 ? 0 : spread * (0.45 + rng() * 0.5);
    const size = 0.9 + rng() * 0.6;
    return { x: Math.cos(a) * r, y: y + (rng() - 0.3) * 0.7 - (r / spread) * 0.5, z: Math.sin(a) * r, size };
  });
}

export type Pad = { x: number; y: number; z: number; rot: number; tilt: number; s: number; depth: number; fruit: boolean };
/** The pads of a prickly pear, each growing from the rim of another. */
export function pearPlan(): Pad[] {
  const rng = createSeededRandom(99);
  const pads: Pad[] = [];
  const grow = (x: number, y: number, z: number, rot: number, depth: number) => {
    const tilt = (rng() - 0.5) * 0.9;
    pads.push({ x, y, z, rot, tilt, s: 1 - depth * 0.12, depth, fruit: depth > 1 && rng() < 0.7 });
    if (depth >= 2) return;
    const kids = 1 + Math.floor(rng() * 2);
    for (let k = 0; k < kids; k += 1) {
      const side = k === 0 ? -1 : 1;
      grow(x + Math.cos(rot) * side * 0.32, y + 0.55, z - Math.sin(rot) * side * 0.32, rot + (rng() - 0.5) * 1.6, depth + 1);
    }
  };
  grow(0, 0.4, 0, 0, 0);
  grow(0.5, 0.35, 0.3, 1.4, 1);
  grow(-0.4, 0.3, -0.3, 2.6, 1);
  return pads;
}

/** A trunk that leans, twists and bulges. `extra` swells it by angle and height. */
export function gnarled(height: number, r0: number, r1: number, bend: number, twist: number, radial: number, rings: number, extra?: (angle: number, y: number) => number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, height, radial, rings, true);
  g.translate(0, height / 2, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    const t = y / height;
    const a = t * twist;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const gnarl = (1 + Math.sin(y * 5 + x * 3) * 0.12) * (1 + (extra?.(Math.atan2(z, x), y) ?? 0));
    pos.setX(i, (x * Math.cos(a) - z * Math.sin(a)) * gnarl + Math.sin(t * Math.PI) * bend);
    pos.setZ(i, (x * Math.sin(a) + z * Math.cos(a)) * gnarl);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A sculpted boulder: a noisy ball is planed flat by a dozen strokes (the
 * fracture faces), then worn, so it reads as broken stone rather than a lump.
 * `fine` also splits it with cracks.
 */
export function boulderShape(detail: number, fine = false): THREE.BufferGeometry {
  const noise = new Noise2D(5);
  const rng = createSeededRandom(23);
  const planes = Array.from({ length: 13 }, () => {
    const y = rng() * 1.6 - 0.6;
    const a = rng() * Math.PI * 2;
    return { n: new THREE.Vector3(Math.cos(a), y, Math.sin(a)).normalize(), d: 0.7 + rng() * 0.22 };
  });
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1.02 + noise.noise(v.x * 1.7, v.z * 1.7 + v.y) * 0.24);
    for (const p of planes) {
      const over = v.dot(p.n) - p.d;
      if (over > 0) v.addScaledVector(p.n, -over * 0.94);
    }
    v.multiplyScalar(1 + noise.noise(v.x * 5 + 3, v.z * 5 + v.y * 4) * 0.025);
    if (fine) {
      const crack = Math.abs(noise.noise(v.x * 1.5 + v.y * 0.7 + 9, v.z * 1.5 - v.y * 1.1));
      v.multiplyScalar(1.012 + noise.noise(v.x * 13, v.z * 13 + v.y * 11) * 0.012 - 0.055 * Math.max(0, 1 - crack / 0.07));
    }
    pos.setXYZ(i, v.x * 1.22, v.y * 0.78, v.z * 1.08);
  }
  if (fine) {
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g, 1e-4);
  }
  g.computeVertexNormals();
  return g;
}
export function boulderTone(c: THREE.Color, x: number, y: number, z: number): THREE.Color {
  return c.set('#8a7766').lerp(DARK_STONE, clamp(0.5 - y * 0.6 + STONE.noise(x * 4, z * 4) * 0.3, 0, 1));
}
const DARK_STONE = new THREE.Color('#6a5a4c');
const STONE = new Noise2D(5);

// ---------------------------------------------------------------- building up close

/** What a vertex belongs to: decides how the shader cuts, tints and lights it. */
const PART = { bark: 0, olive: 1, argan: 2, blade: 3, pad: 4, fruit: 5, core: 6, palmBark: 7 } as const;
type Part = keyof typeof PART;
type Tone = (c: THREE.Color, p: THREE.Vector3) => void;

class Plant {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly uv: number[] = [];
  readonly c: number[] = [];
  readonly f: number[] = [];
  readonly ix: number[] = [];
  private readonly col = new THREE.Color();
  private readonly at = new THREE.Vector3();
  /** `amount`: how much the wind moves it per metre above the first 40 cm (matches the distant version) */
  constructor(private readonly amount: number) {}

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, part: Part, tone: Tone | string, sway = this.amount * Math.max(y - 0.4, 0)): number {
    if (typeof tone === 'string') this.col.set(tone);
    else tone(this.col, this.at.set(x, y, z));
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.uv.push(u, v);
    this.c.push(this.col.r, this.col.g, this.col.b);
    this.f.push(PART[part], sway);
    return this.p.length / 3 - 1;
  }
  add(g: THREE.BufferGeometry, part: Part, tone: Tone | string, still = false, m?: THREE.Matrix4): void {
    if (m) g.applyMatrix4(m);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const first = this.p.length / 3;
    for (let i = 0; i < pos.count; i += 1) this.vert(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), uv?.getX(i) ?? 0, uv?.getY(i) ?? 0, part, tone, still ? 0 : undefined);
    const count = g.index?.count ?? pos.count;
    for (let i = 0; i < count; i += 1) this.ix.push(first + (g.index ? g.index.getX(i) : i));
    g.dispose();
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('flora', new THREE.Float32BufferAttribute(this.f, 2));
    g.setIndex(this.ix);
    g.computeBoundingSphere();
    return g;
  }
}

const TAU = Math.PI * 2;

/** The palm: leaf-base scars up the trunk, fronds of single leaflets, a skirt of dead ones, hanging dates. */
export function palmClose(): THREE.BufferGeometry {
  const P = new Plant(0.12);
  const rnd = createSeededRandom(12);
  const h = 8;
  const ROW = 0.25;
  const rings = Math.round((h / ROW) * 3);
  const g = new THREE.CylinderGeometry(0.2, 0.3, h, 24, rings, true);
  g.translate(0, h / 2, 0);
  const pos = g.getAttribute('position');
  const depth = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    const t = y / h;
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const row = Math.floor(y / ROW + 1e-4);
    const f = y / ROW - row;
    const u = (((a / TAU) * 6 + (row % 2) * 0.5) % 1 + 1) % 1;
    // each cut leaf base widens upward and stands off at its lip
    const boot = Math.max(0, f - Math.abs(u - 0.5) * 1.15);
    depth[i] = boot;
    const r = (1.0 + boot * 0.3) * (1 + Math.exp(-y / 0.25) * 0.35);
    pos.setX(i, pos.getX(i) * r + t * t * 1.4);
    pos.setZ(i, pos.getZ(i) * r);
  }
  bury(g);
  g.computeVertexNormals();
  let k = 0;
  P.add(g, 'palmBark', (c) => {
    const d = depth[k];
    k += 1;
    c.set('#5a4630').lerp(new THREE.Color('#9a815c'), clamp(d * 1.5, 0, 1)).multiplyScalar(0.62 + d * 0.6);
  }, true);

  const top = new THREE.Vector3(1.4, 8, 0);
  const green = new THREE.Color('#4f6b2a');
  const tan = new THREE.Color('#a08a50');
  const c1 = new THREE.Color();
  const frond = (yaw: number, up: number, len: number, droop: number, pairs: number, dead: number, tone: number) => {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const at = (t: number): [number, number, number] => {
      const s = t * len;
      return [top.x + cy * s, top.y + up * s - s * s * droop, top.z + sy * s];
    };
    const mid: [number, number, number][] = [];
    for (let i = 0; i <= 9; i += 1) mid.push(at(i / 9));
    P.add(tube(mid, mid.map((_, i) => 0.034 * (1 - i / 10.5)), 4, false), 'blade', dead ? '#8a6f45' : '#8f9150');
    for (let i = 2; i < pairs; i += 1) {
      const t = i / pairs;
      const b = at(t);
      const e = at(Math.min(1, t + 0.02));
      const tx = new THREE.Vector3(e[0] - b[0], e[1] - b[1], e[2] - b[2]).normalize();
      const L = (Math.sin(Math.PI * Math.min(1, t * 1.08 + 0.04)) * 0.58 + 0.14) * (0.9 + rnd() * 0.2);
      const along = 0.55 + t * 0.6;
      for (const side of [-1, 1]) {
        // out to the side, swept toward the tip, raised in a shallow V and falling under its weight
        const d = new THREE.Vector3(-sy * side, dead ? -0.9 : 0.34 + rnd() * 0.2, cy * side).addScaledVector(tx, along).normalize();
        const w = 0.03 + rnd() * 0.008;
        const q = new THREE.Vector3().crossVectors(d, UP).normalize().multiplyScalar(w);
        const m: V3 = [b[0] + d.x * L * 0.55, b[1] + d.y * L * 0.55 - 0.02, b[2] + d.z * L * 0.55];
        const z: V3 = [b[0] + d.x * L * 0.96, b[1] + d.y * L * 0.96 - 0.1 * L - rnd() * 0.08, b[2] + d.z * L * 0.96];
        const yellow = clamp((t - 0.7) * 1.6, 0, 0.5) + rnd() * 0.12 + dead;
        const paint = (tip: number) => (c: THREE.Color) => void c.copy(c1.copy(green).lerp(tan, Math.min(1, yellow + tip * 0.25))).multiplyScalar(tone * (0.8 + t * 0.3));
        const nx = d.x * 0.25 * side;
        const n: V3 = [nx - sy * side * 0.3, 0.85, cy * side * 0.3];
        const v0 = P.vert(b[0] - q.x * 0.6, b[1], b[2] - q.z * 0.6, ...n, 0, 0, 'blade', paint(0));
        P.vert(b[0] + q.x * 0.6, b[1], b[2] + q.z * 0.6, ...n, 1, 0, 'blade', paint(0));
        P.vert(m[0] - q.x, m[1], m[2] - q.z, ...n, 0, 0.55, 'blade', paint(0.3));
        P.vert(m[0] + q.x, m[1], m[2] + q.z, ...n, 1, 0.55, 'blade', paint(0.3));
        P.vert(...z, ...n, 0.5, 1, 'blade', paint(1));
        P.ix.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2, v0 + 2, v0 + 3, v0 + 4);
      }
    }
  };
  for (let f = 0; f < 13; f += 1) frond((f / 13) * TAU + (f % 2) * 0.2, f % 3 === 0 ? 0.9 : 0.35, 3.2 + (f % 4) * 0.3, 0.28, 40, 0, 0.95 + (f % 3) * 0.08);
  for (let f = 0; f < 5; f += 1) frond((f / 5) * TAU + 0.5, 2 + rnd(), 1.5 + rnd() * 0.6, 0.35, 24, 0, 1.15);
  for (let f = 0; f < 7; f += 1) frond((f / 7) * TAU + rnd(), -0.55 - rnd() * 0.5, 1.7 + rnd() * 0.5, 0.75, 22, 0.85, 0.85);
  for (let s = 0; s < 4; s += 1) {
    const a = (s / 4) * TAU + 0.4;
    const x = top.x + Math.cos(a) * 0.55;
    const z = top.z + Math.sin(a) * 0.55;
    P.add(tube([[top.x, top.y + 0.05, top.z], [top.x + Math.cos(a) * 0.35, top.y + 0.12, top.z + Math.sin(a) * 0.35], [x, top.y - 0.2, z]], [0.022, 0.02, 0.014], 5, false), 'blade', '#c98a35');
    for (let i = 0; i < 34; i += 1) {
      const y = rnd();
      const r = 0.05 + 0.17 * Math.sin(Math.PI * (0.2 + y * 0.7));
      const b = rnd() * TAU;
      const date = new THREE.OctahedronGeometry(0.036, 0);
      date.scale(0.8, 1.5, 0.8);
      P.add(date, 'fruit', i % 4 ? '#a5521c' : '#c98a35', false, new THREE.Matrix4().makeTranslation(x + Math.cos(b) * r, top.y - 0.25 - y * 0.62, z + Math.sin(b) * r));
    }
  }
  return P.build();
}
type V3 = [number, number, number];
/** Carry a trunk's lowest ring down into the ground, so its flare never hangs over a slope. */
function bury(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) if (p.getY(i) < 1e-4) p.setXYZ(i, p.getX(i) * 1.12, -0.5, p.getZ(i) * 1.12);
  return g;
}
const UP = new THREE.Vector3(0, 1, 0);

/** An olive or argan: fissured trunk flaring at the root, boughs into every mass of the crown, sprays of leaves. */
function crownTree(kind: 'olive' | 'argan'): THREE.BufferGeometry {
  const olive = kind === 'olive';
  const P = new Plant(0.03);
  const rnd = createSeededRandom(olive ? 61 : 62);
  const plan = olive ? crownPlan(7, 2.1, 3) : crownPlan(9, 3.0, 4);
  const flat = olive ? 1.25 : 0.8;
  const height = olive ? 2.1 : 1.4;
  const bark = new THREE.Color(olive ? '#6a5c4b' : '#5a4634');
  const paint: Tone = (c, p) => c.copy(bark).multiplyScalar(0.78 + Math.sin(p.y * 7) * 0.08 + 0.12 * Math.sin(p.x * 31 + p.z * 27));
  // fluted like a rope: old olives turn as they grow, with hollows between the strands
  const flute = (a: number, y: number) => 0.05 + 0.1 * Math.sin(a * 4 + y * 2) + 0.045 * Math.sin(a * 11 - y * 9) + Math.exp(-y / 0.2) * (0.4 + 0.25 * Math.sin(a * 4 + 1));
  P.add(bury(gnarled(height, olive ? 0.32 : 0.3, olive ? 0.2 : 0.22, olive ? 0.35 : 0.25, olive ? 1.6 : 2.2, 22, 18, flute)), 'bark', paint, true);
  const fork = new THREE.Vector3(0, height - 0.12, 0);
  for (const b of plan) {
    const out = new THREE.Vector3(b.x, 0, b.z);
    const start: V3 = [fork.x + b.x * 0.03, fork.y - rnd() * 0.35, fork.z + b.z * 0.03];
    const elbow: V3 = [b.x * 0.42 + (rnd() - 0.5) * 0.3, height + (b.y - height) * 0.35, b.z * 0.42 + (rnd() - 0.5) * 0.3];
    const end: V3 = [b.x * 0.92, b.y - b.size * flat * 0.25, b.z * 0.92];
    P.add(tube([start, elbow, [(elbow[0] + end[0]) / 2 + (rnd() - 0.5) * 0.2, (elbow[1] + end[1]) / 2 + 0.05, (elbow[2] + end[2]) / 2 + (rnd() - 0.5) * 0.2], end], [0.13, 0.085, 0.06, 0.03], 7, false), 'bark', paint, true);
    for (let k = 0; k < 4; k += 1) {
      const a = Math.atan2(out.z, out.x) + (k - 1.5) * 1.5 + rnd();
      const tip: V3 = [b.x + Math.cos(a) * b.size * 0.8, b.y + (rnd() - 0.2) * b.size * flat * 0.6, b.z + Math.sin(a) * b.size * 0.8];
      P.add(tube([end, [(end[0] + tip[0]) / 2, (end[1] + tip[1]) / 2 + 0.12, (end[2] + tip[2]) / 2], tip], [0.026, 0.017, 0.006], 4, false), 'bark', paint, true);
    }
  }
  const dark = new THREE.Color(olive ? '#76845a' : '#3f5428');
  const light = new THREE.Color(olive ? '#a4b086' : '#6b8240');
  const y0 = olive ? 3 : 4;
  const n = new THREE.Vector3();
  const d = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (const b of plan) {
    // shade gathers in the heart of each mass
    const core = new THREE.IcosahedronGeometry(b.size * 0.6, 2);
    core.scale(1, flat, 1);
    core.translate(b.x, b.y, b.z);
    P.add(core, 'core', (c, p) => c.copy(dark).multiplyScalar(0.42 + 0.2 * clamp((p.y - y0 + 1.2) / 2.4, 0, 1)));
    const cards = Math.round((olive ? 120 : 105) * b.size * b.size);
    for (let i = 0; i < cards; i += 1) {
      const y = 1 - (2 * (i + 0.5)) / cards;
      const a = i * 2.39996 + rnd() * 0.5;
      const r = Math.sqrt(1 - y * y);
      n.set(Math.cos(a) * r, y, Math.sin(a) * r);
      const reach = b.size * (0.62 + rnd() * 0.3);
      const L = 0.5 + rnd() * 0.22;
      const W = L * 0.36;
      // sprays grow outward and turn up to the light, or hang when heavy
      d.copy(n).add(side.set((rnd() - 0.5) * 1.1, (rnd() - (olive ? 0.45 : 0.3)) * 0.9, (rnd() - 0.5) * 1.1)).normalize();
      side.crossVectors(d, n.y > 0.95 ? side.set(1, 0, 0) : UP).normalize().applyAxisAngle(d, (rnd() - 0.5) * 2.4);
      const bx = b.x + n.x * reach;
      const by = b.y + n.y * reach * flat;
      const bz = b.z + n.z * reach;
      const lit = clamp((by + d.y * 0.3 - y0 + 1.2) / 2.4, 0, 1);
      const shade = 0.72 + 0.4 * rnd();
      const seed = Math.floor(rnd() * 16);
      const tone = (t: number): Tone => (c) => void c.copy(dark).lerp(light, lit * 0.8 + t * 0.2).multiplyScalar(shade * (0.7 + t * 0.4));
      const l = Math.hypot(n.x, n.y + 0.35, n.z) || 1;
      const nn: V3 = [n.x / l, (n.y + 0.35) / l, n.z / l];
      const first = P.p.length / 3;
      for (let j = 0; j <= 2; j += 1) {
        const t = j / 2;
        const sag = -0.12 * L * t * t * (olive ? 1.4 : 0.6);
        for (const s of [-1, 1]) P.vert(bx + d.x * L * t + side.x * W * s, by + d.y * L * t + side.y * W * s + sag, bz + d.z * L * t + side.z * W * s, ...nn, s * 0.98, t * 0.98 + seed, kind, tone(t));
      }
      for (const q of [0, 2]) P.ix.push(first + q, first + q + 1, first + q + 2, first + q + 1, first + q + 3, first + q + 2);
      if (i % (olive ? 5 : 7) === 0) {
        const fruit = new THREE.OctahedronGeometry(olive ? 0.021 : 0.03, 0);
        fruit.scale(1, 1.35, 1);
        P.add(fruit, 'fruit', olive ? (rnd() < 0.5 ? '#3a2c3c' : '#6f7a3a') : '#c9a83a', false, new THREE.Matrix4().makeTranslation(bx + d.x * L * 0.6, by + d.y * L * 0.6 - 0.05, bz + d.z * L * 0.6));
      }
    }
  }
  return P.build();
}
export const oliveClose = (): THREE.BufferGeometry => crownTree('olive');
export const arganClose = (): THREE.BufferGeometry => crownTree('argan');

/** Prickly pear: thick pads studded with spines, fruit and yellow flowers along their rims. */
export function pearClose(): THREE.BufferGeometry {
  const P = new Plant(0.03);
  const rnd = createSeededRandom(31);
  for (const o of pearPlan()) {
    const m = new THREE.Matrix4().makeRotationY(o.rot).multiply(new THREE.Matrix4().makeRotationZ(o.tilt)).setPosition(o.x, o.y, o.z);
    const [rx, ry, rz] = [0.425 * o.s, 0.53 * o.s, 0.12 * o.s];
    // narrow where it grows from, broad above
    const wide = (y: number) => 1 + 0.16 * (y / ry);
    const g = new THREE.SphereGeometry(1, 16, 11);
    g.rotateX(Math.PI / 2); // the poles on the flat faces: the rim gets the finer steps
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i) * ry;
      const bump = 1 + 0.05 * Math.sin(pos.getX(i) * 9 + o.x * 7) * Math.sin(pos.getY(i) * 8);
      pos.setXYZ(i, pos.getX(i) * rx * wide(y), y, pos.getZ(i) * rz * bump);
    }
    g.computeVertexNormals();
    const base = new THREE.Color(o.depth > 1 ? '#7a9a4c' : '#5f7d3a');
    P.add(g, 'pad', (c, p) => c.copy(base).multiplyScalar(0.85 + p.y * 0.05).lerp(CORK, o.depth === 0 ? clamp(0.35 - p.y * 0.9, 0, 0.7) : 0), false, m);
    const v = new THREE.Vector3();
    const e = new THREE.Vector3();
    const nn = new THREE.Vector3();
    for (let j = -5; j <= 5; j += 1) for (let i = -5; i <= 5; i += 1) for (const f of [-1, 1]) {
      const x = (i + (j & 1) * 0.5) * 0.085 * o.s;
      const y = j * 0.092 * o.s;
      const q = (x / (rx * wide(y))) ** 2 + (y / ry) ** 2;
      if (q > 0.93) continue;
      const z = f * rz * Math.sqrt(1 - q);
      nn.set((x / rx) * 0.4, (y / ry) * 0.4, f).normalize();
      for (let s = 0; s < 2; s += 1) {
        e.copy(nn).add(v.set((rnd() - 0.5) * 1.3, (rnd() - 0.6) * 1.3, 0)).normalize().multiplyScalar(0.032 + rnd() * 0.03);
        const n: V3 = [nn.x, nn.y, nn.z];
        const first = P.p.length / 3;
        for (const w of [v.set(x - 0.0022, y, z), v.clone().set(x + 0.0022, y, z), v.clone().set(x + e.x, y + e.y, z + e.z)]) {
          w.applyMatrix4(m);
          P.vert(w.x, w.y, w.z, ...n, 0, 0, 'fruit', '#e4dcc0');
        }
        P.ix.push(first, first + 1, first + 2);
      }
    }
    const crowd = o.depth === 0 ? 0 : o.fruit ? 5 : 2;
    for (let k = 0; k < crowd; k += 1) {
      const a = Math.PI / 2 + (k - (crowd - 1) / 2) * 0.36 + (rnd() - 0.5) * 0.12;
      const y = Math.sin(a) * ry;
      const at = new THREE.Matrix4().makeRotationZ(a - Math.PI / 2).setPosition(Math.cos(a) * rx * wide(y), y, 0);
      const bloom = rnd() < 0.3;
      const pear = new THREE.SphereGeometry(0.035, 8, 6);
      pear.scale(1, 1.7, 1);
      pear.translate(0, 0.045, 0);
      P.add(pear, 'fruit', (c, p) => c.set(bloom ? '#7f9a45' : '#c2304a').multiplyScalar(0.85 + 0.3 * Math.sin(p.y * 90 + p.x * 70) ** 8), false, at.clone().premultiply(m));
      if (bloom) for (let r = 0; r < 6; r += 1) {
        const petal = new THREE.PlaneGeometry(0.035, 0.05, 1, 1);
        petal.translate(0, 0.025, 0);
        petal.rotateX(0.5);
        petal.rotateY((r / 6) * TAU);
        petal.translate(0, 0.1, 0);
        P.add(petal, 'fruit', r % 2 ? '#f0c63a' : '#e8a92c', false, at.clone().premultiply(m));
      }
    }
  }
  return P.build();
}
const CORK = new THREE.Color('#8d7a5c');

/** A tussock: curved blades, some dry, a few carrying seed. `blades` fewer for the undergrowth. */
export function tussockClose(blades = 38, seeds = 6): THREE.BufferGeometry {
  const P = new Plant(0.22);
  const rnd = createSeededRandom(4 + blades);
  const tones = ['#a49a55', '#7d8443', '#8f8f4b', '#b8a767', '#6f7a3c'];
  const blade = (a: number, r: number, lean: number, h: number, w: number, tone: string, segs: number) => {
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const turn = a + (rnd() - 0.5) * 1.4;
    const first = P.p.length / 3;
    for (let j = 0; j <= segs; j += 1) {
      const t = j / segs;
      const x = bx + Math.cos(a) * lean * t * t * 1.15;
      const z = bz + Math.sin(a) * lean * t * t * 1.15;
      const y = h * (t - 0.18 * t * t * t);
      const half = w * (1 - t * t) * 0.5;
      const paint: Tone = (c) => void c.set(tone).multiplyScalar(0.5 + t * 0.8);
      const n: V3 = [Math.cos(a) * 0.3 * t, 0.95, Math.sin(a) * 0.3 * t];
      const sway = 0.22 * Math.max(0, y - 0.15);
      if (j < segs) for (const s of [-1, 1]) P.vert(x - Math.sin(turn) * half * s, y, z + Math.cos(turn) * half * s, ...n, s, t, 'blade', paint, sway);
      else P.vert(x, y, z, ...n, 0, 1, 'blade', paint, sway);
    }
    for (let j = 0; j < segs - 1; j += 1) P.ix.push(first + j * 2, first + j * 2 + 1, first + j * 2 + 2, first + j * 2 + 1, first + j * 2 + 3, first + j * 2 + 2);
    P.ix.push(first + segs * 2 - 2, first + segs * 2 - 1, first + segs * 2);
    return [bx + Math.cos(a) * lean * 1.15, h * 0.82, bz + Math.sin(a) * lean * 1.15] as V3;
  };
  for (let i = 0; i < blades; i += 1) blade((i / blades) * TAU * 3 + rnd(), 0.02 + rnd() * 0.12, 0.12 + rnd() * 0.5, 0.35 + rnd() * 0.6, 0.016 + rnd() * 0.014, tones[Math.floor(rnd() * tones.length)], blades > 20 ? 3 : 2);
  for (let i = 0; i < seeds; i += 1) {
    const a = rnd() * TAU;
    const top = blade(a, 0.04, 0.2 + rnd() * 0.25, 0.85 + rnd() * 0.35, 0.007, '#b8a767', 3);
    for (let k = 0; k < 7; k += 1) {
      const y = top[1] - k * 0.026;
      const s = k % 2 ? 1 : -1;
      const back = k * 0.008;
      const x = top[0] - Math.cos(a) * back;
      const z = top[2] - Math.sin(a) * back;
      const first = P.vert(x, y, z, 0, 1, 0, 0, 0, 'blade', '#cdb87a');
      P.vert(x - Math.sin(a) * 0.02 * s, y + 0.02, z + Math.cos(a) * 0.02 * s, 0, 1, 0, 0, 0.5, 'blade', '#d9c68c');
      P.vert(x - Math.sin(a) * 0.012 * s, y + 0.055, z + Math.cos(a) * 0.012 * s, 0, 1, 0, 0, 1, 'blade', '#e2d29c');
      P.ix.push(first, first + 1, first + 2);
    }
  }
  return P.build();
}

/** A boulder cut fine enough for its cracks and edges (its lichen is in the material). */
export function boulderClose(): THREE.BufferGeometry {
  const g = boulderShape(10, true);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) boulderTone(c, pos.getX(i), pos.getY(i), pos.getZ(i)).toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// ---------------------------------------------------------------- the hand-over between near and far

const DITHER = 'float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\n';
/** x, z of the eye and the radius within which the close version stands in for this material's plants. */
export type Close = THREE.IUniform<THREE.Vector3>;

/** Dissolve instances between their distant and their close version over the last two metres. */
export function handOver(m: THREE.MeshStandardMaterial, close: Close, near: boolean): THREE.MeshStandardMaterial {
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.uClose = close;
    s.vertexShader = 'uniform vec3 uClose; varying float vClose;\n' + s.vertexShader.replace('#include <project_vertex>', /* glsl */ `
      vClose = 0.0;
      #ifdef USE_INSTANCING
        vClose = 1.0 - smoothstep(uClose.z - 2.0, uClose.z, distance(instanceMatrix[3].xz, uClose.xy));
        if (vClose ${near ? '<= 0.0' : '>= 1.0'}) transformed = vec3(0.0);
      #endif
      #include <project_vertex>`);
    s.fragmentShader = `varying float vClose;\n${DITHER}` + s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (${near ? 'ign(gl_FragCoord.xy) >= vClose' : 'vClose > 0.0 && ign(gl_FragCoord.xy) < vClose'}) discard;`);
  };
  m.customProgramCacheKey = () => `${key}|${near ? 'close' : 'far'}`;
  return m;
}

/** Everything growing close by: bark, leaves cut out of their sprays, blades that make way for a walker. */
export function floraMaterial(time: THREE.IUniform<number>, walker: THREE.IUniform<THREE.Vector3>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.uniforms.uWalker = walker;
    s.vertexShader = 'attribute vec2 flora; uniform float uTime; uniform vec3 uWalker; varying vec2 vFlora; varying vec2 vPUv; varying vec3 vPlant; varying float vTone; varying float vClear;\n' + s.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      vFlora = flora; vPUv = uv; vPlant = position; vTone = 1.0; vClear = 0.0;
      #ifdef USE_INSTANCING
        vec3 root = instanceMatrix[3].xyz;
        float phase = root.x * 0.3 + root.z * 0.2;
        vTone = 0.9 + 0.2 * fract(sin(dot(root.xz, vec2(12.99, 78.2))) * 437.5);
        // the same slow swell as the distant plant, and each leaf trembling on its own
        transformed.x += sin(uTime * 1.3 + phase) * flora.y * 0.25;
        transformed.z += cos(uTime * 0.9 + phase * 1.3) * flora.y * 0.175;
        if (flora.x > 0.5 && flora.x < 3.5) {
          float tip = fract(uv.y) * min(flora.y * 6.0, 0.03);
          transformed += vec3(sin(uTime * 5.1 + position.y * 9.0 + position.x * 7.0), cos(uTime * 6.3 + position.z * 8.0), sin(uTime * 4.7 + position.x * 9.0)) * tip * 0.4;
        }
        if (flora.x > 0.5 && flora.x < 2.5 || flora.x > 4.5 && flora.x < 6.5) {
          // foliage that comes between the eye and the walker, or into the lens, thins out
          vec3 w = (instanceMatrix * vec4(transformed, 1.0)).xyz, look = uWalker + vec3(0.0, 1.2, 0.0) - cameraPosition, o = w - cameraPosition;
          float t = clamp(dot(o, look) / dot(look, look), 0.0, 1.0);
          vClear = max((1.0 - smoothstep(0.7, 1.5, length(o - look * t))) * (1.0 - smoothstep(0.85, 1.0, t)), 1.0 - smoothstep(0.8, 2.0, length(o)));
        }
        if (flora.x > 2.5 && flora.x < 3.5) {
          // grass is parted by whoever walks through it
          vec3 w = (instanceMatrix * vec4(transformed, 1.0)).xyz; vec2 away = w.xz - uWalker.xz; float d = length(away);
          float low = 1.0 - smoothstep(0.9, 1.6, w.y - uWalker.y);
          float push = (1.0 - smoothstep(0.1, 0.75, d)) * clamp((w.y - root.y) * 2.2, 0.0, 1.0) * low;
          vec3 by = vec3(away / max(d, 0.05) * 0.34, -0.22) * push; float k = dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
          transformed += transpose(mat3(instanceMatrix)) * by.xzy / k;
        }
      #endif`);
    s.fragmentShader = /* glsl */ `varying vec2 vFlora; varying vec2 vPUv; varying vec3 vPlant; varying float vTone; varying float vClear;
      float fh(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + 1.0), f.x), f.y); }
      ` + s.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `
        int part = int(vFlora.x + 0.5); bool spray = part == 1 || part == 2; vec2 leafLean = vec2(0.0); float relief = 0.0;
        if (vClear > 0.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < vClear) discard;
        if (!gl_FrontFacing && (part == 0 || part == 4 || part == 7)) discard;
        diffuseColor.rgb *= vTone;
        if (spray) {
          // a twig with leaves set either side of it, each a pointed oval with a pale midrib
          float seed = floor(vPUv.y); vec2 q = vec2(vPUv.x * 0.36, fract(vPUv.y)); float best = 1.0, mid = 0.0, tone = 0.5;
          float gap = part == 1 ? 0.06 : 0.052, len = part == 1 ? 0.19 : 0.13, wide = part == 1 ? 0.021 : 0.026;
          float px = fwidth(vPUv.x * 0.36);
          for (int k = -3; k <= 1; k++) for (int e = 0; e < 2; e++) {
            float row = floor(q.y / gap) + float(k); if (row < 0.0 || row * gap > 0.86) continue;
            float sd = e == 0 ? -1.0 : 1.0; float r = fh(vec2(row * 2.0 + float(e) + seed * 31.0, seed + 3.0));
            float a = 0.95 - 0.55 * row * gap + (r - 0.5) * 0.5; vec2 ax = vec2(sin(a) * sd, cos(a));
            vec2 o = q - vec2(0.0, (row + 0.25 + r * 0.4) * gap); float L = len * (0.75 + r * 0.45) * (1.0 - row * gap * 0.45);
            float t = dot(o, ax) / L; if (t < 0.0 || t > 1.0) continue;
            float across = dot(o, vec2(ax.y, -ax.x)); float hw = wide * pow(sin(3.1416 * pow(t, 0.8)), 0.8);
            float d = abs(across) - hw;
            if (d < best) { best = d; tone = r; mid = 1.0 - smoothstep(0.0, 0.006 + px, abs(across)); leafLean = ax * (r - 0.5) + vec2(across / wide, 0.0) * 0.5; }
          }
          float twig = abs(q.x) - 0.005; bool wood = twig < best && q.y < 0.9; if (wood) best = twig;
          if (best > px * 0.5) discard;
          diffuseColor.rgb = wood ? vec3(0.13, 0.1, 0.06) : diffuseColor.rgb * (0.68 + tone * 0.65) * (1.0 + mid * 0.45);
          // the olive's silver underside
          if (part == 1 && !gl_FrontFacing && !wood) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.44, 0.32), 0.35);
        } else if (part == 0) {
          // long fissures between plates of bark
          vec2 b = vec2(atan(vPlant.z, vPlant.x) * 3.2 + vPlant.y * 0.9, vPlant.y * 2.6);
          float plates = abs(fn(b * vec2(3.0, 1.4)) - 0.5) * 2.0, grit = fn(b * vec2(17.0, 9.0));
          relief = smoothstep(0.02, 0.3, plates) * 0.8 + grit * 0.35; diffuseColor.rgb *= 0.5 + relief * 0.62;
        } else if (part == 7) {
          relief = fn(vec2(atan(vPlant.z, vPlant.x - vPlant.y * vPlant.y * 0.0219) * 9.0, vPlant.y * 2.0)) * 0.4 + fn(vec2(atan(vPlant.z, vPlant.x - vPlant.y * vPlant.y * 0.0219) * 40.0, vPlant.y * 14.0)) * 0.6; diffuseColor.rgb *= 0.78 + relief * 0.4;
        } else if (part == 4) {
          relief = fn(vPlant.xy * 38.0) * 0.15; diffuseColor.rgb *= 0.9 + 0.2 * fn(vPlant.xy * 9.0 + vPlant.z * 7.0);
        } else if (part == 6) {
          float heart = fn(vPlant.xy * 13.0 + vPlant.z * 9.0) * 0.6 + fn(vPlant.zy * 27.0 + vPlant.x * 15.0) * 0.4;
          if (heart < 0.5) discard; diffuseColor.rgb *= 0.4 + heart * 1.1;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = part == 4 ? 0.56 : part == 5 ? 0.45 : spray ? 0.6 : part == 3 ? 0.7 : 0.95;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        if (spray || part == 3 || part == 6) normal = normalize(vNormal + vec3(leafLean, 0.0) * 0.9);
        else if (relief > 0.0) {
          // the slope of the relief across the screen tilts the surface
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2) * 0.012);
        }`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          // leaves glow when the sun stands behind them
          if (spray || part == 3) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.9, 1.0, 0.45) * directionalLights[0].color
            * pow(saturate(dot(-normalize(vViewPosition), directionalLights[0].direction)), 3.0) * 0.12;
        #endif`);
  };
  m.customProgramCacheKey = () => 'flora';
  return m;
}
