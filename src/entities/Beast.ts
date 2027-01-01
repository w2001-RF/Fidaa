import * as THREE from 'three';
import { hideMaterial } from '../assets/Hide';
import { Assembly, both, loft, sculpt, settleOn, tube, wrapUv, type Blob, type Paint, type Weigh } from '../assets/Sculpt';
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
  extras: (A: Assembly, w: Weights, near: boolean, on: On) => void;
  /** foot: one horn bell, two cloven toes, the camel's broad pad with its two nails, the hare's furred paw */
  leg: { coat: string; low: string; hoof: string; foot: 'bell' | 'cloven' | 'pad' | 'paw'; /** a modelled point of the hock */ hock?: boolean };
  /** gait by speed: the first whose limit is not reached */
  gaits: [number, Gait][];
  /** length of a stride: at + by × speed */
  stride: [number, number];
  /** neck angle when grazing, and carried at speed */
  graze: number;
  run: number;
};
/** Lays a point on the hide, `lift` metres off it; `out` only pushes out what is under it. */
type On = (p: V, lift?: number, out?: boolean) => V;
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
function equine(o: { h: number; l: number; girth: number; neck: number; up: number; head: number; ear: number; back: string; belly: string; points: string; muzzle: string; cloth: [string, string, string]; bags: boolean; cross?: boolean; mealy?: boolean; dapple?: boolean; barb?: boolean }): Anatomy {
  const { h, l, girth: g } = o;
  const nb: V = [0, h * 0.86, l * 0.92];
  const poll: V = [0, h * 0.86 + o.neck * Math.sin(o.up), l * 0.92 + o.neck * Math.cos(o.up)];
  const s = o.head;
  // the Barb's neck is carried in an arch: its middle stands this far off the straight line
  const arch = o.barb ? 0.062 : 0;
  const mid: V = [0, (nb[1] + poll[1]) / 2 + Math.cos(o.up) * arch, (nb[2] + poll[2]) / 2 - Math.sin(o.up) * arch];
  const muz: V = [0, poll[1] - 0.42 * s, poll[2] + 0.42 * s];
  const at = (t: number, dx = 0, dy = 0, dz = 0): V => [dx, poll[1] + (muz[1] - poll[1]) * t + dy, poll[2] + (muz[2] - poll[2]) * t + dz];
  const eyeAt = at(0.24, 0, 0.006 * s, 0.02 * s);
  const fore: Leg = { hip: [g * 0.52, h * 0.62, l * 0.82], knee: [g * 0.5, h * 0.33, l * 0.84], ankle: [g * 0.5, h * 0.105, l * 0.82], toe: [g * 0.5, 0.035 * h, l * 0.88], r: [g * 0.27, g * 0.155, g * 0.115, g * 0.17] };
  const hind: Leg = { hip: [g * 0.5, h * 0.62, -l * 0.78], knee: [g * 0.48, h * (o.barb ? 0.375 : 0.36), -l * (o.barb ? 1.2 : o.cross ? 1.18 : 1.12)], ankle: [g * 0.48, h * 0.11, -l * (o.barb ? 1.09 : o.cross ? 1.08 : 1.02)], toe: [g * 0.48, 0.035 * h, -l * (o.barb ? 1.01 : o.cross ? 1.0 : 0.94)], r: [g * 0.34, g * 0.17, g * 0.12, g * 0.175] };
  return {
    fore, hind,
    pivots: { neck: [0, h * 0.84, l * 0.8], head: at(0.04), tail: o.barb ? [0, h * 0.865, -l * 1.22] : [0, h * 0.9, -l * 1.2], jaw: at(0.3, 0, -0.06 * s, -0.05 * s) },
    blobs: [
      { a: [0, h * 0.74, l * 0.42], b: [0, h * 0.758, -l * 0.42], ra: g * 1.02, rb: g * 0.92, s: [0.94, 1.02, 1] },
      { a: [0, h * 0.77, -l * 0.82], ra: g * 0.94, k: 0.16, s: [1, 1.02, 1] },
      { a: [0, h * 0.7, l * 0.86], ra: g * 0.82, k: 0.14 },
      { a: [0, h * 0.92, l * 0.55], b: [0, h * 0.9, -l * 0.1], ra: g * 0.3, rb: g * 0.2, k: 0.14 }, // withers
      ...both([
        { a: [g * 0.5, h * 0.76, l * 0.7], b: [g * 0.5, h * 0.47, l * 0.83], ra: g * 0.42, rb: g * 0.17, k: 0.1 }, // shoulder, running down into the forearm
        { a: [g * 0.46, h * 0.78, -l * 0.86], b: [g * 0.5, h * 0.47, -l * 0.95], ra: g * 0.56, rb: g * 0.18, k: 0.11 }, // haunch, running down into the gaskin
      ]),
      ...(o.barb
        ? ([
            { a: nb, b: mid, ra: g * 0.68, rb: g * 0.55, k: 0.13, s: [0.62, 1, 1] },
            { a: mid, b: [0, poll[1] - 0.05 * s, poll[2] - 0.03 * s], ra: g * 0.55, rb: g * 0.37, k: 0.05, s: [0.62, 1, 1] },
            { a: [0, h * 0.48, -l * 0.5], b: [0, h * 0.47, -l * 0.15], ra: g * 0.5, rb: g * 0.3, k: 0.2, cut: true }, // the belly drawn up to the flank
            { a: [0, h * 0.93, l * 0.6], b: [0, h * 0.9, l * 0.25], ra: g * 0.25, rb: g * 0.2, k: 0.1 }, // high withers
            ...both([{ a: [g * 0.55, h * 0.6, -l * 0.58], ra: g * 0.25, k: 0.09 }]), // stifle
          ] as Blob[])
        : [{ a: nb, b: [0, poll[1] - 0.05 * s, poll[2] - 0.03 * s] as V, ra: g * (o.cross ? 0.68 : 0.62), rb: g * (o.cross ? 0.42 : 0.33), k: 0.13, s: [0.62, 1, 1] as V }]),
      // what moves under the hide: blade and forearm muscles, breast, croup, buttock, stifle, point of hip
      ...both([
        { a: [g * 0.56, h * 0.87, l * 0.5], b: [g * 0.68, h * 0.66, l * 0.9], ra: g * 0.17, rb: g * 0.15, k: 0.05 },
        { a: [g * 0.7, h * 0.7, l * 0.6], b: [g * 0.64, h * 0.57, l * 0.74], ra: g * 0.27, rb: g * 0.16, k: 0.045 },
        { a: [g * 0.27, h * 0.67, l * 1.12], ra: g * 0.3, k: 0.045 },
        { a: [g * 0.42, h * 0.91, -l * 0.78], ra: g * 0.44, k: 0.07 },
        { a: [g * 0.48, h * 0.8, -l * 1.14], b: [g * 0.5, h * 0.49, -l * 1.05], ra: g * 0.28, rb: g * 0.1, k: 0.07 },
        { a: [g * 0.6, h * 0.57, -l * 0.7], ra: g * 0.22, k: 0.1 },
        { a: [g * 0.7, h * 0.87, -l * 0.46], ra: g * 0.13, k: 0.07 },
        { a: [g * 1.22, h * 0.83, -l * 0.24], ra: g * 0.36, k: 0.11, cut: true }, // hollow of the flank
        { a: [g * (o.cross ? 0.92 : 0.72), h * 0.9, l * 1.04], b: [g * (o.cross ? 0.8 : 0.6), h * 0.98, l * 1.34], ra: Math.max(0.06, g * 0.22), rb: Math.max(0.055, g * 0.2), k: 0.12, cut: true }, // the neck sets into the shoulder (wider than the sculpting grid, or it breaks into facets)
      ]),
      // head: broad between the eyes, long nasal bone, square muzzle
      { a: at(0.02), b: at(0.42), ra: 0.112 * s, rb: 0.09 * s, k: 0.05, s: [0.84, 1, 1] },
      { a: at(0.36), b: at(0.92), ra: 0.082 * s, rb: 0.061 * s, k: 0.045, s: [0.8, 1, 1] },
      { a: at(0.96, 0, -0.004 * s), ra: 0.064 * s, k: 0.035, s: [0.96, 0.95, 1] },
      ...(o.barb ? [{ a: at(0.34, 0, 0.034 * s, 0.034 * s), b: at(0.72, 0, 0.022 * s, 0.022 * s), ra: 0.05 * s, rb: 0.038 * s, k: 0.05, s: [0.85, 1, 1] as V }] : []), // the Barb's rounded nose
      { a: at(0.2, 0, -0.08 * s, -0.062 * s), b: at(0.52, 0, -0.03 * s, -0.035 * s), ra: 0.1 * s, rb: 0.055 * s, k: 0.05, s: [0.62, 1, 1] }, // jowl and the bar of the jaw
      { a: at(0.95, 0, -0.045 * s, -0.022 * s), ra: 0.034 * s, k: 0.02 }, // chin
      ...both([
        { a: at(0.21, 0.062 * s, 0.022 * s, 0.018 * s), ra: 0.027 * s, k: 0.045 }, // brow over the eye
        { a: at(0.3, 0.07 * s, -0.01 * s), b: at(0.6, 0.055 * s, 0.002 * s), ra: 0.016 * s, rb: 0.01 * s, k: 0.022 }, // crest of the cheekbone
        { a: at(0.24, 0.098 * s, 0.004 * s, 0.018 * s), ra: 0.024 * s, k: 0.014, cut: true }, // socket
        { a: at(0.97, 0.036 * s, 0.03 * s, 0.034 * s), ra: 0.026 * s, k: 0.016 }, // wing of the nostril
        { a: at(1, 0.036 * s, 0.03 * s, 0.056 * s), ra: 0.015 * s, k: 0.012, cut: true }, // nostril
      ]),
    ],
    head: o.barb ? [32, 99] : [27, 99], // where the head begins among the blobs
    cell: [0.04, 0.1],
    paint: coat(o.back, o.belly, h * 0.74, h * 0.52, (p, c) => {
      const t = ((p.y - poll[1]) * (muz[1] - poll[1]) + (p.z - poll[2]) * (muz[2] - poll[2])) / ((muz[1] - poll[1]) ** 2 + (muz[2] - poll[2]) ** 2);
      const onHead = p.z > poll[2] - 0.03 && p.y > muz[1] - 0.2;
      if (onHead) mixIn(c, o.muzzle, step(0.72, 0.98, t));
      if (o.mealy && onHead) mixIn(c, o.belly, 0.85 * Math.exp(-((Math.hypot(p.y - eyeAt[1], p.z - eyeAt[2]) / (0.05 * s)) ** 2)) * step(0.03, 0.06, Math.abs(p.x)));
      if (o.cross) mixIn(c, o.points, 0.8 * step(0.035, 0.015, Math.abs(p.x)) * step(h * 0.8, h * 0.9, p.y) + 0.75 * step(0.035, 0.012, Math.abs(p.z - l * 0.62)) * step(h * 0.72, h * 0.8, p.y));
      if (o.dapple) c.multiplyScalar(1 + (0.34 * step(-0.1, 0.75, Math.sin(p.z * 37 + Math.sin(p.y * 13) * 0.9) * Math.sin(p.y * 39 + Math.sin(p.z * 11) * 0.9)) - 0.13) * step(h * 0.5, h * 0.64, p.y) * step(l * 1.05, l * 0.5, Math.abs(p.z + l * 0.25) * 0.75));
    }),
    extras: (A, w, near, on) => {
      for (const sgn of [1, -1]) {
        // ears: cupped leaves, pricked forward
        const e = at(-0.06, sgn * 0.05 * s, 0.075 * s, -0.01);
        const L = o.ear;
        A.add(leaf([e, [e[0] + sgn * L * 0.12, e[1] + L * 0.45, e[2] - L * 0.05], [e[0] + sgn * L * 0.14, e[1] + L * 0.8, e[2]], [e[0] + sgn * L * 0.1, e[1] + L, e[2] + L * 0.06]], [[L * 0.07 + 0.012, 0.014], [L * 0.12 + 0.012, 0.014], [L * 0.075 + 0.006, 0.01], [0.004, 0.004]], near), 'hair', (p, c, n) => {
          const up = (p.y - e[1]) / L;
          if (!o.cross) c.set(n.z > 0.35 ? '#5a4a44' : up > 0.8 ? o.points : o.back);
          else {
            // pale wool inside, a dark rim and tip
            c.set(o.back);
            if (n.z > 0.2) mixIn(c, '#b39d88', 0.6 * step(0.2, 0.7, n.z));
            mixIn(c, o.points, Math.max(step(0.72, 0.92, up), 0.7 * step(0.75, 0.98, Math.abs(n.x))));
          }
        }, w.ear);
        if (near && o.cross) for (let k = 0; k < 5; k += 1) {
          const x = e[0] + sgn * L * (0.03 + 0.03 * k);
          A.add(tube([[x, e[1] + L * (0.06 + 0.02 * (k % 2)), e[2] + 0.01], [x, e[1] + L * (0.2 + 0.05 * (k % 3)), e[2] + 0.006], [x - sgn * 0.006, e[1] + L * (0.32 + 0.05 * (k % 3)), e[2] - 0.002]], [[0.004, 0.003], [0.004, 0.003], [0.001, 0.001]], 4, false), 'hair', '#d3c6b4', w.ear);
        }
        eye(A, w, at(0.24, sgn * 0.081 * s, 0.006 * s, 0.02 * s), 0.021 * s, near);
        if (near && sgn > 0) mouth(A, w, on, [at(1.07, 0.004 * s, -0.012 * s), at(1.0, 0.036 * s, -0.026 * s, -0.01 * s), at(0.9, 0.046 * s, -0.024 * s, -0.02 * s), at(0.78, 0.05 * s, -0.02 * s, -0.026 * s)], 0.0045 * s, at(0.985, 0.044 * s, 0.03 * s, 0.045 * s), 0.0135 * s, 0.75);
        // halter
        if (near) A.add(strap(on, [at(0.0, sgn * 0.085 * s, 0.02 * s), at(0.25, sgn * 0.1 * s, -0.05 * s, -0.045 * s), at(0.56, sgn * 0.08 * s, -0.01 * s, -0.01 * s)], 0.007), 'leather', '#5a2f1c', w.head);
      }
      if (near) A.add(band(on, at(0.56), muz, poll, 0.09 * s, 0.008), 'leather', '#5a2f1c', w.head);
      // crest of the neck; donkey and mule carry a short upright mane on it, the horse's falls (HairSim)
      if (near) {
        const up: V = [0, Math.cos(o.up), -Math.sin(o.up)];
        const crest = (t: number, lift: number): V => on([0, nb[1] + (poll[1] - nb[1]) * t + up[1] * g, nb[2] + (poll[2] - nb[2]) * t + up[2] * g], lift);
        A.add(tube((o.barb ? [0.34, 0.48, 0.64, 0.8, 0.95] : [0.2, 0.4, 0.6, 0.8, 0.95]).map((t, i) => crest(t, i % 4 ? -0.008 : -0.014)), [0.008, 0.022, 0.024, 0.022, 0.01], 6), 'hair', o.points, w.neck);
        if (o.bags) for (let i = 0; i < 58; i += 1) {
          const t = 0.12 + (i / 57) * 0.9;
          const tall = (0.034 + 0.026 * Math.sin(t * 2.6)) * (0.86 + 0.18 * Math.abs(Math.sin(i * 5.3))) * (h / 1.2);
          const x = 0.009 * Math.sin(i * 2.9);
          const [a, b, c] = [-0.01, tall * 0.6, tall].map((q) => crest(t, q));
          A.add(tube([[x, a[1], a[2]], [x * 1.6, b[1], b[2] - 0.004], [x * 2.2, c[1], c[2] - 0.016 - 0.008 * Math.sin(i * 1.7)]], [[0.008, 0.017], [0.008, 0.017], [0.003, 0.008]], 4, false), 'hair', i % 4 ? o.points : o.back, w.neck);
        }
      }
      tack(A, w, near, on, { y: h * 0.745, r: g * 1.05, half: 0.33, z: 0, colors: o.cloth, bags: o.bags, seat: h * 0.745 + g * 1.05 });
      // the donkey's tail is a cow's: a long thin dock, and a tuft only at its end (HairSim)
      if (o.cross) A.add(tube([[0, 0.01, 0.03], [0, -0.015, -0.03], [0, -0.1, -0.08], [0, -0.22, -0.1], [0, -0.35, -0.095], [0, -0.43, -0.09]].map(([x, y, z]) => [x, h * 0.9 + y, -l * 1.2 + z] as V), [0.024, 0.026, 0.021, 0.016, 0.013, 0.006], near ? 8 : 4), 'hair', (p, c) => c.set(o.back).lerp(dark.set(o.points), step(h * 0.9 - 0.2, h * 0.9 - 0.38, p.y)), w.tail);
      if (o.barb && near) dock(A, w, [0, h * 0.865, -l * 1.22], o.points);
      // reins from the halter to the withers
      if (near) for (const sgn of [1, -1]) A.add(tube([on(at(0.58, sgn * 0.08 * s, -0.03), 0.006), ...[0.25, 0.5, 0.75, 1].map((t) => on([sgn * g * (0.5 - 0.2 * t), nb[1] + 0.14 - 0.02 * t, nb[2] + 0.2 - (nb[2] - 0.02) * t], 0.008))], [0.006, 0.006, 0.006, 0.006, 0.006], 5), 'leather', '#4a2818', w.neck);
    },
    leg: { coat: o.back, low: o.cross ? '#857b71' : o.points, hoof: '#2c2621', foot: 'bell', hock: o.barb || o.cross },
    gaits: [[2.4, 'walk'], [5.2, 'trot'], [99, 'gallop']],
    stride: [h * 0.95, 0.24],
    graze: 1.05,
    run: 0.28,
  };
}

/** Fresh normals for a shape whose points were moved, the same on both sides of its seam; triangles squeezed flat are dropped. */
function relight(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position');
  const ix = g.index!;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const keep: number[] = [];
  for (let t = 0; t < ix.count; t += 3) {
    const v = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
    a.fromBufferAttribute(p, v[0]);
    if (b.fromBufferAttribute(p, v[1]).sub(a).cross(c.fromBufferAttribute(p, v[2]).sub(a)).length() > 1e-9) keep.push(...v);
  }
  g.setIndex(keep);
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  for (let i = 0; i < p.count; i += 1) {
    const k = key(i);
    if (!sum.has(k)) sum.set(k, new THREE.Vector3());
    sum.get(k)!.add(a.fromBufferAttribute(n, i));
  }
  for (let i = 0; i < p.count; i += 1) n.setXYZ(i, ...a.copy(sum.get(key(i))!).normalize().toArray());
}

/** An ear: a leaf with a round outline, through a few given widths. */
function leaf(pts: V[], r: [number, number][], near: boolean): THREE.BufferGeometry {
  if (!near) return tube(pts, r, 5);
  const n = 9;
  const line = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const wide = new THREE.CatmullRomCurve3(r.map(([a, b]) => new THREE.Vector3(a, b, 0)));
  const at = Array.from({ length: n }, (_, i) => i / (n - 1));
  return tube(at.map((t) => line.getPoint(t).toArray() as V), at.map((t) => { const q = wide.getPoint(t); return [Math.max(q.x, 0.003), Math.max(q.y, 0.003)]; }), 8);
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
  for (const t of [-0.5, -0.1, 0.3]) A.add(tube([[at[0] + s * r * 0.85, at[1] + r * 0.85, at[2] + t * r], [at[0] + s * r * 1.35, at[1] + r * 0.72, at[2] + t * r * 1.15]], [r * 0.07, r * 0.02], 3, false), 'hair', '#120c08', w.head);
}

/** The parting of the lips from under the nose back along the jaw, and the dark pits of the nostrils. */
function mouth(A: Assembly, w: Weights, on: On, lips: V[], thick: number, nostril: V, nr: number, sunk = 0.25): void {
  lips = lips.map((p) => on(p, -thick * 0.35));
  nostril = on(nostril, -nr * sunk);
  for (const s of [1, -1]) {
    A.add(tube(lips.map((p) => [p[0] * s, p[1], p[2]] as V), lips.map((_p, i) => thick * (i === lips.length - 1 ? 0.4 : 1)), 5), 'hair', '#1d1411', w.head);
    A.add(new THREE.SphereGeometry(nr, 9, 7).scale(0.55, 1.15, 0.8), 'wet', '#0d0807', w.head, new THREE.Matrix4().setPosition(nostril[0] * s, nostril[1], nostril[2]));
  }
}

/** A strap following the hide through a few points. */
function strap(on: On, pts: V[], thick: number): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))).getPoints(7).map((p) => on([p.x, p.y, p.z], thick * 0.5));
  return tube(line, line.map(() => thick), 5);
}

/** A band round the nose at `at`, square to the line from `a` to `b`, lying on the hide. */
function band(on: On, at: V, a: V, b: V, r: number, thick: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3(...a).sub(new THREE.Vector3(...b)).normalize();
  const up = new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), dir).normalize();
  const pts: V[] = Array.from({ length: 15 }, (_, i) => {
    const t = (i / 14) * Math.PI * 2;
    return on([at[0] + Math.sin(t) * r, at[1] + up.y * Math.cos(t) * r, at[2] + up.z * Math.cos(t) * r], thick * 0.5);
  });
  return tube(pts, pts.map(() => thick), 5, false);
}

/** Woven blanket with stripes and tassels, a packsaddle, a girth, and panniers for the working beasts. */
function tack(A: Assembly, w: Weights, near: boolean, on: On, o: { y: number; r: number; half: number; z: number; colors: [string, string, string]; bags: boolean; seat: number }): void {
  const n = near ? 16 : 7;
  const sheet = (z0: number, z1: number, reach: number, lift: number, paint: Paint) => {
    // close by, a row on either side of every change of colour keeps the stripes sharp
    const edge = [1, 0.865, 0.855, 0.705, 0.695, 0.4, 0.39, 0.33, 0.32, 0.12];
    const at = near && z1 - z0 > o.half * 1.9 ? [...edge.map((k) => -k), ...edge.slice().reverse()] : Array.from({ length: near ? 7 : 4 }, (_, j) => -1 + (2 * j) / (near ? 6 : 3));
    const rows = at.length - 1;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= rows; j += 1) {
      const z = (z0 + z1) / 2 + (at[j] * (z1 - z0)) / 2;
      for (let i = 0; i <= n; i += 1) {
        const a = -reach + (2 * reach * i) / n;
        // past the widest point the cloth hangs straight
        const k = Math.min(Math.abs(a), Math.PI / 2);
        const hangs = Math.max(0, Math.abs(a) - Math.PI / 2) * o.r;
        const fold = near ? 0.008 * Math.sin(z * 42 + a * 3) * Math.min(1, Math.abs(a)) : 0;
        const r = o.r + lift + fold;
        // never under the hide: withers and croup lift it
        const q = on([Math.sign(a) * Math.sin(k) * r * 0.95, o.y + Math.cos(k) * r * 1.02 - hangs, z], lift * 0.6, true);
        position.push(q[0], q[1], z);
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
    c.set(k > 0.86 ? c1 : k > 0.7 ? c2 : k > 0.325 && k < 0.395 ? c1 : c0);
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
      const rows = near ? 11 : 4;
      const down = Array.from({ length: rows }, (_, i) => i / (rows - 1));
      // plaited in rows, slumping outward, tied in at the foot
      A.add(tube(down.map((t) => [x + s * 0.03 * Math.sin(t * Math.PI), o.y + 0.13 - 0.38 * t, o.z - 0.04] as V), down.map((t) => { const r = 1 - 0.42 * t ** 4 + 0.05 * Math.sin(t * Math.PI); return [0.108 * r, 0.222 * r] as [number, number]; }), near ? 14 : 7, 'end', new THREE.Vector3(0, 0, 1)), 'wool', (p, c) => c.set(Math.round(((o.y + 0.13 - p.y) / 0.38) * (rows - 1)) % 2 ? '#a5844c' : '#c2a266'), w.rigid);
      // a plaited rim, and the straw it is filled with
      const rim = Array.from({ length: near ? 15 : 8 }, (_, i) => (i / (near ? 14 : 7)) * Math.PI * 2);
      if (near) A.add(tube(rim.map((a) => [x + Math.cos(a) * 0.108, o.y + 0.132, o.z - 0.04 + Math.sin(a) * 0.222] as V), rim.map(() => 0.013), 5, false, new THREE.Vector3(0, 1, 0)), 'wool', '#8e6f3c', w.rigid);
      A.add(new THREE.SphereGeometry(1, near ? 12 : 7, near ? 6 : 4), 'hair', (p, c) => c.set('#d3b56c').multiplyScalar(0.72 + 0.36 * Math.abs(Math.sin(p.z * 90 + p.x * 70))), w.rigid, new THREE.Matrix4().makeScale(0.103, 0.055, 0.215).setPosition(x, o.y + 0.118, o.z - 0.04));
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
  horse: () => equine({ h: 1.56, l: 0.6, girth: 0.33, neck: 0.72, up: 0.92, head: 1.05, ear: 0.14, back: '#7b7d80', belly: '#a5a6a6', points: '#2b2826', muzzle: '#4a4644', cloth: ['#7a1717', '#d2a648', '#1f3a2c'], bags: false, dapple: true, barb: true }),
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
        { a: [0, 1.47, 0.42], b: [0, 1.58, -0.44], ra: 0.4, rb: 0.3, s: [0.84, 1.02, 1] },
        { a: [0, 1.52, -0.68], ra: 0.27, k: 0.2 },
        { a: [0, 1.4, 0.68], ra: 0.3, k: 0.16, s: [0.86, 1, 1] },
        { a: [0, 1.8, -0.12], b: [0, 2.0, -0.17], ra: 0.36, rb: 0.17, k: 0.24, s: [0.76, 1, 1.2] }, // the hump
        ...both([
          { a: [0.17, 1.5, 0.56], b: [0.18, 1.02, 0.63], ra: 0.17, rb: 0.07, k: 0.1 },
          { a: [0.15, 1.5, -0.66], b: [0.175, 0.98, -0.7], ra: 0.19, rb: 0.072, k: 0.1 },
        ]),
        { a: [0, 1.08, 0.58], ra: 0.095, k: 0.05, s: [1.1, 0.75, 1.25] }, // chest pad
        ...both([
          { a: [0.2, 1.68, 0.46], b: [0.25, 1.36, 0.7], ra: 0.075, rb: 0.065, k: 0.045 }, // blade
          { a: [0.25, 1.42, 0.5], b: [0.22, 1.17, 0.58], ra: 0.085, rb: 0.055, k: 0.04 }, // triceps
          { a: [0.16, 1.7, -0.66], ra: 0.12, k: 0.07 }, // croup
          { a: [0.24, 1.32, -0.56], ra: 0.085, k: 0.055 }, // stifle
          { a: [0.17, 1.46, -0.88], b: [0.18, 1.14, -0.82], ra: 0.08, rb: 0.04, k: 0.06 }, // buttock
          { a: [0.41, 1.42, -0.4], ra: 0.13, k: 0.1, cut: true }, // tucked flank
        ]),
        // the neck dips from the chest and climbs to the head
        { a: [0, 1.5, 0.76], b: [0, 1.45, 0.98], ra: 0.25, rb: 0.2, k: 0.16, s: [0.74, 1, 1] },
        { a: [0, 1.45, 0.98], b: [0, 1.5, 1.2], ra: 0.2, rb: 0.168, k: 0.16, s: [0.74, 1, 1] },
        { a: [0, 1.5, 1.2], b: [0, 1.66, 1.38], ra: 0.168, rb: 0.14, k: 0.15, s: [0.78, 1, 1] },
        { a: [0, 1.66, 1.38], b: [0, 1.92, 1.5], ra: 0.14, rb: 0.113, k: 0.14, s: [0.82, 1, 1] },
        { a: [0, 1.92, 1.5], b: [0, 2.3, 1.58], ra: 0.113, rb: 0.092, k: 0.12, s: [0.88, 1, 1] },
        { a: at(0.03, 0, 0.012), b: at(0.38), ra: 0.11, rb: 0.088, k: 0.06, s: [0.86, 1, 1] },
        { a: at(0.4, 0, -0.01), b: at(0.93, 0, 0.004), ra: 0.072, rb: 0.064, k: 0.05, s: [0.84, 1, 1] },
        { a: at(0.66, 0, 0.03, 0.01), b: at(0.88, 0, 0.022, 0.008), ra: 0.042, rb: 0.036, k: 0.04, s: [0.8, 1, 1] }, // rounded nose
        { a: at(0.22, 0, -0.07, -0.03), b: at(0.5, 0, -0.045, -0.01), ra: 0.062, rb: 0.04, k: 0.05, s: [0.7, 1, 1] }, // jaw
        { a: at(1, 0, -0.045, 0.0), ra: 0.05, k: 0.03, s: [0.9, 1, 1] }, // hanging lip
        { a: at(1.05, 0, 0.012, 0.012), ra: 0.045, k: 0.025, s: [1.05, 1, 0.8] },
        ...both([{ a: at(0.17, 0.07, 0.066), b: at(0.3, 0.072, 0.05), ra: 0.034, rb: 0.024, k: 0.025 }, { a: at(0.24, 0.103, 0.028), ra: 0.024, k: 0.014, cut: true }, { a: at(0.3, 0.07, -0.02), b: at(0.55, 0.062, -0.01), ra: 0.016, rb: 0.01, k: 0.02 }, { a: at(1.02, 0.032, 0.02, 0.045), ra: 0.012, k: 0.01, cut: true }]),
      ],
      head: [26, 99],
      cell: [0.046, 0.115],
      paint: coat('#b98b58', '#dcc096', 1.55, 1.16, (p, c) => {
        // woolly crown of the hump, throat and shoulders
        mixIn(c, '#8a6238', 0.75 * step(1.84, 2.02, p.y) * step(0.6, 0.2, Math.abs(p.z + 0.14)) + 0.55 * step(0.05, 0.12, 1.75 - p.y - (p.z - 1.44) * 0) * step(1.02, 1.12, p.z) * step(1.5, 1.4, p.y));
        mixIn(c, '#a98a66', step(1.98, 2.1, p.z) * 0.6);
        // darker wool under the neck, on the shoulders and the crown of the head; the bare callus of the breast
        const under = 1.47 + 0.9 * step(1.22, 1.56, p.z) * (p.z > 1.22 ? 1 : 0);
        mixIn(c, '#7d5732', 0.55 * step(0.03, -0.1, p.y - under) * step(0.95, 1.15, p.z) * step(1.72, 1.6, p.z));
        mixIn(c, '#8f683e', 0.45 * Math.exp(-(((p.y - 1.5) / 0.16) ** 2) - ((p.z - 0.52) / 0.17) ** 2) + 0.5 * Math.exp(-(((p.z - 1.58) / 0.08) ** 2)) * step(2.38, 2.45, p.y));
        mixIn(c, '#5f4733', 0.8 * step(1.1, 1.05, p.y) * step(0.2, 0.14, Math.abs(p.z - 0.58)) * step(0.13, 0.08, Math.abs(p.x)));
      }),
      extras: (A, w, near, on) => {
        if (near) mouth(A, w, on, [at(1.13, 0.004, -0.012), at(1.04, 0.04, -0.018, 0.004), at(0.9, 0.056, -0.022), at(0.74, 0.06, -0.018, -0.006)], 0.005, at(1.08, 0.036, 0.03, 0.022), 0.0125);
        for (const s of [1, -1]) {
          const e = at(-0.05, s * 0.068, 0.075);
          A.add(leaf([e, [e[0] + s * 0.03, e[1] + 0.042, e[2] - 0.025], [e[0] + s * 0.05, e[1] + 0.078, e[2] - 0.035]], [[0.018, 0.013], [0.027, 0.013], [0.008, 0.007]], near), 'hair', (_p, c, n) => c.set(n.z > 0.35 ? '#b0936a' : '#a07a4c'), w.ear);
          eye(A, w, at(0.24, s * 0.083, 0.03), 0.024, near);
          // rope halter
          if (near) A.add(strap(on, [at(0.0, s * 0.09, 0.02), at(0.25, s * 0.09, -0.05), at(0.56, s * 0.07, -0.01)], 0.009), 'wool', '#8a2f26', w.head);
        }
        if (near) A.add(band(on, at(0.56), muz, poll, 0.085, 0.01), 'wool', '#8a2f26', w.head);
        if (near) {
          // the beard under the neck, from the throat to the breast, and the woolly crown: locks laid on the hide
          const line = new THREE.CatmullRomCurve3([[1.47, 0.84], [1.45, 0.98], [1.5, 1.2], [1.66, 1.38], [1.92, 1.5], [2.2, 1.56]].map(([y, z]) => new THREE.Vector3(0, y, z)));
          const thick = [0.235, 0.2, 0.168, 0.14, 0.113, 0.098]; // the neck's radius at those points
          const wool = (p: V, dir: V, len: number, wide: number, i: number, w0: Weigh, pale = 0) => {
            const q = p;
            const sway = 0.012 * Math.sin(i * 2.3);
            A.add(tube([q, [q[0] + dir[0] * len * 0.5 + sway * 0.4, q[1] + dir[1] * len * 0.5, q[2] + dir[2] * len * 0.5], [q[0] + dir[0] * len * 0.8 + sway, q[1] + dir[1] * len - 0.01, q[2] + dir[2] * len * 0.7]], [[wide, wide * 0.55], [wide * 0.85, wide * 0.45], [wide * 0.15, wide * 0.1]], 5, false), 'hair', (_p, c) => c.set('#7a5531').lerp(new THREE.Color('#ad8152'), pale).multiplyScalar(0.92 + 0.16 * Math.abs(Math.sin(i * 7.7))), w0);
          };
          let i = 0;
          for (let r = 0; r < 34; r += 1) {
            const t = (r / 33) * 0.66; // above, the coat lies short
            const f = Math.min(t * 5, 4.999);
            const deep = thick[Math.floor(f)] + (thick[Math.floor(f) + 1] - thick[Math.floor(f)]) * (f % 1) - 0.014;
            const c = line.getPoint(t);
            const along = line.getTangent(t);
            // out of the throat side: square to the neck, down and forward
            const ny = -along.z;
            const nz = along.y;
            for (const u of [-1, 0, 1]) {
              const a = u * 0.55 + 0.2 * Math.sin(i * 1.9);
              const out: V = [Math.sin(a), ny * Math.cos(a), nz * Math.cos(a)];
              const len = (0.035 + 0.085 * Math.sin(Math.PI * (t / 0.66) ** 0.7) + 0.018 * Math.sin(i * 3.1)) * (u ? 0.8 : 1);
              wool([out[0] * deep * 0.78, c.y + out[1] * deep, c.z + out[2] * deep], [out[0] * 0.2, -0.95, out[2] * 0.16], len, 0.021, i, w.neck, step(0.35, 0.8, t));
              i += 1;
            }
          }
          for (let k = 0; k < 20; k += 1) {
            const x = ((k % 5) - 2) * 0.017 + 0.006 * Math.sin(k * 2.7);
            wool(on([x, 2.6, 1.645 - Math.floor(k / 5) * 0.024], -0.01), [x * 7, 0.16, -0.9], 0.05 + 0.012 * Math.sin(k * 1.7), 0.015, k, w.head, 0.45);
          }
        }
        // the dock of the tail, its tuft of hair hanging from it
        A.add(tube([[0, 1.66, -0.88], [0, 1.58, -0.965], [0, 1.4, -0.985], [0, 1.18, -0.975], [0, 1.02, -0.97]], [0.032, 0.026, 0.017, 0.022, 0.004], near ? 7 : 4), 'hair', (p, c) => c.set(p.y < 1.25 ? '#7a5630' : '#b98e5c'), w.tail);
        // the nomad's saddle: blankets round the hump, a ring of padding, saddlebags with long fringes
        const pad: V[] = Array.from({ length: near ? 33 : 9 }, (_, i) => {
          const a = (i / (near ? 32 : 8)) * Math.PI * 2;
          return [Math.sin(a) * 0.3, 1.9 - Math.abs(Math.sin(a)) * 0.05, -0.14 + Math.cos(a) * 0.4];
        });
        A.add(tube(pad, pad.map(() => [0.05, 0.065]), near ? 8 : 5, false, new THREE.Vector3(0, 1, 0)), 'wool', (p, c) => c.set(Math.sin(Math.atan2(p.x, p.z + 0.14) * 8) > 0 ? '#a83224' : '#d9a441'), w.rigid);
        // and the blanket thrown over its top, down to the padding
        const cover = loft([[2.215, 0.02, 0.03], [2.2, 0.1, 0.13], [2.16, 0.16, 0.21], [2.122, 0.19, 0.245], [2.118, 0.192, 0.247], [2.075, 0.215, 0.28], [2.071, 0.217, 0.282], [1.99, 0.25, 0.33], [1.986, 0.252, 0.332], [1.965, 0.26, 0.345], [1.961, 0.261, 0.346], [1.9, 0.285, 0.38]].map(([y, rx, rz]) => ({ y, rx, rz, z: -0.16 })), near ? 20 : 9, { fold: (a, t) => 0.008 * t * Math.sin(a * 9) });
        const lay = cover.getAttribute('position');
        for (let i = 0; i < lay.count; i += 1) lay.setXYZ(i, ...on([lay.getX(i), lay.getY(i), lay.getZ(i)], 0.012, true));
        relight(cover);
        A.add(cover, 'wool', (p, c) => c.set(p.y > 2.12 ? '#7a2a20' : p.y > 2.073 ? '#d9a441' : p.y > 1.988 || p.y < 1.963 ? '#8e2f23' : '#e3cf9c'), w.rigid);
        // a row of threads either side of every stripe
        const folds = [1.88, ...Array.from({ length: 9 }, (_, i) => 1.8625 - i * 0.0625).flatMap((y) => [y + 0.002, y - 0.002]).slice(0, -1), 1.355];
        for (const s of [1, -1]) {
          const x = s * 0.37;
          A.add(tube(near ? folds.map((y) => [s * (0.375 - 0.3 * (y - 1.355) ** 2), y, -0.14] as V) : [[s * 0.29, 1.88, -0.14], [x, 1.78, -0.14], [x, 1.6, -0.14], [x, 1.42, -0.14], [x, 1.36, -0.14]], near ? folds.map((y) => [0.014 + 0.042 * Math.sin(clamp((1.88 - y) / 0.52, 0, 1) * Math.PI) ** 0.6, 0.265] as [number, number]) : [[0.02, 0.26], [0.035, 0.27], [0.055, 0.27], [0.05, 0.27], [0.015, 0.26]], near ? 10 : 6, true, new THREE.Vector3(0, 0, 1)), 'wool', (p, c) => {
            // the stripe follows the cloth, not the level: a fold leans out from the hump
            const q = p.y - 1.355;
            const k = Math.floor((p.y - 0.6 * q * (Math.abs(p.x) - 0.375 + 0.3 * q * q) - 1.3) * 16);
            c.set(k % 4 === 0 ? '#e3cf9c' : k % 4 === 2 ? '#1f3d5a' : '#a83224');
          }, w.rigid);
          if (near) for (let k = 0; k < 11; k += 1) A.add(new THREE.ConeGeometry(0.012, 0.16, 5).rotateX(Math.PI), 'wool', k % 2 ? '#a83224' : '#d9a441', w.rigid, new THREE.Matrix4().setPosition(x, 1.29, -0.38 + k * 0.048));
        }
        const girth: V[] = Array.from({ length: near ? 17 : 9 }, (_, i) => {
          const a = (i / (near ? 16 : 8)) * Math.PI * 2;
          return on([Math.sin(a) * 0.3, 1.5 + Math.cos(a) * 0.36, 0.24], 0.012, true);
        });
        A.add(tube(girth, girth.map(() => [0.01, 0.03]), near ? 5 : 4, false), 'wool', '#6a4a2c', w.rigid);
      },
      leg: { coat: '#bd9462', low: '#c9a878', hoof: '#4e4034', foot: 'pad' },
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
        { a: [0, 0.645, 0.16], b: [0, 0.69, -0.18], ra: 0.136, rb: 0.096, s: [0.8, 1.05, 1] },
        { a: [0, 0.685, -0.28], ra: 0.108, k: 0.09, s: [0.95, 1, 1] },
        { a: [0, 0.65, 0.28], ra: 0.09, k: 0.07 },
        ...both([
          { a: [0.06, 0.66, 0.22], b: [0.07, 0.44, 0.236], ra: 0.058, rb: 0.027, k: 0.045 },
          { a: [0.055, 0.67, -0.28], b: [0.07, 0.43, -0.325], ra: 0.082, rb: 0.033, k: 0.055 },
          { a: [0.07, 0.735, 0.16], b: [0.088, 0.61, 0.265], ra: 0.022, rb: 0.022, k: 0.018 }, // blade
          { a: [0.09, 0.62, 0.18], b: [0.082, 0.54, 0.215], ra: 0.032, rb: 0.021, k: 0.016 }, // triceps
          { a: [0.05, 0.745, -0.27], ra: 0.05, k: 0.028 }, // croup
          { a: [0.074, 0.575, -0.225], ra: 0.034, k: 0.045 }, // stifle
          { a: [0.066, 0.66, -0.375], b: [0.07, 0.52, -0.35], ra: 0.035, rb: 0.022, k: 0.018 }, // buttock
          { a: [0.135, 0.63, -0.13], ra: 0.05, k: 0.035, cut: true }, // tucked flank
        ]),
        { a: [0, 0.72, 0.3], b: [0, 1.01, 0.42], ra: 0.072, rb: 0.044, k: 0.06, s: [0.8, 1, 1] },
        { a: at(0), b: at(0.4), ra: 0.052, rb: 0.042, k: 0.03, s: [0.88, 1, 1] },
        { a: at(0.4), b: at(1), ra: 0.036, rb: 0.024, k: 0.025, s: [0.9, 1, 1] },
        ...both([{ a: at(0.19, 0.037, 0.017), ra: 0.016, k: 0.01 }, { a: at(0.24, 0.053, 0.006), ra: 0.012, k: 0.006, cut: true }, { a: at(0.96, 0.012, 0.006, 0.006), ra: 0.011, k: 0.006 }]),
      ],
      head: [22, 99],
      cell: [0.019, 0.045],
      // dorcas: sandy, a dark band along the flank, white belly and rump, face stripes
      paint: coat('#c4925a', '#f4eee2', 0.62, 0.585, (p, c, n) => {
        if (p.y < 0.8 && p.z < 0.33) mixIn(c, '#6b432a', Math.exp(-(((p.y - 0.618) / 0.017) ** 2)) * step(-0.24, -0.16, p.z) * step(0.26, 0.18, p.z) * step(0.05, 0.08, Math.abs(p.x)));
        // the outer side of thigh and forearm is sandy down to the knee
        if (p.y < 0.66 && (p.z < -0.19 || (p.z > 0.15 && p.z < 0.33))) mixIn(c, '#c4925a', step(0.15, 0.6, Math.abs(n.x)) * step(0.05, 0.075, Math.abs(p.x)) * step(-0.19, -0.23, p.z > 0 ? -0.15 - p.z * 0.5 : p.z));
        if (p.z < -0.35) mixIn(c, '#f6f1e6', step(0.075, 0.05, Math.abs(p.x)) * step(0.77, 0.73, p.y));
        if (p.z > 0.44) {
          const t = (p.z - 0.44) / 0.18;
          mixIn(c, '#f4ecdc', 0.9 * Math.exp(-(((Math.abs(p.x) - 0.026) / 0.009) ** 2)) * step(0.05, 0.25, t));
          mixIn(c, '#5a3a26', 0.85 * step(0.012, 0.006, Math.abs(Math.abs(p.x) - 0.036)) * step(0.15, 0.3, t) * step(0.95, 0.8, t));
          mixIn(c, '#2a1c14', step(0.92, 1.02, t));
        }
      }),
      extras: (A, w, near, on) => {
        if (near) mouth(A, w, on, [at(1.13, 0.002, -0.006), at(1.0, 0.019, -0.009), at(0.84, 0.024, -0.01, -0.002)], 0.002, at(1.07, 0.0135, 0.007, 0.006), 0.0052);
        for (const s of [1, -1]) {
          const e = at(-0.05, s * 0.036, 0.03, -0.01);
          A.add(leaf([e, [e[0] + s * 0.035, e[1] + 0.05, e[2] - 0.012], [e[0] + s * 0.06, e[1] + 0.1, e[2] - 0.012], [e[0] + s * 0.07, e[1] + 0.13, e[2] - 0.006]], [[0.015, 0.008], [0.025, 0.009], [0.018, 0.007], [0.003, 0.003]], near), 'hair', (_p, c, n) => c.set(n.z > 0.3 ? '#efe2d0' : '#c4925a'), w.ear);
          eye(A, w, at(0.24, s * 0.042, 0.006), 0.0125, near);
          // lyre horns, ringed
          const h0 = at(-0.02, s * 0.02, 0.042, -0.004);
          const pts: V[] = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.85, 1].map((t) => [h0[0] + s * (0.012 + 0.05 * Math.sin(t * 2.6)), h0[1] + t * 0.24, h0[2] - 0.085 * Math.sin(t * 2.2) + 0.03 * t * t]);
          const dense: V[] = near ? pts.flatMap((p, i) => (i < pts.length - 1 ? [p, p.map((v, k) => (v + pts[i + 1][k]) / 2) as V] : [p])) : pts;
          A.add(tube(dense, dense.map((_p, i) => (0.0125 * (1 - (i / (dense.length - 1)) * 0.75) + (i % 2 && i < dense.length * 0.75 ? 0.0018 : 0))), near ? 8 : 5), 'horn', '#2c211a', w.head);
        }
        A.add(tube([[0, 0.745, -0.385], [0, 0.71, -0.42], [0, 0.63, -0.425], [0, 0.57, -0.42]], [0.011, 0.008, 0.012, 0.003], near ? 7 : 4), 'hair', '#2a1c14', w.tail);
      },
      leg: { coat: '#c4925a', low: '#d9b58a', hoof: '#1c1512', foot: 'cloven' },
      gaits: [[1.8, 'walk'], [4, 'trot'], [99, 'gallop']],
      stride: [0.85, 0.24],
      graze: 1.75,
      run: 0.3,
    };
  },
  boar: () => {
    const fore: Leg = { hip: [0.13, 0.4, 0.3], knee: [0.12, 0.235, 0.315], ankle: [0.12, 0.075, 0.3], toe: [0.12, 0.02, 0.325], r: [0.062, 0.033, 0.025, 0.034] };
    const hind: Leg = { hip: [0.12, 0.4, -0.33], knee: [0.12, 0.245, -0.43], ankle: [0.12, 0.08, -0.38], toe: [0.12, 0.02, -0.355], r: [0.07, 0.033, 0.025, 0.034] };
    return {
      fore, hind,
      pivots: { neck: [0, 0.6, 0.34], head: [0, 0.58, 0.44], tail: [0, 0.66, -0.52], jaw: [0, 0.47, 0.6] },
      blobs: [
        { a: [0, 0.6, 0.22], b: [0, 0.56, -0.28], ra: 0.255, rb: 0.215, s: [0.8, 1, 1] },
        { a: [0, 0.68, 0.18], ra: 0.17, k: 0.14, s: [0.7, 1, 1.35] }, // the high shoulders
        { a: [0, 0.55, -0.36], ra: 0.175, k: 0.1 },
        ...both([
          { a: [0.11, 0.56, 0.26], b: [0.122, 0.3, 0.308], ra: 0.115, rb: 0.034, k: 0.07 },
          { a: [0.1, 0.54, -0.34], b: [0.12, 0.31, -0.385], ra: 0.13, rb: 0.038, k: 0.08 },
          { a: [0.15, 0.72, 0.16], b: [0.19, 0.5, 0.3], ra: 0.055, rb: 0.05, k: 0.035 }, // shield of gristle over the blade
          { a: [0.185, 0.5, 0.2], b: [0.14, 0.39, 0.28], ra: 0.055, rb: 0.03, k: 0.06 }, // triceps
          { a: [0.13, 0.46, -0.28], ra: 0.055, k: 0.07 }, // stifle
          { a: [0.11, 0.56, -0.46], b: [0.12, 0.4, -0.43], ra: 0.06, rb: 0.038, k: 0.03 }, // ham
          { a: [0.255, 0.5, -0.1], ra: 0.075, k: 0.06, cut: true }, // flank
          { a: [0.075, 0.5, 0.62], ra: 0.045, k: 0.04 }, // cheeks
          { a: [0.058, 0.65, 0.595], ra: 0.026, k: 0.025 }, // brow
          { a: [0.1, 0.612, 0.632], ra: 0.021, k: 0.014, cut: true }, // socket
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
      extras: (A, w, near, on) => {
        const e = on([0.1, 0.612, 0.632], -0.004);
        for (const s of [1, -1]) {
          A.add(leaf([[s * 0.075, 0.7, 0.5], [s * 0.105, 0.76, 0.49], [s * 0.125, 0.82, 0.5], [s * 0.13, 0.85, 0.515]], [[0.03, 0.013], [0.042, 0.014], [0.026, 0.011], [0.005, 0.005]], near), 'hair', (_p, c, n) => c.set(n.z > 0.3 ? '#6a5248' : '#2c221c'), w.ear);
          eye(A, w, [s * e[0], e[1], e[2]], 0.0135, near);
          if (near && s > 0) mouth(A, w, on, [[0.01, 0.425, 0.875], [0.034, 0.43, 0.84], [0.05, 0.44, 0.76], [0.058, 0.452, 0.69]], 0.004, [0.018, 0.452, 0.925], 0.0095);
          // tusks curling up out of the lip
          A.add(tube([[s * 0.045, 0.425, 0.77], [s * 0.07, 0.43, 0.79], [s * 0.082, 0.47, 0.795], [s * 0.078, 0.505, 0.775]], [0.011, 0.0105, 0.008, 0.002], near ? 8 : 5), 'horn', '#ece2c8', w.head);
        }
        // the crest of bristles, from the poll to the rump
        const n = near ? 78 : 16;
        for (let i = 0; i < n; i += 1) {
          const t = i / (n - 1);
          const z = 0.5 - t * 0.95;
          const x = near ? 0.02 * Math.sin(i * 2.4) : 0;
          const y = on([x, 0.9 - 0.1 * t, z], 0)[1];
          const L = (0.11 - 0.05 * t) * (0.8 + 0.4 * Math.abs(Math.sin(i * 7.7)));
          A.add(tube([[x, y - 0.02, z], [x * 1.6, y + L * 0.5, z - L * 0.35], [x * 2.1, y + L * 0.85, z - L * 0.85]], [[0.006, 0.016], [0.005, 0.011], [0.001, 0.002]], near ? 4 : 3, false), 'hair', i % 3 ? '#1f1713' : '#6a5544', z > 0.3 ? w.neck : w.rigid);
        }
        A.add(tube([[0, 0.66, -0.5], [0, 0.62, -0.55], [0, 0.5, -0.56], [0, 0.43, -0.55]], [0.014, 0.011, 0.009, 0.012], near ? 6 : 4), 'hair', '#241b16', w.tail);
      },
      leg: { coat: '#33271f', low: '#241b16', hoof: '#15100d', foot: 'cloven' },
      gaits: [[1.6, 'walk'], [4, 'trot'], [99, 'gallop']],
      stride: [0.7, 0.2],
      graze: 0.42,
      run: 0.12,
    };
  },
  hare: () => {
    const fore: Leg = { hip: [0.036, 0.15, 0.1], knee: [0.034, 0.085, 0.115], ankle: [0.034, 0.02, 0.105], toe: [0.034, 0.008, 0.13], r: [0.021, 0.0125, 0.01, 0.0115] };
    const hind: Leg = { hip: [0.055, 0.13, -0.09], knee: [0.06, 0.075, -0.15], ankle: [0.06, 0.02, -0.13], toe: [0.06, 0.01, -0.03], r: [0.03, 0.018, 0.013, 0.0135] };
    return {
      fore, hind,
      pivots: { neck: [0, 0.23, 0.09], head: [0, 0.27, 0.13], tail: [0, 0.18, -0.2], jaw: [0, 0.27, 0.17] },
      blobs: [
        { a: [0, 0.18, 0.06], b: [0, 0.185, -0.09], ra: 0.07, rb: 0.088, s: [0.82, 1, 1] },
        ...both([{ a: [0.045, 0.16, -0.1], b: [0.057, 0.088, -0.135], ra: 0.064, rb: 0.024, k: 0.03, s: [0.75, 1, 1] }, { a: [0.03, 0.17, 0.085], b: [0.035, 0.1, 0.11], ra: 0.035, rb: 0.016, k: 0.022 }, { a: [0.024, 0.282, 0.175], ra: 0.018, k: 0.012 }, { a: [0.055, 0.13, -0.07], ra: 0.032, k: 0.025 }, { a: [0.045, 0.2, -0.13], ra: 0.042, k: 0.016 }, { a: [0.042, 0.185, 0.06], b: [0.042, 0.14, 0.095], ra: 0.021, rb: 0.014, k: 0.01 }, { a: [0.036, 0.315, 0.155], ra: 0.012, k: 0.008 }]),
        { a: [0, 0.21, 0.09], b: [0, 0.275, 0.135], ra: 0.05, rb: 0.04, k: 0.03, s: [0.85, 1, 1] },
        { a: [0, 0.295, 0.14], ra: 0.044, k: 0.02, s: [0.85, 1, 1] },
        { a: [0, 0.282, 0.165], b: [0, 0.27, 0.2], ra: 0.035, rb: 0.02, k: 0.015 },
      ],
      cell: [0.0115, 0.028],
      paint: coat('#94744f', '#ece4d4', 0.17, 0.11, (p, c, n) => {
        // haunch and forearm keep the colour of the back on their outer side
        if (p.y < 0.18 && (p.z < -0.05 || (p.z > 0.06 && p.z < 0.13))) mixIn(c, '#8f704d', step(0.1, 0.5, Math.abs(n.x)) * step(0.022, 0.04, Math.abs(p.x)));
        c.multiplyScalar(1 + 0.22 * Math.sin(p.x * 260) * Math.sin(p.y * 280) * Math.sin(p.z * 240));
        if (p.z > 0.12) mixIn(c, '#e6d9c0', 0.7 * Math.exp(-((Math.hypot(Math.abs(p.x) - 0.036, p.y - 0.3, p.z - 0.165) / 0.017) ** 2)));
        if (p.z > 0.212) mixIn(c, '#5a3a30', 0.8);
      }),
      extras: (A, w, near) => {
        for (const s of [1, -1]) {
          A.add(leaf([[s * 0.016, 0.325, 0.122], [s * 0.028, 0.365, 0.095], [s * 0.038, 0.41, 0.072], [s * 0.043, 0.442, 0.062]], [[0.012, 0.007], [0.022, 0.008], [0.018, 0.007], [0.004, 0.003]], near), 'hair', (p, c, n) => c.set(p.y > 0.424 ? '#1c140f' : n.z > 0.3 ? '#d9b9a4' : '#8a6a48'), w.ear);
          eye(A, w, [s * 0.037, 0.302, 0.164], 0.0085, near);
          if (near) for (const k of [-1, 0, 1]) A.add(tube([[s * 0.014, 0.272, 0.205], [s * 0.055, 0.274 + k * 0.012, 0.2]], [0.0006, 0.0003], 3, false), 'hair', '#efe8da', w.head);
        }
        A.add(new THREE.SphereGeometry(0.03, near ? 9 : 5, near ? 7 : 4), 'hair', (p, c) => c.set(p.y > 0.212 ? '#2a201a' : '#f4efe4'), w.tail, new THREE.Matrix4().makeScale(0.75, 1.1, 0.85).setPosition(0, 0.205, -0.172));
      },
      leg: { coat: '#8f704d', low: '#b99c74', hoof: '#6a5138', foot: 'paw' },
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
  const headOnly = o.blobs.slice(h0, h1);
  const bodyOnly = o.blobs.filter((_b, i) => i < h0 || i >= h1);
  const on: On = (p, lift = 0, out = false) => {
    if (!headOnly.length || p[2] < o.pivots.head[2] - 0.05) return settleOn(bodyOnly, p, lift, out);
    return settleOn(bodyOnly, settleOn(headOnly, p, lift, out), lift, true);
  };
  const skin = (blobs: Blob[], cell: number) => {
    if (!blobs.length) return;
    const g = wrapUv(sculpt(blobs, cell), 'z', o.pivots.neck[1] * 0.9);
    const shade = near ? hollows(g, cell) : null;
    let i = 0;
    A.add(g, 'hair', (p, c, n) => {
      (o.paint as Exclude<Paint, string>)(p, c, n);
      const a = [0, 0, 0, 0];
      w.body(p, a, [0, 0, 0, 0]);
      if (a[0] < 4) legTone(o, a[0] < 2 ? o.fore : o.hind, p.y, c, step(0.35, 0.95, a[1]));
      if (shade) c.multiplyScalar(shade[i++]);
    }, w.body);
  };
  skin(bodyOnly, o.cell[near ? 0 : 1]);
  skin(headOnly, o.cell[0] * 0.5);
  for (const [i, l] of [o.fore, o.hind].entries()) for (const s of [1, -1]) addLeg(A, o, l, i * 2 + (s > 0 ? 0 : 1), s, near);
  o.extras(A, w, near, on);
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

const COAT = new THREE.Color();
const LOW = new THREE.Color();
const OWN = new THREE.Color();
/** Colour down a leg, from the body's own coat `c` at the top to the dark (or pale) points; `k`: how much of a leg it is. */
function legTone(o: Anatomy, l: Leg, y: number, c: THREE.Color, k = 1): THREE.Color {
  OWN.copy(c);
  COAT.set(o.leg.coat).lerp(OWN, step(l.knee[1] + (l.hip[1] - l.knee[1]) * 0.35, l.hip[1], y)).lerp(LOW.set(o.leg.low), step(l.knee[1] * 1.35, l.knee[1] * 0.75, y));
  return c.lerp(COAT, k);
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
  const c1 = new THREE.Color(o.leg.low);
  // the coat of the body runs on down the thigh and forearm; joints are darker where the hair is rubbed, the inner side paler
  const paint: Paint = (p, c, n) => {
    (o.paint as Exclude<Paint, string>)(p, c, n);
    legTone(o, l, p.y, c);
    const joint = Math.exp(-(((p.y - l.knee[1]) / (l.r[1] * 1.3)) ** 2)) + 0.8 * Math.exp(-(((p.y - l.ankle[1]) / (l.r[2] * 1.5)) ** 2));
    // groove between the cannon bone and the tendon behind it
    const groove = near && p.y < l.knee[1] && p.y > l.ankle[1] ? 0.16 * Math.exp(-(((n.z + 0.35) / 0.28) ** 2)) : 0;
    c.multiplyScalar((1 + 0.08 * hash(p.x * 3, p.y * 3, p.z * 3)) * (1 - 0.17 * joint - groove));
  };
  const limbs = tube(pts.map(([p]) => m(p)), pts.map(([, r]) => r), near ? 12 : 6);
  const feet = limbs.getAttribute('position');
  for (let i = 0; i < feet.count; i += 1) if (feet.getY(i) < 0) feet.setY(i, 0);
  A.add(limbs, 'hair', paint, weigh);
  const { foot } = o.leg;
  if (near && foot !== 'paw') {
    const back = l.r[2];
    // the flexor tendon standing off the cannon, the ergot and tuft of hair at the fetlock
    const t = (f: number, k: number): V => { const q = mix(l.knee, l.ankle, f); return [q[0] * s, q[1], q[2] - back * k]; };
    A.add(tube([t(0.06, 1.1), t(0.3, 1.02), t(0.7, 1.05), t(0.96, 1.2)], [back * 0.34, back * 0.32, back * 0.32, back * 0.42], 5), 'hair', paint, weigh);
    if (o.leg.hock && hind) {
      // the point of the hock, and the great tendon running up from it into the gaskin
      const up = mix(l.hip, l.knee, 0.62);
      A.add(tube([[up[0] * s, up[1], up[2] - r1 * 0.75], [l.knee[0] * s, l.knee[1] + r1 * 1.35, l.knee[2] - r1 * 0.72], [l.knee[0] * s, l.knee[1] + r1 * 0.55, l.knee[2] - r1 * 1.12], [l.knee[0] * s, l.knee[1] - r1 * 0.5, l.knee[2] - r1 * 0.85], t(0.16, 1.05)], [r1 * 0.3, r1 * 0.36, r1 * 0.5, r1 * 0.4, back * 0.34], 7), 'hair', paint, weigh);
    }
    if (foot === 'bell') A.add(tube([[l.ankle[0] * s, l.ankle[1] + back * 0.5, l.ankle[2] - back * 1.1], [l.ankle[0] * s, l.ankle[1] - back * 0.7, l.ankle[2] - back * 1.7], [l.ankle[0] * s, l.ankle[1] - back * 2, l.ankle[2] - back * 1.6]], [[back * 0.6, back * 0.5], [back * 0.5, back * 0.4], [back * 0.1, back * 0.1]], 5), 'hair', (_p, c) => c.copy(c1).multiplyScalar(0.7), weigh);
  }
  if (near && foot === 'cloven') for (const q of [-1, 1]) {
    // dew claws
    A.add(tube([[l.ankle[0] * s + q * r2 * 0.75, l.ankle[1] - r2 * 0.3, l.ankle[2] - r2 * 1.1], [l.ankle[0] * s + q * r2 * 0.85, l.ankle[1] - r2 * 1.6, l.ankle[2] - r2 * 1.7]], [r2 * 0.34, r2 * 0.14], 5), 'horn', o.leg.hoof, weigh);
  }
  // the foot, its sole flat on the ground
  const y = l.toe[1];
  const ground = (g: THREE.BufferGeometry) => {
    const q = g.getAttribute('position');
    let cut = false;
    for (let i = 0; i < q.count; i += 1) if (q.getY(i) < 0) { q.setY(i, 0); cut = true; }
    if (cut && near) relight(g);
    return g;
  };
  const x0 = l.toe[0] * s;
  const z0 = l.toe[2];
  if (foot === 'pad' || foot === 'paw') {
    // a broad cushion split by a shallow groove in front, or long toes bound in fur
    const pad = foot === 'pad';
    const blobs: Blob[] = pad
      ? [{ a: [x0 - 0.034, 0.03, z0 - 0.03], b: [x0 - 0.04, 0.028, z0 + 0.05], ra: 0.056, rb: 0.05, s: [1, 0.8, 1] }, { a: [x0 + 0.034, 0.03, z0 - 0.03], b: [x0 + 0.04, 0.028, z0 + 0.05], ra: 0.056, rb: 0.05, k: 0.03, s: [1, 0.8, 1] }, { a: [x0, 0.075, z0 - 0.04], ra: 0.056, k: 0.04 }]
      : [{ a: [x0, r3 * 1.1, z0 - r3 * 1.6], b: [x0, r3 * 0.85, z0 + r3 * 0.3], ra: r3 * 0.95, rb: r3 * 1.05, k: 0.004, s: [0.95, 0.9, 1] }];
    A.add(ground(wrapUv(sculpt(blobs, near ? (pad ? 0.02 : r3 * 0.5) : pad ? 0.05 : r3), 'z')), 'hair', (p, c) => c.copy(c1).multiplyScalar(0.72 + 0.28 * step(0, r3 * 0.7, p.y)), weigh);
    if (near && pad) for (const t of [-1, 1]) A.add(ground(tube([[x0 + t * 0.04, 0.052, z0 + 0.07], [x0 + t * 0.042, 0.034, z0 + 0.09], [x0 + t * 0.042, 0.016, z0 + 0.108]], [[0.02, 0.008], [0.022, 0.009], [0.018, 0.007]], 6)), 'horn', o.leg.hoof, weigh);
    return;
  }
  const toes = foot === 'cloven' ? [-0.5, 0.5] : [0];
  for (const t of toes) {
    const x = x0 + t * r3 * 1.05;
    const k = toes.length > 1 ? 0.6 : 1;
    A.add(ground(tube([[x, y + r3 * 0.75, z0 - r3 * 0.25], [x, y, z0], [x, 0.002, z0 + r3 * 0.15]], [[r3 * 0.82 * k, r3 * 0.85], [r3 * 1.02 * k, r3 * 1.08], [r3 * 1.14 * k, r3 * 1.2]], near ? 11 : 5)), 'horn', (p, c) => c.set(o.leg.hoof).multiplyScalar(near ? 0.9 + 0.5 * clamp(1 - p.y / (r3 * 2), 0, 1) + 0.14 * Math.sin((p.y / r3) * 16) : 1), weigh);
    // coronet: the band of hair the horn grows from
    if (near && foot === 'bell') A.add(tube([[x, y + r3 * 1.0, z0 - r3 * 0.34], [x, y + r3 * 0.72, z0 - r3 * 0.24]], [r3 * 0.9, r3 * 0.96], 10, false), 'hair', (_p, c) => c.copy(c1).multiplyScalar(0.82), weigh);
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

/** Where a point of the dock goes when the tail is lifted (as the graphics card turns it). */
export function bendTail(kind: BeastKind, p: THREE.Vector3, pose: BeastPose): THREE.Vector3 {
  const at = anatomy(kind).pivots.tail;
  if (p.z > at[2] + 0.04) return p;
  const k = clamp((at[1] - p.y) / 0.12, 0.15, 1);
  turnX(p, at, Math.max(0, pose.neck[3]) * k);
  p.x += Math.sin(pose.neck[3] * 2) * k * 0.05;
  return p;
}

/** A bony dock for the horse's tail, the long hair growing all round and over it. */
function dock(A: Assembly, w: Weights, at: V, color: string): void {
  A.add(tube([[at[0], at[1] + 0.015, at[2] + 0.04], [at[0], at[1] - 0.02, at[2] - 0.05], [at[0], at[1] - 0.09, at[2] - 0.08], [at[0], at[1] - 0.17, at[2] - 0.085], [at[0], at[1] - 0.23, at[2] - 0.08]], [0.035, 0.04, 0.032, 0.02, 0.004], 8), 'hair', color, w.tail);
}

/** Crest of the neck and root of the tail, for the hair; `arch`: how far the crest's middle rises off the straight line. */
export function hairRoots(kind: BeastKind): { from: THREE.Vector3; to: THREE.Vector3; arch: THREE.Vector3; neck: { at: THREE.Vector3; r: number }[]; face: { a: THREE.Vector3; b: THREE.Vector3; r: number }; r: number; tail: THREE.Vector3; body: { y: number; half: number; r: number } } {
  const o = anatomy(kind);
  const necks = o.blobs.filter((b) => b.s?.[0] === 0.62 && b.b && !b.cut && b.a[2] < o.pivots.head[2] - 0.1);
  const first = necks[0] ?? o.blobs[0];
  const last = necks[necks.length - 1] ?? first;
  const neck = { a: first.a, b: last.b, ra: first.ra, rb: last.rb };
  const a = new THREE.Vector3(...neck.a);
  const b = new THREE.Vector3(...(neck.b ?? neck.a));
  const d = b.clone().sub(a).normalize();
  const out = new THREE.Vector3(0, d.z, -d.y); // up and back, square to the neck
  const r = (neck.ra * 0.55 + (neck.rb ?? neck.ra) * 0.45) * 0.62;
  const barrel = o.blobs[0];
  const arch = new THREE.Vector3();
  if (necks.length > 1) {
    // the straight crest's middle, against the hide there
    const m = necks[1];
    const straight = (THREE.MathUtils.lerp(neck.ra, neck.rb ?? neck.ra, 0.3) * 0.95 + (neck.rb ?? neck.ra) * 1.02) / 2;
    arch.set(...m.a).sub(a.clone().lerp(b, 0.5)).addScaledVector(out, m.ra - straight);
    arch.projectOnVector(out);
  }
  const skull = o.pivots.head;
  const jaw = o.pivots.jaw;
  return {
    arch,
    neck: [...necks.map((b) => ({ at: new THREE.Vector3(...b.a), r: b.ra })), { at: new THREE.Vector3(...last.b!), r: last.rb ?? last.ra }],
    face: { a: new THREE.Vector3(...skull), b: new THREE.Vector3(0, skull[1] + (jaw[1] - skull[1]) * 1.1, skull[2] + (jaw[2] - skull[2]) * 2.2), r: (neck.rb ?? neck.ra) * 0.92 },
    from: a.clone().lerp(b, 0.3).addScaledVector(out, THREE.MathUtils.lerp(neck.ra, neck.rb ?? neck.ra, 0.3) * 0.95),
    to: a.clone().lerp(b, 1.06).addScaledVector(out, (neck.rb ?? neck.ra) * 1.02),
    r,
    tail: new THREE.Vector3(...o.pivots.tail).add(kind === 'donkey' ? TV.set(0, -0.37, -0.095) : TV.set(0, 0, 0)),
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
