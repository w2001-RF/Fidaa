import * as THREE from 'three';
import { hideMaterial } from '../assets/Hide';
import { Assembly, both, sculpt, tube, wrapUv, type Blob, type Paint, type Weigh } from '../assets/Sculpt';
import { clamp } from '../utils/noise';

export type BeastKind = 'gazelle' | 'boar' | 'hare' | 'donkey' | 'mule' | 'horse' | 'camel';
type V = [number, number, number];

/** A leg at rest, in the animal's space (+z forward): shoulder or stifle, knee or hock, fetlock, hoof. */
type Leg = { hip: V; knee: V; ankle: V; toe: V; r: [number, number, number, number] };
type Pivots = { neck: V; head: V; tail: V; jaw: V };
type Gait = 'walk' | 'trot' | 'pace' | 'gallop' | 'bound';

type Anatomy = {
  fore: Leg;
  hind: Leg;
  pivots: Pivots;
  blobs: Blob[];
  /** which of them are the head, sculpted on a finer grid close by */
  head?: [number, number];
  /** grid of the sculpted body, close and far (m) */
  cell: [number, number];
  paint: Paint;
  /** the grown-on parts: ears, horns, eyes, hooves, tack */
  extras: (A: Assembly, w: Weights, near: boolean) => void;
  leg: { coat: string; low: string; hoof: string; cloven: boolean };
  /** pads and no tendons to show: the hare and the camel's foot */
  soft?: boolean;
  /** gait by speed: the first whose limit is not reached */
  gaits: [number, Gait][];
  /** length of a stride: at + by × speed */
  stride: [number, number];
  /** neck angle when grazing, and carried at speed */
  graze: number;
  run: number;
};
type Weights = { body: Weigh; head: Weigh; neck: Weigh; tail: Weigh; ear: Weigh; rigid: Weigh };

const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number, z: number) => Math.sin(x * 37 + Math.sin(z * 19) * 2.1) * Math.sin(y * 33 + x * 11) * Math.sin(z * 27 + y * 9);
/** Coat: darker along the back, pale under the belly, dusty below, mottled. */
const coat = (back: string, belly: string, top: number, under: number, more?: (p: THREE.Vector3, c: THREE.Color, n: THREE.Vector3) => void): Paint => {
  const a = new THREE.Color(back);
  const b = new THREE.Color(belly);
  return (p, c, n) => {
    c.copy(b).lerp(a, step(under, top, p.y + n.y * (top - under) * 0.5 + hash(p.x, p.y, p.z) * (top - under) * 0.15));
    c.multiplyScalar(1 + hash(p.x * 2.3, p.y * 2.3, p.z * 2.3) * 0.09);
    more?.(p, c, n);
  };
};
const dark = new THREE.Color();
const mixIn = (c: THREE.Color, hex: string, k: number) => c.lerp(dark.set(hex), clamp(k, 0, 1));

// ------------------------------------------------------------- the seven animals

/** Donkey, mule, horse: one equine frame scaled and tuned. h: withers, l: barrel half-length */
function equine(o: { h: number; l: number; girth: number; neck: number; up: number; head: number; ear: number; back: string; belly: string; points: string; muzzle: string; cloth: [string, string, string]; bags: boolean; cross?: boolean; mealy?: boolean; dapple?: boolean }): Anatomy {
  const { h, l, girth: g } = o;
  const nb: V = [0, h * 0.86, l * 0.92];
  const poll: V = [0, h * 0.86 + o.neck * Math.sin(o.up), l * 0.92 + o.neck * Math.cos(o.up)];
  const s = o.head;
  const muz: V = [0, poll[1] - 0.42 * s, poll[2] + 0.42 * s];
  const at = (t: number, dx = 0, dy = 0, dz = 0): V => [dx, poll[1] + (muz[1] - poll[1]) * t + dy, poll[2] + (muz[2] - poll[2]) * t + dz];
  const fore: Leg = { hip: [g * 0.52, h * 0.62, l * 0.82], knee: [g * 0.5, h * 0.33, l * 0.84], ankle: [g * 0.5, h * 0.105, l * 0.82], toe: [g * 0.5, 0.035 * h, l * 0.88], r: [g * 0.27, g * 0.155, g * 0.115, g * 0.17] };
  const hind: Leg = { hip: [g * 0.5, h * 0.62, -l * 0.78], knee: [g * 0.48, h * 0.36, -l * 1.12], ankle: [g * 0.48, h * 0.11, -l * 1.02], toe: [g * 0.48, 0.035 * h, -l * 0.94], r: [g * 0.34, g * 0.17, g * 0.12, g * 0.175] };
  return {
    fore, hind,
    pivots: { neck: [0, h * 0.84, l * 0.8], head: at(0.04), tail: [0, h * 0.9, -l * 1.2], jaw: at(0.3, 0, -0.06 * s, -0.05 * s) },
    blobs: [
      { a: [0, h * 0.74, l * 0.42], b: [0, h * 0.745, -l * 0.42], ra: g * 1.02, rb: g * 0.97, s: [0.94, 1.02, 1] },
      { a: [0, h * 0.77, -l * 0.82], ra: g * 0.94, k: 0.16, s: [1, 1.02, 1] },
      { a: [0, h * 0.7, l * 0.86], ra: g * 0.82, k: 0.14 },
      { a: [0, h * 0.92, l * 0.55], b: [0, h * 0.9, -l * 0.1], ra: g * 0.3, rb: g * 0.2, k: 0.14 }, // withers
      ...both([
        { a: [g * 0.5, h * 0.76, l * 0.7], b: [g * 0.5, h * 0.55, l * 0.84], ra: g * 0.42, rb: g * 0.26, k: 0.09 }, // shoulder
        { a: [g * 0.46, h * 0.78, -l * 0.86], b: [g * 0.5, h * 0.52, -l * 0.86], ra: g * 0.56, rb: g * 0.3, k: 0.1 }, // haunch
      ]),
      { a: nb, b: [0, poll[1] - 0.05 * s, poll[2] - 0.03 * s], ra: g * 0.62, rb: g * 0.33, k: 0.13, s: [0.62, 1, 1] },
      // what moves under the hide: blade and forearm muscles, breast, croup, buttock, stifle, point of hip
      ...both([
        { a: [g * 0.56, h * 0.87, l * 0.5], b: [g * 0.68, h * 0.66, l * 0.9], ra: g * 0.17, rb: g * 0.15, k: 0.05 },
        { a: [g * 0.7, h * 0.7, l * 0.6], b: [g * 0.64, h * 0.57, l * 0.74], ra: g * 0.27, rb: g * 0.16, k: 0.045 },
        { a: [g * 0.27, h * 0.67, l * 1.12], ra: g * 0.3, k: 0.045 },
        { a: [g * 0.42, h * 0.91, -l * 0.78], ra: g * 0.44, k: 0.07 },
        { a: [g * 0.48, h * 0.8, -l * 1.14], b: [g * 0.52, h * 0.55, -l * 1.08], ra: g * 0.28, rb: g * 0.17, k: 0.045 },
        { a: [g * 0.7, h * 0.57, -l * 0.64], ra: g * 0.24, k: 0.06 },
        { a: [g * 0.7, h * 0.87, -l * 0.46], ra: g * 0.13, k: 0.07 },
        { a: [g * 1.22, h * 0.83, -l * 0.24], ra: g * 0.36, k: 0.11, cut: true }, // hollow of the flank
        { a: [g * 0.56, h * 0.9, l * 1.02], b: [g * 0.44, h * 0.98, l * 1.3], ra: g * 0.12, rb: g * 0.1, k: 0.07, cut: true }, // the neck sets into the shoulder
      ]),
      // head: broad between the eyes, long nasal bone, square muzzle
      { a: at(0.02), b: at(0.42), ra: 0.112 * s, rb: 0.09 * s, k: 0.05, s: [0.84, 1, 1] },
      { a: at(0.36), b: at(0.92), ra: 0.076 * s, rb: 0.052 * s, k: 0.04, s: [0.84, 1, 1] },
      { a: at(0.97), ra: 0.055 * s, k: 0.035, s: [0.98, 0.95, 1] },
      { a: at(0.18, 0, -0.075 * s, -0.05 * s), ra: 0.088 * s, k: 0.05, s: [0.62, 1, 1] }, // jowl
      { a: at(0.97, 0, -0.035 * s, -0.012 * s), ra: 0.03 * s, k: 0.022 }, // chin
      ...both([
        { a: at(0.22, 0.072 * s, 0.028 * s, 0.022 * s), ra: 0.027 * s, k: 0.022 }, // brow over the eye
        { a: at(0.3, 0.07 * s, -0.01 * s), b: at(0.6, 0.055 * s, 0.002 * s), ra: 0.016 * s, rb: 0.01 * s, k: 0.022 }, // crest of the cheekbone
        { a: at(0.24, 0.098 * s, 0.004 * s, 0.018 * s), ra: 0.024 * s, k: 0.014, cut: true }, // socket
        { a: at(0.98, 0.032 * s, 0.03 * s, 0.03 * s), ra: 0.024 * s, k: 0.016 }, // wing of the nostril
        { a: at(1, 0.03 * s, 0.028 * s, 0.045 * s), ra: 0.014 * s, k: 0.012, cut: true }, // nostril
      ]),
    ],
    head: [28, 99],
    cell: [0.04, 0.1],
    paint: coat(o.back, o.belly, h * 0.74, h * 0.52, (p, c) => {
      const t = ((p.y - poll[1]) * (muz[1] - poll[1]) + (p.z - poll[2]) * (muz[2] - poll[2])) / ((muz[1] - poll[1]) ** 2 + (muz[2] - poll[2]) ** 2);
      const onHead = p.z > poll[2] - 0.03 && p.y > muz[1] - 0.2;
      if (onHead) mixIn(c, o.muzzle, step(0.72, 0.98, t));
      if (o.mealy && onHead) mixIn(c, o.belly, 0.7 * Math.exp(-(((t - 0.26) / 0.1) ** 2)) * step(0.04, 0.07, Math.abs(p.x)));
      if (o.cross) mixIn(c, o.points, 0.8 * step(0.035, 0.015, Math.abs(p.x)) * step(h * 0.8, h * 0.9, p.y) + 0.75 * step(0.035, 0.012, Math.abs(p.z - l * 0.62)) * step(h * 0.72, h * 0.8, p.y));
      if (o.dapple) c.multiplyScalar(1 + 0.16 * step(0.2, 0.7, Math.sin(p.z * 24) * Math.sin(p.y * 26 + p.x * 9) + 0.2) * step(h * 0.55, h * 0.7, p.y));
    }),
    extras: (A, w, near) => {
      for (const sgn of [1, -1]) {
        // ears: cupped leaves, pricked forward
        const e = at(-0.06, sgn * 0.05 * s, 0.075 * s, -0.01);
        const L = o.ear;
        A.add(tube([e, [e[0] + sgn * L * 0.12, e[1] + L * 0.45, e[2] - L * 0.05], [e[0] + sgn * L * 0.14, e[1] + L * 0.8, e[2]], [e[0] + sgn * L * 0.1, e[1] + L, e[2] + L * 0.06]], [[L * 0.1 + 0.012, 0.012], [L * 0.13 + 0.012, 0.014], [L * 0.08 + 0.008, 0.01], [0.004, 0.004]], near ? 8 : 5), 'hair', (p, c, n) => c.set(n.z > 0.35 ? '#5a4a44' : p.y > e[1] + L * 0.8 ? o.points : o.back), w.ear);
        eye(A, w, at(0.24, sgn * 0.081 * s, 0.006 * s, 0.02 * s), 0.021 * s, near);
        if (near && sgn > 0) mouth(A, w, [at(1.07, 0.004 * s, -0.012 * s), at(1.0, 0.036 * s, -0.026 * s, -0.01 * s), at(0.9, 0.046 * s, -0.024 * s, -0.02 * s), at(0.78, 0.05 * s, -0.02 * s, -0.026 * s)], 0.0045 * s, at(1.0, 0.043 * s, 0.03 * s, 0.03 * s), 0.0135 * s);
        // halter
        if (near) A.add(tube([at(0.05, sgn * 0.06 * s, 0.09 * s), at(0.2, sgn * 0.1 * s, -0.02 * s, -0.03), at(0.55, sgn * 0.073 * s, -0.02 * s)], [0.007, 0.007, 0.007], 5), 'leather', '#5a2f1c', w.head);
      }
      if (near) A.add(ringAround(at(0.56), muz, poll, 0.079 * s, 0.09 * s, 0.008), 'leather', '#5a2f1c', w.head);
      tack(A, w, near, { y: h * 0.745, r: g * 1.05, half: 0.33, z: 0, colors: o.cloth, bags: o.bags, seat: h * 0.745 + g * 1.05 });
      // reins from the halter to the withers
      if (near) for (const sgn of [1, -1]) A.add(tube([at(0.58, sgn * 0.075 * s, -0.03), [sgn * g * 0.42, nb[1] + 0.06, nb[2] + 0.14], [sgn * g * 0.3, h * 0.745 + g * 1.07, l * 0.32]], [0.006, 0.006, 0.006], 5), 'leather', '#4a2818', w.neck);
    },
    leg: { coat: o.back, low: o.points, hoof: '#2c2621', cloven: false },
    gaits: [[2.4, 'walk'], [5.2, 'trot'], [99, 'gallop']],
    stride: [h * 0.95, 0.24],
    graze: 1.05,
    run: 0.28,
  };
}

function eye(A: Assembly, w: Weights, at: V, r: number, near: boolean): void {
  const s = Math.sign(at[0]);
  if (!near) {
    A.add(new THREE.SphereGeometry(r, 6, 4), 'wet', '#140c08', w.head, new THREE.Matrix4().setPosition(...at));
    return;
  }
  // brown iris round the level slit of a grazing animal's pupil, under a clear wet surface
  A.add(new THREE.SphereGeometry(r, 16, 12).rotateZ(Math.PI / 2), 'wet', (p, c) => {
    const y = (p.y - at[1]) / r;
    const z = (p.z - at[2]) / r;
    c.set(Math.hypot(y * 2, z * 1.05) < 0.5 ? '#050303' : Math.hypot(y, z) < 0.78 ? '#4a2a14' : '#1a100b');
  }, w.head, new THREE.Matrix4().setPosition(...at));
  // lids with their dark rim, and lashes on the upper one
  const lid = (up: number, lift: number): V[] => [-1, -0.6, 0, 0.6, 1].map((t) => [at[0] + s * r * (0.3 + 0.5 * (1 - t * t)), at[1] + up * r * lift * (1 - t * t) + r * 0.12 * t, at[2] + t * r * 1.22]);
  A.add(tube(lid(1, 0.85), [r * 0.16, r * 0.3, r * 0.34, r * 0.3, r * 0.14], 6), 'hair', '#2b211b', w.head);
  A.add(tube(lid(-1, 0.8), [r * 0.12, r * 0.22, r * 0.24, r * 0.22, r * 0.12], 6), 'hair', '#2b211b', w.head);
  for (const t of [-0.5, -0.1, 0.3]) A.add(tube([[at[0] + s * r * 0.85, at[1] + r * 0.85, at[2] + t * r], [at[0] + s * r * 1.75, at[1] + r * 0.72, at[2] + t * r * 1.2]], [r * 0.09, r * 0.03], 3, false), 'hair', '#120c08', w.head);
}

/** The parting of the lips from under the nose back along the jaw, and the dark pits of the nostrils. */
function mouth(A: Assembly, w: Weights, lips: V[], thick: number, nostril: V, nr: number): void {
  for (const s of [1, -1]) {
    A.add(tube(lips.map((p) => [p[0] * s, p[1], p[2]] as V), lips.map((_p, i) => thick * (i === lips.length - 1 ? 0.4 : 1)), 5), 'hair', '#1d1411', w.head);
    A.add(new THREE.SphereGeometry(nr, 9, 7).scale(0.55, 1.15, 0.8), 'wet', '#0d0807', w.head, new THREE.Matrix4().setPosition(nostril[0] * s, nostril[1], nostril[2]));
  }
}

/** A band round a limb at `at`, square to the line from `a` to `b`. */
function ringAround(at: V, a: V, b: V, rx: number, ry: number, thick: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3(...a).sub(new THREE.Vector3(...b)).normalize();
  const up = new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), dir).normalize();
  const pts: V[] = Array.from({ length: 15 }, (_, i) => {
    const t = (i / 14) * Math.PI * 2;
    return [at[0] + Math.sin(t) * rx, at[1] + up.y * Math.cos(t) * ry, at[2] + up.z * Math.cos(t) * ry];
  });
  return tube(pts, pts.map(() => thick), 5, false);
}

/** Woven blanket with stripes and tassels, a packsaddle, a girth, and panniers for the working beasts. */
function tack(A: Assembly, w: Weights, near: boolean, o: { y: number; r: number; half: number; z: number; colors: [string, string, string]; bags: boolean; seat: number }): void {
  const n = near ? 16 : 7;
  const sheet = (z0: number, z1: number, reach: number, lift: number, paint: Paint) => {
    const rows = near ? 9 : 3;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= rows; j += 1) {
      const z = z0 + ((z1 - z0) * j) / rows;
      for (let i = 0; i <= n; i += 1) {
        const a = -reach + (2 * reach * i) / n;
        // past the widest point the cloth hangs straight
        const k = Math.min(Math.abs(a), Math.PI / 2);
        const hangs = Math.max(0, Math.abs(a) - Math.PI / 2) * o.r;
        const fold = near ? 0.008 * Math.sin(j * 2.2 + a * 3) * Math.min(1, Math.abs(a)) : 0;
        const r = o.r + lift + fold;
        position.push(Math.sign(a) * Math.sin(k) * r * 0.95, o.y + Math.cos(k) * r * 1.02 - hangs, z);
        uv.push(a * o.r, z);
      }
    }
    for (let j = 0; j < rows; j += 1) for (let i = 0; i < n; i += 1) {
      const p = j * (n + 1) + i;
      index.push(p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    A.add(g, 'wool', paint, w.rigid);
  };
  const [c0, c1, c2] = o.colors;
  sheet(o.z - o.half, o.z + o.half, 1.75, 0.03, (p, c) => {
    const k = Math.abs(p.z - o.z) / o.half;
    c.set(k > 0.86 ? c1 : k > 0.7 ? c2 : Math.sin(p.z * 70) > 0.75 ? c1 : c0);
  });
  sheet(o.z - o.half * 0.6, o.z + o.half * 0.62, 1.05, 0.048, c1);
  // girth
  const girth: V[] = Array.from({ length: near ? 17 : 9 }, (_, i) => {
    const a = (i / (near ? 16 : 8)) * Math.PI * 2;
    return [Math.sin(a) * o.r * 0.965, o.y + Math.cos(a) * o.r * 1.035, o.z + o.half * 0.62];
  });
  A.add(tube(girth, girth.map(() => [0.008, 0.03]), near ? 5 : 4, false), 'leather', '#4a2c1a', w.rigid);
  if (near) {
    for (const s of [1, -1]) {
      for (let k = 0; k <= 8; k += 1) {
        A.add(new THREE.ConeGeometry(0.014, 0.075, 5), 'cotton', k % 2 ? c2 : c1, w.rigid, new THREE.Matrix4().setPosition(s * (o.r + 0.014) * 0.95, o.y - 0.18 * o.r - 0.035, o.z - o.half + (k / 8) * 2 * o.half));
      }
    }
  }
  if (o.bags) {
    // chouari: a pair of palm-fibre panniers
    for (const s of [1, -1]) {
      const x = s * (o.r + 0.1);
      A.add(tube([[x, o.y + 0.13, o.z - 0.04], [x, o.y + 0.1, o.z - 0.04], [x + s * 0.02, o.y - 0.08, o.z - 0.04], [x, o.y - 0.25, o.z - 0.04]], [[0.1, 0.21], [0.115, 0.23], [0.12, 0.23], [0.075, 0.16]], near ? 14 : 7, true, new THREE.Vector3(0, 0, 1)), 'wool', (p, c) => c.set('#b8975c').multiplyScalar(0.8 + 0.28 * Math.abs(Math.sin(p.y * 75 + Math.sin(p.z * 60) * 0.6))), w.rigid);
    }
  } else {
    // riding saddle: high pommel and cantle, stirrup leathers and broad stirrups
    A.add(sculpt([{ a: [0, o.seat + 0.03, o.z - 0.16], b: [0, o.seat + 0.02, o.z + 0.15], ra: 0.085, rb: 0.08, s: [1.5, 0.7, 1] }, { a: [0, o.seat + 0.07, o.z + 0.2], b: [0, o.seat + 0.17, o.z + 0.23], ra: 0.045, rb: 0.03, k: 0.05, s: [1.3, 1, 0.8] }, { a: [-0.09, o.seat + 0.09, o.z - 0.25], b: [0.09, o.seat + 0.09, o.z - 0.25], ra: 0.06, k: 0.06, s: [1, 1.5, 0.6] }], near ? 0.028 : 0.06), 'leather', '#6b2f1c', w.rigid);
    if (near) for (const s of [1, -1]) {
      const x = s * (o.r + 0.05);
      A.add(tube([[s * 0.14, o.seat + 0.04, o.z + 0.06], [x, o.y + 0.08, o.z + 0.06], [x, o.y - 0.16, o.z + 0.06]], [[0.005, 0.016], [0.005, 0.016], [0.005, 0.012]], 4), 'leather', '#4a2818', w.rigid);
      A.add(tube([[x, o.y - 0.16, o.z + 0.06], [x, o.y - 0.22, o.z + 0.13], [x, o.y - 0.29, o.z + 0.12], [x, o.y - 0.29, o.z], [x, o.y - 0.22, o.z - 0.01], [x, o.y - 0.16, o.z + 0.06]], [0.008, 0.008, 0.012, 0.012, 0.008, 0.008], 5, false, new THREE.Vector3(1, 0, 0)), 'metal', '#b9a26a', w.rigid);
    }
  }
}

const ANATOMY: Record<BeastKind, () => Anatomy> = {
  donkey: () => equine({ h: 1.16, l: 0.44, girth: 0.265, neck: 0.42, up: 0.75, head: 0.95, ear: 0.27, back: '#8a7f76', belly: '#cfc6b8', points: '#3f3833', muzzle: '#e4ddd0', cloth: ['#a32a22', '#d8c69a', '#2f5d7c'], bags: true, cross: true, mealy: true }),
  mule: () => equine({ h: 1.32, l: 0.5, girth: 0.295, neck: 0.5, up: 0.78, head: 1.02, ear: 0.23, back: '#5c4130', belly: '#8a6a4c', points: '#221913', muzzle: '#b59a7c', cloth: ['#2f5f8a', '#e0d3b0', '#b0452c'], bags: true, mealy: true }),
  horse: () => equine({ h: 1.56, l: 0.6, girth: 0.33, neck: 0.66, up: 0.86, head: 1.1, ear: 0.14, back: '#7b7d80', belly: '#a5a6a6', points: '#2b2826', muzzle: '#4a4644', cloth: ['#7a1717', '#d2a648', '#1f3a2c'], bags: false, dapple: true }),
  camel: () => {
    const fore: Leg = { hip: [0.2, 1.22, 0.62], knee: [0.18, 0.66, 0.64], ankle: [0.18, 0.13, 0.62], toe: [0.18, 0.035, 0.68], r: [0.105, 0.062, 0.04, 0.085] };
    const hind: Leg = { hip: [0.17, 1.2, -0.62], knee: [0.18, 0.68, -0.82], ankle: [0.18, 0.13, -0.74], toe: [0.18, 0.035, -0.67], r: [0.115, 0.055, 0.04, 0.085] };
    const poll: V = [0, 2.36, 1.62];
    const muz: V = [0, 2.2, 2.06];
    const at = (t: number, dx = 0, dy = 0, dz = 0): V => [dx, poll[1] + (muz[1] - poll[1]) * t + dy, poll[2] + (muz[2] - poll[2]) * t + dz];
    return {
      fore, hind,
      pivots: { neck: [0, 1.5, 0.78], head: at(0), tail: [0, 1.62, -0.92], jaw: at(0.3, 0, -0.07, 0) },
      blobs: [
        { a: [0, 1.5, 0.45], b: [0, 1.54, -0.42], ra: 0.37, rb: 0.33, s: [0.88, 1.02, 1] },
        { a: [0, 1.52, -0.68], ra: 0.27, k: 0.2 },
        { a: [0, 1.45, 0.72], ra: 0.26, k: 0.16 },
        { a: [0, 1.82, -0.12], b: [0, 2.05, -0.16], ra: 0.27, rb: 0.13, k: 0.2, s: [0.78, 1, 1.15] }, // the hump
        ...both([
          { a: [0.17, 1.5, 0.56], b: [0.19, 1.18, 0.62], ra: 0.17, rb: 0.105, k: 0.1 },
          { a: [0.15, 1.5, -0.66], b: [0.17, 1.12, -0.66], ra: 0.19, rb: 0.115, k: 0.1 },
        ]),
        { a: [0, 1.12, 0.6], ra: 0.09, k: 0.06, s: [1.1, 0.8, 1.2] }, // chest pad
        ...both([
          { a: [0.2, 1.68, 0.46], b: [0.25, 1.36, 0.7], ra: 0.075, rb: 0.065, k: 0.045 }, // blade
          { a: [0.25, 1.42, 0.5], b: [0.22, 1.17, 0.58], ra: 0.085, rb: 0.055, k: 0.04 }, // triceps
          { a: [0.16, 1.7, -0.66], ra: 0.12, k: 0.07 }, // croup
          { a: [0.24, 1.32, -0.56], ra: 0.085, k: 0.055 }, // stifle
          { a: [0.17, 1.46, -0.88], b: [0.18, 1.14, -0.82], ra: 0.08, rb: 0.05, k: 0.045 }, // buttock
          { a: [0.41, 1.42, -0.4], ra: 0.13, k: 0.1, cut: true }, // tucked flank
        ]),
        // the neck dips from the chest and climbs to the head
        { a: [0, 1.48, 0.82], b: [0, 1.42, 1.14], ra: 0.19, rb: 0.14, k: 0.12, s: [0.8, 1, 1] },
        { a: [0, 1.42, 1.14], b: [0, 1.76, 1.44], ra: 0.14, rb: 0.105, k: 0.09, s: [0.85, 1, 1] },
        { a: [0, 1.76, 1.44], b: [0, 2.3, 1.58], ra: 0.105, rb: 0.085, k: 0.06, s: [0.9, 1, 1] },
        { a: at(0), b: at(0.45), ra: 0.105, rb: 0.085, k: 0.06, s: [0.85, 1, 1] },
        { a: at(0.4), b: at(0.95), ra: 0.075, rb: 0.066, k: 0.04, s: [0.88, 1, 1] },
        { a: at(1, 0, -0.045, 0.0), ra: 0.05, k: 0.03, s: [0.9, 1, 1] }, // hanging lip
        { a: at(1.05, 0, 0.012, 0.012), ra: 0.045, k: 0.025, s: [1.05, 1, 0.8] },
        ...both([{ a: at(0.2, 0.076, 0.055), ra: 0.032, k: 0.022 }, { a: at(0.24, 0.103, 0.028), ra: 0.024, k: 0.014, cut: true }, { a: at(0.3, 0.07, -0.02), b: at(0.55, 0.062, -0.01), ra: 0.016, rb: 0.01, k: 0.02 }, { a: at(1.02, 0.032, 0.02, 0.045), ra: 0.012, k: 0.01, cut: true }]),
      ],
      head: [24, 99],
      cell: [0.046, 0.115],
      paint: coat('#c39a68', '#dcc49c', 1.55, 1.2, (p, c) => {
        // woolly crown of the hump, throat and shoulders
        mixIn(c, '#8a6238', 0.75 * step(1.84, 2.02, p.y) * step(0.6, 0.2, Math.abs(p.z + 0.14)) + 0.55 * step(0.05, 0.12, 1.75 - p.y - (p.z - 1.44) * 0) * step(1.02, 1.12, p.z) * step(1.5, 1.4, p.y));
        mixIn(c, '#a98a66', step(1.98, 2.1, p.z) * 0.6);
      }),
      extras: (A, w, near) => {
        if (near) mouth(A, w, [at(1.13, 0.004, -0.012), at(1.04, 0.04, -0.018, 0.004), at(0.9, 0.056, -0.022), at(0.74, 0.06, -0.018, -0.006)], 0.005, at(1.08, 0.036, 0.03, 0.022), 0.0125);
        for (const s of [1, -1]) {
          const e = at(-0.05, s * 0.068, 0.075);
          A.add(tube([e, [e[0] + s * 0.02, e[1] + 0.05, e[2] - 0.02], [e[0] + s * 0.03, e[1] + 0.095, e[2] - 0.02]], [[0.022, 0.012], [0.026, 0.013], [0.007, 0.006]], near ? 7 : 5), 'hair', '#b08856', w.ear);
          eye(A, w, at(0.24, s * 0.083, 0.03), 0.024, near);
          // rope halter
          if (near) A.add(tube([at(0.02, s * 0.075, 0.075), at(0.25, s * 0.09, -0.03), at(0.55, s * 0.072, -0.02)], [0.009, 0.009, 0.009], 5), 'wool', '#8a2f26', w.head);
        }
        if (near) A.add(ringAround(at(0.56), muz, poll, 0.076, 0.085, 0.01), 'wool', '#8a2f26', w.head);
        // the nomad's saddle: blankets round the hump, a ring of padding, saddlebags with long fringes
        const pad: V[] = Array.from({ length: near ? 19 : 9 }, (_, i) => {
          const a = (i / (near ? 18 : 8)) * Math.PI * 2;
          return [Math.sin(a) * 0.3, 1.9 - Math.abs(Math.sin(a)) * 0.05, -0.14 + Math.cos(a) * 0.4];
        });
        A.add(tube(pad, pad.map(() => [0.05, 0.065]), near ? 8 : 5, false, new THREE.Vector3(0, 1, 0)), 'wool', (p, c) => c.set(Math.sin(Math.atan2(p.x, p.z + 0.14) * 14) > 0.2 ? '#a83224' : '#d9a441'), w.rigid);
        A.add(tube([[0, 2.1, -0.34], [0, 2.13, -0.18], [0, 2.12, 0.02]], [[0.19, 0.03], [0.2, 0.045], [0.15, 0.03]], near ? 10 : 6, true, new THREE.Vector3(0, 1, 0)), 'wool', '#7a2a20', w.rigid);
        for (const s of [1, -1]) {
          const x = s * 0.37;
          A.add(tube([[s * 0.29, 1.88, -0.14], [x, 1.78, -0.14], [x, 1.6, -0.14], [x, 1.42, -0.14], [x, 1.36, -0.14]], [[0.02, 0.26], [0.035, 0.27], [0.055, 0.27], [0.05, 0.27], [0.015, 0.26]], near ? 12 : 6, true, new THREE.Vector3(0, 0, 1)), 'wool', (p, c) => {
            const k = Math.floor((p.y - 1.3) * 16);
            c.set(k % 4 === 0 ? '#e3cf9c' : k % 4 === 2 ? '#1f3d5a' : '#a83224');
          }, w.rigid);
          if (near) for (let k = 0; k < 11; k += 1) A.add(new THREE.ConeGeometry(0.012, 0.16, 5).rotateX(Math.PI), 'wool', k % 2 ? '#a83224' : '#d9a441', w.rigid, new THREE.Matrix4().setPosition(x, 1.29, -0.38 + k * 0.048));
        }
        const girth: V[] = Array.from({ length: near ? 17 : 9 }, (_, i) => {
          const a = (i / (near ? 16 : 8)) * Math.PI * 2;
          return [Math.sin(a) * 0.345, 1.5 + Math.cos(a) * 0.4, 0.24];
        });
        A.add(tube(girth, girth.map(() => [0.01, 0.03]), near ? 5 : 4, false), 'wool', '#6a4a2c', w.rigid);
      },
      leg: { coat: '#bd9462', low: '#c9a878', hoof: '#6a5644', cloven: true },
      gaits: [[99, 'pace']],
      stride: [1.7, 0.28],
      graze: 0.95,
      run: -0.12,
    };
  },
  gazelle: () => {
    const fore: Leg = { hip: [0.075, 0.55, 0.23], knee: [0.066, 0.31, 0.24], ankle: [0.066, 0.08, 0.225], toe: [0.066, 0.018, 0.25], r: [0.038, 0.017, 0.0125, 0.018] };
    const hind: Leg = { hip: [0.07, 0.55, -0.26], knee: [0.068, 0.32, -0.37], ankle: [0.068, 0.085, -0.31], toe: [0.068, 0.018, -0.28], r: [0.05, 0.018, 0.013, 0.018] };
    const poll: V = [0, 1.05, 0.44];
    const muz: V = [0, 0.97, 0.62];
    const at = (t: number, dx = 0, dy = 0, dz = 0): V => [dx, poll[1] + (muz[1] - poll[1]) * t + dy, poll[2] + (muz[2] - poll[2]) * t + dz];
    return {
      fore, hind,
      pivots: { neck: [0, 0.7, 0.26], head: at(0), tail: [0, 0.74, -0.4], jaw: at(0.3) },
      blobs: [
        { a: [0, 0.655, 0.17], b: [0, 0.67, -0.17], ra: 0.128, rb: 0.112, s: [0.84, 1.05, 1] },
        { a: [0, 0.68, -0.28], ra: 0.115, k: 0.08, s: [0.95, 1, 1] },
        { a: [0, 0.65, 0.28], ra: 0.09, k: 0.07 },
        ...both([
          { a: [0.06, 0.66, 0.22], b: [0.075, 0.52, 0.235], ra: 0.058, rb: 0.036, k: 0.04 },
          { a: [0.055, 0.67, -0.28], b: [0.07, 0.51, -0.29], ra: 0.082, rb: 0.045, k: 0.05 },
          { a: [0.07, 0.735, 0.16], b: [0.088, 0.61, 0.265], ra: 0.022, rb: 0.022, k: 0.018 }, // blade
          { a: [0.09, 0.62, 0.18], b: [0.082, 0.54, 0.215], ra: 0.032, rb: 0.021, k: 0.016 }, // triceps
          { a: [0.05, 0.745, -0.27], ra: 0.05, k: 0.028 }, // croup
          { a: [0.085, 0.565, -0.21], ra: 0.034, k: 0.022 }, // stifle
          { a: [0.066, 0.66, -0.375], b: [0.07, 0.52, -0.35], ra: 0.035, rb: 0.022, k: 0.018 }, // buttock
          { a: [0.135, 0.665, -0.13], ra: 0.05, k: 0.035, cut: true }, // tucked flank
        ]),
        { a: [0, 0.72, 0.3], b: [0, 1.01, 0.42], ra: 0.072, rb: 0.044, k: 0.06, s: [0.8, 1, 1] },
        { a: at(0), b: at(0.4), ra: 0.052, rb: 0.042, k: 0.03, s: [0.88, 1, 1] },
        { a: at(0.4), b: at(1), ra: 0.036, rb: 0.024, k: 0.025, s: [0.9, 1, 1] },
        ...both([{ a: at(0.19, 0.037, 0.017), ra: 0.016, k: 0.01 }, { a: at(0.24, 0.053, 0.006), ra: 0.012, k: 0.006, cut: true }, { a: at(0.96, 0.012, 0.006, 0.006), ra: 0.011, k: 0.006 }]),
      ],
      head: [22, 99],
      cell: [0.019, 0.045],
      // dorcas: sandy, a dark band along the flank, white belly and rump, face stripes
      paint: coat('#c4925a', '#f4eee2', 0.62, 0.585, (p, c) => {
        if (p.y < 0.8 && p.z < 0.33) mixIn(c, '#6b432a', Math.exp(-(((p.y - 0.618) / 0.017) ** 2)) * step(-0.24, -0.16, p.z) * step(0.26, 0.18, p.z) * step(0.05, 0.08, Math.abs(p.x)));
        if (p.z < -0.35) mixIn(c, '#f6f1e6', step(0.075, 0.05, Math.abs(p.x)) * step(0.77, 0.73, p.y));
        if (p.z > 0.44) {
          const t = (p.z - 0.44) / 0.18;
          mixIn(c, '#f4ecdc', 0.9 * Math.exp(-(((Math.abs(p.x) - 0.026) / 0.009) ** 2)) * step(0.05, 0.25, t));
          mixIn(c, '#5a3a26', 0.85 * step(0.012, 0.006, Math.abs(Math.abs(p.x) - 0.036)) * step(0.15, 0.3, t) * step(0.95, 0.8, t));
          mixIn(c, '#2a1c14', step(0.92, 1.02, t));
        }
      }),
      extras: (A, w, near) => {
        if (near) mouth(A, w, [at(1.13, 0.002, -0.006), at(1.0, 0.019, -0.009), at(0.84, 0.024, -0.01, -0.002)], 0.002, at(1.07, 0.0135, 0.007, 0.006), 0.0052);
        for (const s of [1, -1]) {
          const e = at(-0.05, s * 0.036, 0.03, -0.01);
          A.add(tube([e, [e[0] + s * 0.035, e[1] + 0.05, e[2] - 0.012], [e[0] + s * 0.06, e[1] + 0.1, e[2] - 0.012], [e[0] + s * 0.07, e[1] + 0.13, e[2] - 0.006]], [[0.015, 0.008], [0.025, 0.009], [0.018, 0.007], [0.003, 0.003]], near ? 8 : 5), 'hair', (_p, c, n) => c.set(n.z > 0.3 ? '#efe2d0' : '#c4925a'), w.ear);
          eye(A, w, at(0.24, s * 0.042, 0.006), 0.0125, near);
          // lyre horns, ringed
          const h0 = at(-0.02, s * 0.02, 0.042, -0.004);
          const pts: V[] = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.85, 1].map((t) => [h0[0] + s * (0.012 + 0.05 * Math.sin(t * 2.6)), h0[1] + t * 0.24, h0[2] - 0.085 * Math.sin(t * 2.2) + 0.03 * t * t]);
          const dense: V[] = near ? pts.flatMap((p, i) => (i < pts.length - 1 ? [p, p.map((v, k) => (v + pts[i + 1][k]) / 2) as V] : [p])) : pts;
          A.add(tube(dense, dense.map((_p, i) => (0.0125 * (1 - (i / (dense.length - 1)) * 0.75) + (i % 2 && i < dense.length * 0.75 ? 0.0018 : 0))), near ? 8 : 5), 'horn', '#2c211a', w.head);
        }
        A.add(tube([[0, 0.745, -0.385], [0, 0.71, -0.42], [0, 0.63, -0.425], [0, 0.57, -0.42]], [0.014, 0.013, 0.015, 0.004], near ? 7 : 4), 'hair', '#2a1c14', w.tail);
      },
      leg: { coat: '#c4925a', low: '#d9b58a', hoof: '#1c1512', cloven: true },
      gaits: [[1.8, 'walk'], [4, 'trot'], [99, 'gallop']],
      stride: [0.85, 0.24],
      graze: 1.75,
      run: 0.3,
    };
  },
  boar: () => {
    const fore: Leg = { hip: [0.13, 0.4, 0.3], knee: [0.12, 0.235, 0.315], ankle: [0.12, 0.075, 0.3], toe: [0.12, 0.02, 0.325], r: [0.068, 0.036, 0.026, 0.034] };
    const hind: Leg = { hip: [0.12, 0.4, -0.33], knee: [0.12, 0.245, -0.43], ankle: [0.12, 0.08, -0.38], toe: [0.12, 0.02, -0.355], r: [0.078, 0.036, 0.026, 0.034] };
    return {
      fore, hind,
      pivots: { neck: [0, 0.6, 0.34], head: [0, 0.58, 0.44], tail: [0, 0.66, -0.52], jaw: [0, 0.47, 0.6] },
      blobs: [
        { a: [0, 0.6, 0.22], b: [0, 0.56, -0.28], ra: 0.255, rb: 0.215, s: [0.8, 1, 1] },
        { a: [0, 0.68, 0.18], ra: 0.17, k: 0.14, s: [0.7, 1, 1.35] }, // the high shoulders
        { a: [0, 0.55, -0.36], ra: 0.175, k: 0.1 },
        ...both([
          { a: [0.11, 0.56, 0.26], b: [0.13, 0.38, 0.3], ra: 0.115, rb: 0.065, k: 0.06 },
          { a: [0.1, 0.54, -0.34], b: [0.12, 0.38, -0.36], ra: 0.13, rb: 0.072, k: 0.07 },
          { a: [0.15, 0.72, 0.16], b: [0.19, 0.5, 0.3], ra: 0.055, rb: 0.05, k: 0.035 }, // shield of gristle over the blade
          { a: [0.185, 0.5, 0.2], b: [0.15, 0.4, 0.27], ra: 0.06, rb: 0.04, k: 0.03 }, // triceps
          { a: [0.15, 0.45, -0.26], ra: 0.055, k: 0.035 }, // stifle
          { a: [0.11, 0.56, -0.46], b: [0.12, 0.4, -0.43], ra: 0.06, rb: 0.038, k: 0.03 }, // ham
          { a: [0.255, 0.5, -0.1], ra: 0.075, k: 0.06, cut: true }, // flank
          { a: [0.075, 0.5, 0.62], ra: 0.045, k: 0.04 }, // cheeks
          { a: [0.05, 0.655, 0.58], ra: 0.028, k: 0.03 },
        ]),
        { a: [0, 0.6, 0.38], b: [0, 0.56, 0.56], ra: 0.19, rb: 0.125, k: 0.1, s: [0.82, 1, 1] },
        { a: [0, 0.55, 0.58], b: [0, 0.455, 0.88], ra: 0.105, rb: 0.048, k: 0.06, s: [0.85, 1, 1] },
        { a: [0, 0.448, 0.905], ra: 0.05, k: 0.012, s: [1, 0.95, 0.45] }, // the snout's disc
        { a: [0, 0.44, 0.62], b: [0, 0.41, 0.8], ra: 0.05, rb: 0.025, k: 0.04 },
        ...both([{ a: [0.018, 0.452, 0.93], ra: 0.011, k: 0.004, cut: true }]),
      ],
      cell: [0.028, 0.066],
      paint: coat('#3d3028', '#5b4a3c', 0.62, 0.4, (p, c) => {
        mixIn(c, '#8a7867', 0.5 * step(0.55, 0.7, p.z) * step(0.5, 0.42, p.y)); // grizzled jowl
        mixIn(c, '#7a5c52', step(0.885, 0.91, p.z));
        if (p.z < 0.8) c.multiplyScalar(1 + 0.3 * Math.sin(p.z * 160 + p.y * 60) * Math.sin(p.x * 120 + p.y * 40) * 0.6);
      }),
      extras: (A, w, near) => {
        for (const s of [1, -1]) {
          A.add(tube([[s * 0.075, 0.7, 0.5], [s * 0.105, 0.76, 0.49], [s * 0.125, 0.82, 0.5], [s * 0.13, 0.85, 0.515]], [[0.03, 0.013], [0.042, 0.014], [0.026, 0.011], [0.005, 0.005]], near ? 8 : 5), 'hair', (_p, c, n) => c.set(n.z > 0.3 ? '#6a5248' : '#2c221c'), w.ear);
          eye(A, w, [s * 0.078, 0.625, 0.625], 0.012, near);
          if (near && s > 0) mouth(A, w, [[0.01, 0.425, 0.875], [0.034, 0.43, 0.84], [0.05, 0.44, 0.76], [0.058, 0.452, 0.69]], 0.004, [0.018, 0.452, 0.925], 0.0095);
          // tusks curling up out of the lip
          A.add(tube([[s * 0.045, 0.425, 0.77], [s * 0.07, 0.43, 0.79], [s * 0.082, 0.47, 0.795], [s * 0.078, 0.505, 0.775]], [0.011, 0.0105, 0.008, 0.002], near ? 8 : 5), 'horn', '#ece2c8', w.head);
        }
        // the crest of bristles, from the poll to the rump
        const n = near ? 46 : 16;
        for (let i = 0; i < n; i += 1) {
          const t = i / (n - 1);
          const z = 0.5 - t * 0.95;
          const y = 0.7 + 0.13 * Math.sin(Math.min(1, (1 - t) * 1.35) * Math.PI * 0.62) - 0.03 * t;
          const L = (0.11 - 0.05 * t) * (0.8 + 0.4 * Math.abs(Math.sin(i * 7.7)));
          for (const s of near ? [-1, 1] : [0]) A.add(tube([[s * 0.012, y - 0.02, z], [s * 0.02, y + L * 0.6, z - L * 0.35], [s * 0.018, y + L, z - L * 0.75]], [[0.004, 0.018], [0.003, 0.012], [0.001, 0.002]], near ? 4 : 3, false), 'hair', i % 3 ? '#1f1713' : '#6a5544', z > 0.3 ? w.neck : w.rigid);
        }
        A.add(tube([[0, 0.66, -0.5], [0, 0.62, -0.55], [0, 0.5, -0.56], [0, 0.43, -0.55]], [0.014, 0.011, 0.009, 0.012], near ? 6 : 4), 'hair', '#241b16', w.tail);
      },
      leg: { coat: '#33271f', low: '#241b16', hoof: '#15100d', cloven: true },
      gaits: [[1.6, 'walk'], [4, 'trot'], [99, 'gallop']],
      stride: [0.7, 0.2],
      graze: 0.42,
      run: 0.12,
    };
  },
  hare: () => {
    const fore: Leg = { hip: [0.036, 0.15, 0.1], knee: [0.034, 0.085, 0.115], ankle: [0.034, 0.02, 0.105], toe: [0.034, 0.008, 0.13], r: [0.021, 0.0125, 0.01, 0.0115] };
    const hind: Leg = { hip: [0.055, 0.13, -0.09], knee: [0.06, 0.075, -0.15], ankle: [0.06, 0.02, -0.13], toe: [0.06, 0.01, -0.03], r: [0.036, 0.018, 0.013, 0.013] };
    return {
      fore, hind,
      pivots: { neck: [0, 0.23, 0.09], head: [0, 0.27, 0.13], tail: [0, 0.18, -0.2], jaw: [0, 0.27, 0.17] },
      blobs: [
        { a: [0, 0.18, 0.06], b: [0, 0.185, -0.09], ra: 0.07, rb: 0.088, s: [0.82, 1, 1] },
        ...both([{ a: [0.045, 0.16, -0.1], b: [0.055, 0.09, -0.11], ra: 0.062, rb: 0.035, k: 0.03, s: [0.75, 1, 1] }, { a: [0.03, 0.17, 0.085], b: [0.035, 0.12, 0.1], ra: 0.035, rb: 0.02, k: 0.02 }, { a: [0.024, 0.282, 0.175], ra: 0.018, k: 0.012 }, { a: [0.06, 0.13, -0.065], ra: 0.03, k: 0.014 }, { a: [0.045, 0.2, -0.13], ra: 0.042, k: 0.016 }, { a: [0.042, 0.185, 0.06], b: [0.042, 0.14, 0.095], ra: 0.021, rb: 0.014, k: 0.01 }, { a: [0.036, 0.315, 0.155], ra: 0.012, k: 0.008 }]),
        { a: [0, 0.21, 0.09], b: [0, 0.275, 0.135], ra: 0.05, rb: 0.04, k: 0.03, s: [0.85, 1, 1] },
        { a: [0, 0.295, 0.14], ra: 0.044, k: 0.02, s: [0.85, 1, 1] },
        { a: [0, 0.282, 0.165], b: [0, 0.27, 0.2], ra: 0.035, rb: 0.02, k: 0.015 },
      ],
      cell: [0.0115, 0.028],
      paint: coat('#94744f', '#ece4d4', 0.17, 0.11, (p, c) => {
        c.multiplyScalar(1 + 0.22 * Math.sin(p.x * 260) * Math.sin(p.y * 280) * Math.sin(p.z * 240));
        if (p.z > 0.12) mixIn(c, '#e6d9c0', 0.7 * Math.exp(-((Math.hypot(Math.abs(p.x) - 0.036, p.y - 0.3, p.z - 0.165) / 0.017) ** 2)));
        if (p.z > 0.212) mixIn(c, '#5a3a30', 0.8);
      }),
      extras: (A, w, near) => {
        for (const s of [1, -1]) {
          A.add(tube([[s * 0.016, 0.325, 0.122], [s * 0.028, 0.365, 0.095], [s * 0.038, 0.41, 0.072], [s * 0.043, 0.442, 0.062]], [[0.012, 0.007], [0.022, 0.008], [0.018, 0.007], [0.004, 0.003]], near ? 8 : 5), 'hair', (p, c, n) => c.set(p.y > 0.424 ? '#1c140f' : n.z > 0.3 ? '#d9b9a4' : '#8a6a48'), w.ear);
          eye(A, w, [s * 0.037, 0.302, 0.164], 0.0085, near);
          if (near) for (const k of [-1, 0, 1]) A.add(tube([[s * 0.014, 0.272, 0.205], [s * 0.055, 0.274 + k * 0.012, 0.2]], [0.0006, 0.0003], 3, false), 'hair', '#efe8da', w.head);
        }
        A.add(new THREE.SphereGeometry(0.03, near ? 9 : 5, near ? 7 : 4), 'hair', (p, c) => c.set(p.y > 0.2 ? '#2a201a' : '#f4efe4'), w.tail, new THREE.Matrix4().makeScale(0.8, 1.1, 0.9).setPosition(0, 0.19, -0.19));
      },
      leg: { coat: '#8f704d', low: '#d8c8ac', hoof: '#6a5138', cloven: false },
      soft: true,
      gaits: [[99, 'bound']],
      stride: [0.45, 0.17],
      graze: 0.55,
      run: 0.1,
    };
  },
};

/** A muzzle carried low is still the head, not the neck it hangs beside. */
const headward = (t: number, ahead: number): number => (ahead > 0 ? Math.max(t, 0.85 + ahead * 3) : t);

const known = new Map<BeastKind, Anatomy>();
const anatomy = (k: BeastKind): Anatomy => {
  let a = known.get(k);
  if (!a) known.set(k, (a = ANATOMY[k]()));
  return a;
};

// ------------------------------------------------------------- geometry

/**
 * One animal, welded into one geometry. Each vertex carries `limb` (which leg,
 * or 4 for none; how much it follows the upper leg, the lower leg, the foot)
 * and `flex` (neck, head or ear, tail, and what it is made of).
 */
export function beastGeometry(kind: BeastKind, near: boolean): THREE.BufferGeometry {
  const o = anatomy(kind);
  const A = new Assembly();
  const nb = new THREE.Vector3(...o.pivots.neck);
  const hd = new THREE.Vector3(...o.pivots.head);
  const along = hd.clone().sub(nb);
  const len2 = along.lengthSq();
  const v = new THREE.Vector3();
  const bend = (p: THREE.Vector3): [number, number] => {
    const t = headward(v.subVectors(p, nb).dot(along) / len2, p.z - hd.z);
    return [step(-0.1, 0.75, t), step(0.88, 1.08, t)];
  };
  const none = (a: number[]) => (a[0] = 4);
  const w: Weights = {
    rigid: (_p, a) => none(a),
    neck: (p, a, b) => {
      none(a);
      b[0] = bend(p)[0];
    },
    head: (_p, a, b) => {
      none(a);
      b[0] = 1;
      b[1] = 1;
    },
    ear: (_p, a, b) => {
      none(a);
      b[0] = 1;
      b[1] = 1;
    },
    tail: (p, a, b) => {
      none(a);
      b[2] = clamp((o.pivots.tail[1] - p.y) / 0.12, 0.15, 1);
    },
    // the hide slides over shoulder and haunch as the leg swings
    body: (p, a, b) => {
      none(a);
      const [n, h] = p.z > nb.z - 0.35 * Math.sqrt(len2) ? bend(p) : [0, 0];
      b[0] = n;
      b[1] = h;
      if (n > 0.05) return;
      for (const [i, l] of [o.fore, o.hind].entries()) {
        const s = p.x >= 0 ? 0 : 1;
        const reach = l.hip[1] * 0.42;
        const d = Math.hypot(Math.abs(p.x) - l.hip[0], p.z - l.hip[2]) / reach;
        const low = step(l.hip[1] + reach * 0.75, l.hip[1] - reach * 0.35, p.y);
        const k = low * step(1, 0.45, d);
        if (k <= 0.01) continue;
        a[0] = i * 2 + s;
        a[1] = k;
      }
    },
  };
  const [h0, h1] = near && o.head ? o.head : [o.blobs.length, o.blobs.length];
  const skin = (blobs: Blob[], cell: number) => {
    if (!blobs.length) return;
    const g = wrapUv(sculpt(blobs, cell), 'z', o.pivots.neck[1] * 0.9);
    const shade = near ? hollows(g, cell) : null;
    let i = 0;
    A.add(g, 'hair', (p, c, n) => {
      (o.paint as Exclude<Paint, string>)(p, c, n);
      if (shade) c.multiplyScalar(shade[i++]);
    }, w.body);
  };
  skin(o.blobs.filter((_b, i) => i < h0 || i >= h1), o.cell[near ? 0 : 1]);
  skin(o.blobs.slice(h0, h1), o.cell[0] * 0.5);
  for (const [i, l] of [o.fore, o.hind].entries()) for (const s of [1, -1]) addLeg(A, o, l, i * 2 + (s > 0 ? 0 : 1), s, near);
  o.extras(A, w, near);
  const g = A.build('limbs');
  const p = g.getAttribute('position');
  g.boundingSphere = new THREE.Sphere();
  new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute).getBoundingSphere(g.boundingSphere);
  g.boundingSphere.radius *= 1.25;
  return g;
}

/** Light lost in the hollows between muscles and gained on their crests, read from the mesh's own curvature. */
function hollows(g: THREE.BufferGeometry, cell: number): Float32Array {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const ix = g.index!;
  let bend = new Float32Array(p.count);
  const sum = new Float32Array(p.count);
  const near = new Float32Array(p.count);
  const pairs = (f: (a: number, b: number) => void) => {
    for (let t = 0; t < ix.count; t += 3) for (let e = 0; e < 3; e += 1) f(ix.getX(t + e), ix.getX(t + ((e + 1) % 3)));
  };
  pairs((a, b) => {
    const d = ((p.getX(b) - p.getX(a)) * n.getX(a) + (p.getY(b) - p.getY(a)) * n.getY(a) + (p.getZ(b) - p.getZ(a)) * n.getZ(a)) / cell;
    sum[a] += d;
    near[a] += 1;
  });
  for (let i = 0; i < p.count; i += 1) bend[i] = sum[i] / Math.max(1, near[i]);
  // spread it once, so that it reads as shade and not as facets
  const spread = bend.slice();
  const count = new Float32Array(p.count).fill(1);
  pairs((a, b) => {
    spread[a] += bend[b];
    count[a] += 1;
  });
  bend = spread.map((v, i) => v / count[i]);
  return bend.map((v) => clamp(0.94 - v * 1.9, 0.62, 1.14));
}

function addLeg(A: Assembly, o: Anatomy, l: Leg, limb: number, s: number, near: boolean): void {
  const m = (p: V): V => [p[0] * s, p[1], p[2]];
  const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const [r0, r1, r2, r3] = l.r;
  const above = mix(l.hip, l.knee, -0.12);
  // muscle tapering to a bony joint, a flat cannon, the fetlock's knob, the pastern
  const hind = l === o.hind;
  // [where, half-width, half-depth fore and aft]: a leg is narrow from the front and deep from the side
  const pts: [V, number | [number, number]][] = near
    ? [
        [above, [r0 * 0.8, r0 * 0.98]], [mix(l.hip, l.knee, 0.15), [r0 * 0.86, r0 * 1.1]], [mix(l.hip, l.knee, 0.36), [r0 * 0.76, r0 * 0.98]],
        [mix(l.hip, l.knee, 0.58), [r0 * 0.56, r0 * 0.72]], [mix(l.hip, l.knee, 0.8), [r1 * 0.88, r1 * 1.02]], [mix(l.hip, l.knee, 0.93), [r1 * 1.02, r1 * 1.1]],
        [l.knee, [r1 * 1.1, r1 * (hind ? 1.34 : 1.2)]], [mix(l.knee, l.ankle, 0.1), [r1 * 1.0, r1 * 1.1]], [mix(l.knee, l.ankle, 0.22), [r2 * 0.95, r1 * 0.92]],
        [mix(l.knee, l.ankle, 0.5), [r2 * 0.82, r2 * 1.14]], [mix(l.knee, l.ankle, 0.82), [r2 * 0.86, r2 * 1.12]], [mix(l.knee, l.ankle, 0.95), [r2 * 1.16, r2 * 1.34]],
        [l.ankle, [r2 * 1.2, r2 * 1.42]], [mix(l.ankle, l.toe, 0.5), [r2 * 0.94, r2 * 1.02]], [mix(l.ankle, l.toe, 0.95), r3 * 0.85],
      ]
    : [[above, r0 * 0.9], [mix(l.hip, l.knee, 0.4), r0 * 0.8], [l.knee, r1 * 1.1], [mix(l.knee, l.ankle, 0.5), r2], [l.ankle, r2 * 1.2], [mix(l.ankle, l.toe, 0.95), r3 * 0.85]];
  const soft = 0.12 * (l.hip[1] - l.knee[1]) + 0.01;
  const weigh: Weigh = (p, a) => {
    a[0] = limb;
    a[1] = 1;
    a[2] = step(l.knee[1] + soft, l.knee[1] - soft, p.y);
    a[3] = step(l.ankle[1] + soft * 0.6, l.ankle[1] - soft * 0.4, p.y);
  };
  const c0 = new THREE.Color(o.leg.coat);
  const c1 = new THREE.Color(o.leg.low);
  const own = new THREE.Color();
  // the coat of the body runs on down the thigh and forearm; joints are darker where the hair is rubbed, the inner side paler
  const paint: Paint = (p, c, n) => {
    (o.paint as Exclude<Paint, string>)(p, own, n);
    c.copy(c0).lerp(own, step(l.knee[1] + (l.hip[1] - l.knee[1]) * 0.35, l.hip[1], p.y)).lerp(c1, step(l.knee[1] * 1.35, l.knee[1] * 0.75, p.y));
    const joint = Math.exp(-(((p.y - l.knee[1]) / (l.r[1] * 1.3)) ** 2)) + 0.8 * Math.exp(-(((p.y - l.ankle[1]) / (l.r[2] * 1.5)) ** 2));
    // groove between the cannon bone and the tendon behind it
    const groove = near && p.y < l.knee[1] && p.y > l.ankle[1] ? 0.16 * Math.exp(-(((n.z + 0.35) / 0.28) ** 2)) : 0;
    c.multiplyScalar((1 + 0.08 * hash(p.x * 3, p.y * 3, p.z * 3)) * (1 - 0.17 * joint - groove));
  };
  A.add(tube(pts.map(([p]) => m(p)), pts.map(([, r]) => r), near ? 12 : 6), 'hair', paint, weigh);
  if (near && !o.soft) {
    const back = l.r[2];
    // the flexor tendon standing off the cannon, the ergot and tuft of hair at the fetlock
    const t = (f: number, k: number): V => { const q = mix(l.knee, l.ankle, f); return [q[0] * s, q[1], q[2] - back * k]; };
    A.add(tube([t(0.06, 1.1), t(0.3, 1.02), t(0.7, 1.05), t(0.96, 1.2)], [back * 0.34, back * 0.32, back * 0.32, back * 0.42], 5), 'hair', paint, weigh);
    A.add(tube([[l.ankle[0] * s, l.ankle[1] + back * 0.5, l.ankle[2] - back * 1.1], [l.ankle[0] * s, l.ankle[1] - back * 0.7, l.ankle[2] - back * 1.7], [l.ankle[0] * s, l.ankle[1] - back * 2, l.ankle[2] - back * 1.6]], [[back * 0.6, back * 0.5], [back * 0.5, back * 0.4], [back * 0.1, back * 0.1]], 5), 'hair', (_p, c) => c.copy(c1).multiplyScalar(0.7), weigh);
  }
  if (near && o.leg.cloven && !o.soft) for (const q of [-1, 1]) {
    // dew claws
    A.add(tube([[l.ankle[0] * s + q * r2 * 0.75, l.ankle[1] - r2 * 0.3, l.ankle[2] - r2 * 1.1], [l.ankle[0] * s + q * r2 * 0.85, l.ankle[1] - r2 * 1.6, l.ankle[2] - r2 * 1.7]], [r2 * 0.34, r2 * 0.14], 5), 'horn', o.leg.hoof, weigh);
  }
  // hoof: two toes for the cloven, one bell for the horse, a pad for the hare
  const y = l.toe[1];
  const toes = o.leg.cloven ? [-0.5, 0.5] : [0];
  for (const t of toes) {
    const x = l.toe[0] * s + t * r3 * 1.05;
    const k = toes.length > 1 ? 0.6 : 1;
    A.add(tube([[x, y + r3 * 0.75, l.toe[2] - r3 * 0.25], [x, y, l.toe[2]], [x, 0.002, l.toe[2] + r3 * 0.15]], [[r3 * 0.82 * k, r3 * 0.85], [r3 * 1.02 * k, r3 * 1.08], [r3 * 1.14 * k, r3 * 1.2]], near ? 11 : 5), 'horn', (p, c) => c.set(o.leg.hoof).multiplyScalar(near ? 0.9 + 0.5 * clamp(1 - p.y / (r3 * 2), 0, 1) + 0.14 * Math.sin((p.y / r3) * 16) : 1), weigh);
    // coronet: the band of hair the horn grows from
    if (near && !o.leg.cloven && !o.soft) A.add(tube([[x, y + r3 * 1.0, l.toe[2] - r3 * 0.34], [x, y + r3 * 0.72, l.toe[2] - r3 * 0.24]], [r3 * 0.9, r3 * 0.96], 10, false), 'hair', (_p, c) => c.copy(c1).multiplyScalar(0.82), weigh);
  }
}

// ------------------------------------------------------------- pose

/** How one animal stands or moves this frame: angles about x unless said otherwise. */
export type BeastPose = {
  hip: Float32Array;
  knee: Float32Array;
  foot: Float32Array;
  /** neck pitch, neck yaw, head pitch, tail swing */
  neck: Float32Array;
  /** rise of the body, and its pitch */
  lift: number;
  pitch: number;
  /** slide of the body along itself: only while it kneels */
  shift: number;
};
export const newPose = (): BeastPose => ({ hip: new Float32Array(4), knee: new Float32Array(4), foot: new Float32Array(4), neck: new Float32Array(4), lift: 0, pitch: 0, shift: 0 });

/** When in the cycle each foot comes down (fore left, fore right, hind left, hind right), and how long it stays down. */
const GAITS: Record<Gait, { at: [number, number, number, number]; duty: number; lift: number }> = {
  walk: { at: [0.25, 0.75, 0, 0.5], duty: 0.64, lift: 0.09 },
  pace: { at: [0.06, 0.56, 0, 0.5], duty: 0.6, lift: 0.1 },
  trot: { at: [0, 0.5, 0.5, 0], duty: 0.46, lift: 0.15 },
  gallop: { at: [0.42, 0.56, 0, 0.13], duty: 0.27, lift: 0.24 },
  bound: { at: [0.5, 0.6, 0, 0.03], duty: 0.3, lift: 0.3 },
};

export const strideOf = (kind: BeastKind, speed: number): number => {
  const o = anatomy(kind);
  return o.stride[0] + o.stride[1] * Math.abs(speed);
};

/**
 * Pose an animal. `phase` counts strides. Each hoof follows its path (planted
 * and carried back under the body while down, swung forward while up) and
 * two-bone inverse kinematics finds the joints that put it there; `ground`
 * gives the rise of the ground under a hoof at (x, z) in the animal's space.
 */
export function poseBeast(kind: BeastKind, phase: number, speed: number, graze: number, time: number, out: BeastPose, ground?: ((x: number, z: number) => number) | null): BeastPose {
  const o = anatomy(kind);
  const v = Math.abs(speed);
  const move = step(0.03, 0.5, v);
  const g = GAITS[(o.gaits.find(([top]) => v < top) ?? o.gaits[o.gaits.length - 1])[1]];
  const sweep = strideOf(kind, v) * g.duty * move * Math.sign(speed || 1);
  const h = o.fore.hip[1];
  const wave = Math.sin(phase * Math.PI * 2);
  const fast = step(3, 7, v);
  out.lift = move * h * (0.015 * Math.cos(phase * Math.PI * 4) + (g.duty < 0.4 ? 0.09 * Math.max(0, Math.sin(phase * Math.PI * 2 - 0.9)) : 0));
  out.pitch = g.duty < 0.4 ? -0.09 * move * Math.sin(phase * Math.PI * 2 + 0.6) : 0;
  for (let i = 0; i < 4; i += 1) {
    const l = i < 2 ? o.fore : o.hind;
    const s = i % 2 ? -1 : 1;
    const t = (((phase - g.at[i]) % 1) + 1) % 1;
    // time remapped: slow and level on the ground, quick through the air
    let dz: number;
    let dy = 0;
    if (t < g.duty) dz = 0.5 - t / g.duty;
    else {
      const u = (t - g.duty) / (1 - g.duty);
      dz = -0.5 + u * u * (3 - 2 * u);
      dy = Math.sin(u * Math.PI) ** 1.2 * g.lift * h * move;
    }
    const z0 = l.hip[2];
    const tz = l.ankle[2] + dz * sweep;
    // the body's own rise and pitch must not lift the planted hoof
    const rise = (ground ? clamp(ground(l.ankle[0] * s, tz), -0.35 * h, 0.35 * h) : 0) - out.lift + out.pitch * tz;
    const ty = l.ankle[1] + dy + rise;
    solveLeg(l, i >= 2, ty - l.hip[1], tz - z0, out, i, t >= g.duty ? Math.sin(((t - g.duty) / (1 - g.duty)) * Math.PI) * 0.9 * move : 0);
  }
  const nod = move * (1 - fast * 0.5) * 0.06 * Math.sin(phase * Math.PI * 4 + 1);
  out.neck[0] = o.graze * graze + o.run * fast + nod + 0.025 * Math.sin(time * 0.9);
  out.neck[1] = (1 - move) * 0.22 * Math.sin(time * 0.31) * Math.max(0, Math.sin(time * 0.17));
  out.neck[2] = -o.graze * graze * 0.35 - o.run * fast * 0.8 + graze * 0.05 * Math.sin(time * 7) - nod * 0.6;
  out.neck[3] = 0.25 * Math.sin(time * 2.3) * (1 - fast) + fast * 1.1 + wave * 0.1 * move;
  out.shift = 0;
  return out;
}

/** How far a kneeling camel's shoulders and croup come down, m. */
const KNEEL = 0.95;
/**
 * Going down for its rider, `k` 0..1, on top of a standing pose: to its knees
 * first, pitching forward, then the hocks fold; getting up it is the croup
 * that rises first. The knees and hocks rest on the ground, the legs folded.
 */
export function kneel(kind: BeastKind, k: number, out: BeastPose): void {
  if (k <= 0) return;
  const o = anatomy(kind);
  const fore = step(0, 0.62, k);
  const hind = step(0.38, 1, k);
  const hz = o.fore.hip[2];
  const tip = Math.asin(((fore - hind) * KNEEL) / (2 * hz));
  out.pitch += tip;
  out.lift += -((fore + hind) / 2) * KNEEL;
  // turned about its own middle, not about the ground
  out.shift = -Math.sin(tip) * o.fore.hip[1] * 0.8;
  for (let i = 0; i < 4; i += 1) {
    const back = i >= 2;
    const l = back ? o.hind : o.fore;
    const e = back ? hind : fore;
    const way = back ? -1 : 1;
    const U = Math.hypot(l.knee[1] - l.hip[1], l.knee[2] - l.hip[2]);
    const L = Math.hypot(l.ankle[1] - l.knee[1], l.ankle[2] - l.knee[2]);
    // the joint comes to rest on the ground ahead of (or behind) the hip, the shank lying back under the body
    const down = Math.max(0.05, l.hip[1] - KNEEL - 0.08);
    const folded = l.hip[2] + way * (Math.sqrt(Math.max(0.01, U * U - down * down)) - L);
    const wy = l.ankle[1] + (0.075 - l.ankle[1]) * e;
    const wz = l.ankle[2] + (folded - l.ankle[2]) * e;
    // into the tipped body's space
    const y = wy - out.lift;
    const z = wz - out.shift;
    const s = Math.sin(-out.pitch);
    const c = Math.cos(-out.pitch);
    solveLeg(l, back, y * c - z * s - l.hip[1], y * s + z * c - l.hip[2], out, i, 0);
    out.foot[i] = out.foot[i] * (1 - e) - out.pitch * (1 - e) + 0.5 * e * (back ? 0 : 1);
  }
  out.neck[0] -= tip * 0.8;
  out.neck[2] -= tip * 0.2;
}

/** Joint angles that put the fetlock at (y, z) from the hip, relative to the way the leg stands at rest. */
function solveLeg(l: Leg, hind: boolean, y: number, z: number, out: BeastPose, i: number, curl: number): void {
  const uy = l.knee[1] - l.hip[1];
  const uz = l.knee[2] - l.hip[2];
  const ly = l.ankle[1] - l.knee[1];
  const lz = l.ankle[2] - l.knee[2];
  const U = Math.hypot(uy, uz);
  const L = Math.hypot(ly, lz);
  const d = clamp(Math.hypot(y, z), Math.abs(U - L) + 1e-3, (U + L) * 0.9995);
  // angle at the hip between the limb's line and the upper bone; the hock points back, the knee forward
  const a = Math.acos(clamp((U * U + d * d - L * L) / (2 * U * d), -1, 1)) * (hind ? 1 : -1);
  const line = Math.atan2(z, y);
  const upper = line + a;
  const ky = Math.cos(upper) * U;
  const kz = Math.sin(upper) * U;
  const k = d / (Math.hypot(y, z) || 1);
  const lower = Math.atan2(z * k - kz, y * k - ky);
  const wrap = (q: number) => Math.atan2(Math.sin(q), Math.cos(q));
  out.hip[i] = wrap(upper - Math.atan2(uz, uy));
  out.knee[i] = wrap(lower - Math.atan2(lz, ly) - out.hip[i]);
  // the foot stays level on the ground and curls under in the air
  out.foot[i] = -(out.hip[i] + out.knee[i]) + curl * 1.1;
}

/** Middle of the head of a standing animal: height, distance ahead of its centre, and the radius given. */
export function headPlace(kind: BeastKind, r: number): [number, number, number] {
  const o = anatomy(kind);
  return [o.pivots.head[1], o.pivots.head[2] + r * 0.6, r];
}

/** Where a point of the neck or head goes in a pose (the mane and the rider's reins follow it). */
export function bendNeck(kind: BeastKind, p: THREE.Vector3, pose: BeastPose): THREE.Vector3 {
  const o = anatomy(kind);
  const nb = NB.set(...o.pivots.neck);
  const hd = HD.set(...o.pivots.head).sub(nb);
  const t = headward(TV.subVectors(p, nb).dot(hd) / hd.lengthSq(), p.z - o.pivots.head[2]);
  const n = step(-0.1, 0.75, t);
  const k = step(0.88, 1.08, t);
  turnX(p, o.pivots.head, pose.neck[2] * k);
  turnX(p, o.pivots.neck, pose.neck[0] * n);
  const a = pose.neck[1] * n;
  const x = p.x;
  const z = p.z - o.pivots.neck[2];
  p.x = x * Math.cos(a) + z * Math.sin(a);
  p.z = o.pivots.neck[2] - x * Math.sin(a) + z * Math.cos(a);
  return p;
}
const NB = new THREE.Vector3();
const HD = new THREE.Vector3();
const TV = new THREE.Vector3();
function turnX(p: THREE.Vector3, c: V, a: number): void {
  const y = p.y - c[1];
  const z = p.z - c[2];
  p.y = c[1] + y * Math.cos(a) - z * Math.sin(a);
  p.z = c[2] + y * Math.sin(a) + z * Math.cos(a);
}

/** Crest of the neck and root of the tail, for the hair. */
export function hairRoots(kind: BeastKind): { from: THREE.Vector3; to: THREE.Vector3; r: number; tail: THREE.Vector3; body: { y: number; half: number; r: number } } {
  const o = anatomy(kind);
  const neck = o.blobs.find((b) => b.s?.[0] === 0.62 && b.b) ?? o.blobs[0];
  const a = new THREE.Vector3(...neck.a);
  const b = new THREE.Vector3(...(neck.b ?? neck.a));
  const d = b.clone().sub(a).normalize();
  const out = new THREE.Vector3(0, d.z, -d.y); // up and back, square to the neck
  const r = (neck.ra * 0.55 + (neck.rb ?? neck.ra) * 0.45) * 0.62;
  const barrel = o.blobs[0];
  return {
    from: a.clone().lerp(b, 0.3).addScaledVector(out, THREE.MathUtils.lerp(neck.ra, neck.rb ?? neck.ra, 0.3) * 0.95),
    to: a.clone().lerp(b, 1.06).addScaledVector(out, (neck.rb ?? neck.ra) * 1.02),
    r,
    tail: new THREE.Vector3(...o.pivots.tail),
    body: { y: barrel.a[1], half: Math.abs((barrel.b ?? barrel.a)[2]) + barrel.ra * 0.7, r: barrel.ra * 0.95 },
  };
}

// ------------------------------------------------------------- drawing

/** The bending done on the graphics card, for the picture and for its shadow. */
const HEAD_GLSL = /* glsl */ `
  attribute vec4 limb, flex; attribute vec4 aHip, aKnee, aFoot, aNeck;
  uniform vec3 uHip[4], uKnee[4], uAnkle[4], uNeck, uHead, uTail;
  void spin(inout vec3 p, inout vec3 n, vec3 c, float a){
    float s = sin(a), k = cos(a); vec3 q = p - c;
    p = c + vec3(q.x, q.y * k - q.z * s, q.y * s + q.z * k);
    n = vec3(n.x, n.y * k - n.z * s, n.y * s + n.z * k);
  }
  void bend(inout vec3 p, inout vec3 n){
    int i = int(limb.x + 0.5);
    if (i < 4) {
      spin(p, n, uAnkle[i], aFoot[i] * limb.w);
      spin(p, n, uKnee[i], aKnee[i] * limb.z);
      spin(p, n, uHip[i], aHip[i] * limb.y);
    }
    if (flex.x > 0.0) {
      spin(p, n, uHead, aNeck.z * flex.y);
      spin(p, n, uNeck, aNeck.x * flex.x);
      float a = aNeck.y * flex.x, s = sin(a), k = cos(a); vec2 q = p.xz - uNeck.xz;
      p.xz = uNeck.xz + vec2(q.x * k + q.y * s, q.y * k - q.x * s);
      n.xz = vec2(n.x * k + n.z * s, n.z * k - n.x * s);
    }
    if (flex.z > 0.0) {
      spin(p, n, uTail, max(0.0, aNeck.w) * flex.z);
      p.x += sin(aNeck.w * 2.0) * flex.z * 0.05;
    }
  }`;

/**
 * Every animal of one kind: two instanced meshes (close and far), one draw
 * call each, its pose carried in four numbers-of-four per animal.
 */
export class Herd {
  readonly group = new THREE.Group();
  private readonly near: THREE.InstancedMesh;
  private readonly far: THREE.InstancedMesh;
  private readonly tint = new THREE.Color();

  constructor(readonly kind: BeastKind, capacity: number, private readonly switchAt = 16, shadow = true) {
    const o = anatomy(kind);
    const list = (get: (l: Leg) => V) => [o.fore, o.fore, o.hind, o.hind].map((l, i) => new THREE.Vector3(get(l)[0] * (i % 2 ? -1 : 1), get(l)[1], get(l)[2]));
    const uniforms = {
      uHip: { value: list((l) => l.hip) }, uKnee: { value: list((l) => l.knee) }, uAnkle: { value: list((l) => l.ankle) },
      uNeck: { value: new THREE.Vector3(...o.pivots.neck) }, uHead: { value: new THREE.Vector3(...o.pivots.head) }, uTail: { value: new THREE.Vector3(...o.pivots.tail) },
    };
    const mat = hideMaterial({}, { limbs: true, key: 'beast', uniforms, vertexHead: HEAD_GLSL, bendNormal: 'vec3 bentAt = position; bend(bentAt, objectNormal);', bendPosition: 'transformed = bentAt;' });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = `${HEAD_GLSL}\n${s.vertexShader}`.replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 bentN = vec3(0.0); bend(transformed, bentN);');
    };
    depth.customProgramCacheKey = () => 'beast-depth';
    const make = (close: boolean) => {
      const g = beastGeometry(kind, close);
      for (const name of ['aHip', 'aKnee', 'aFoot', 'aNeck']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.InstancedMesh(g, mat, capacity);
      m.name = `beast-${kind}-${close ? 'near' : 'far'}`;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.customDepthMaterial = depth;
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.setColorAt(0, this.tint.set('#ffffff'));
      m.count = 0;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.near = make(true);
    this.far = make(false);
    this.group.name = `herd-${kind}`;
  }

  begin(): void {
    this.near.count = 0;
    this.far.count = 0;
  }

  /** `tone` varies the coat from one animal to the next (around 1). */
  draw(at: THREE.Matrix4, pose: BeastPose, distance: number, tone = 1): void {
    const m = distance < this.switchAt ? this.near : this.far;
    const i = m.count;
    m.setMatrixAt(i, at);
    m.setColorAt(i, this.tint.setRGB(tone, tone * (0.97 + 0.03 * tone), tone * tone));
    const g = m.geometry;
    for (const [name, q] of [['aHip', pose.hip], ['aKnee', pose.knee], ['aFoot', pose.foot], ['aNeck', pose.neck]] as const) (g.getAttribute(name) as THREE.InstancedBufferAttribute).set(q, i * 4);
    m.count = i + 1;
  }

  end(): void {
    for (const m of [this.near, this.far]) {
      m.visible = m.count > 0;
      if (!m.count) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      for (const name of ['aHip', 'aKnee', 'aFoot', 'aNeck']) m.geometry.getAttribute(name).needsUpdate = true;
    }
  }
}

/** Height of each hoof in the animal's space in a pose (tests): the same chain the shader runs. */
export function hoofPlaces(kind: BeastKind, pose: BeastPose): V[] {
  const o = anatomy(kind);
  return [0, 1, 2, 3].map((i) => {
    const l = i < 2 ? o.fore : o.hind;
    const p = new THREE.Vector3(...l.ankle);
    turnX(p, l.knee, pose.knee[i]);
    turnX(p, l.hip, pose.hip[i]);
    return [p.x * (i % 2 ? -1 : 1), p.y + pose.lift - pose.pitch * p.z - l.ankle[1], p.z];
  });
}
