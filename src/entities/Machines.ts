import * as THREE from 'three';
import { Bench, noise, planks, worn, type V } from '../assets/Bench';
import { hideMaterial } from '../assets/Hide';
import { sculpt, tube, type Paint } from '../assets/Sculpt';
import { clamp } from '../utils/noise';

/**
 * The jeep, the fishing boat, the train and the plane, built from the same
 * clay and the same surface as people and animals. A machine is one mesh: its
 * moving parts (wheels, rods, oars, propeller, flaps, rudder) are turned in the
 * vertex shader about the hinge each vertex carries.
 */

const H = Math.PI / 2;

/** Moving parts; those marked + also swing about the vertical by the angle after theirs. */
export const PART = { none: 0, wheels: 1, front: 2, steer: 3, column: 4, oarL: 5, sweepL: 6, oarR: 7, sweepR: 8, rod: 9, prop: 10, flaps: 11, aileron: 12, elevator: 13, rudder: 14 } as const;
export type Part = keyof typeof PART;

const HEAD = /* glsl */ `
  attribute vec4 limb, flex; uniform float uTurn[16];
  vec3 about(vec3 p, vec3 a, float t){ float c = cos(t), s = sin(t); return p * c + cross(a, p) * s + a * dot(a, p) * (1.0 - c); }
  void drive(inout vec3 p, inout vec3 n){
    int id = int(limb.w + 0.5);
    if (id == 0) return;
    // a coupling rod is carried round by the crank pins and stays level
    if (id == 9) { p += about(flex.xyz, vec3(1.0, 0.0, 0.0), uTurn[1]) - flex.xyz; return; }
    vec3 a = normalize(flex.xyz), q = about(p - limb.xyz, a, uTurn[id]);
    n = about(n, a, uTurn[id]);
    if (id == 2 || id == 5 || id == 7) { q = about(q, vec3(0.0, 1.0, 0.0), uTurn[id + 1]); n = about(n, vec3(0.0, 1.0, 0.0), uTurn[id + 1]); }
    p = limb.xyz + q;
  }`;

/** Tyre with lugs, dished rim and nuts, axle along x. */
function wheel(b: Bench, at: V, r: number, w: number, side: number, rim: string): void {
  const h = w / 2;
  b.turned([[r * 0.6, -h * 0.8], [r * 0.82, -h], [r * 0.95, -h * 0.86], [r, -h * 0.45], [r, h * 0.45], [r * 0.95, h * 0.86], [r * 0.82, h], [r * 0.6, h * 0.8]], at, 'rubber', worn('#24221f', 0.5), 22, 'x');
  if (b.near) {
    for (let i = 0; i < 20; i += 1) for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / 20) * Math.PI * 2;
      b.box(w * 0.42, r * 0.045, r * 0.13, [at[0] + s * w * 0.25, at[1] + Math.cos(a) * r * 1.012, at[2] + Math.sin(a) * r * 1.012], 'rubber', worn('#24221f', 0.5), [a, 0, 0], 0);
    }
  }
  const o = side * h;
  b.turned([[0.001, o * 0.35], [r * 0.24, o * 0.35], [r * 0.3, o * 0.1], [r * 0.52, o * 0.25], [r * 0.6, o * 0.85], [r * 0.64, o * 0.8]].map(([a, y]) => [a, y] as [number, number]), at, 'paint', worn(rim, 0.6), 16, 'x', side);
  b.turned([[0.001, -o * 0.5], [r * 0.62, -o * 0.6]], at, 'paint', '#23231f', 12, 'x', -side);
  if (b.near) for (let i = 0; i < 5; i += 1) b.rod('x', r * 0.045, 0.03, [at[0] + o * 0.3, at[1] + Math.cos(i * 1.2566) * r * 0.4, at[2] + Math.sin(i * 1.2566) * r * 0.4], 'metal', '#77756e', 6);
  b.rod('x', r * 0.13, 0.05, [at[0] + o * 0.42, at[1], at[2]], 'metal', '#5f5d55', 8);
}

/** A disc of colour rings facing `rot`. */
function roundel(b: Bench, at: V, r: number, rot: V): void {
  for (const [k, c, lift] of [[1, '#1f3c8a', 0], [0.66, '#f0ede4', 0.003], [0.33, '#b52a2a', 0.006]] as const) {
    const n = new THREE.Vector3(0, 0, lift).applyEuler(new THREE.Euler(...rot));
    b.add(new THREE.CircleGeometry(r * k, b.near ? 22 : 10), 'paint', c, [at[0] + n.x, at[1] + n.y, at[2] + n.z], rot);
  }
}

// ---------------------------------------------------------------- the jeep

function jeep(b: Bench): void {
  const ol = worn('#59633a', 0.95);
  const dk = worn('#2b2c26', 0.8);
  const n = b.near;
  // frame, axles and springs
  for (const s of [-1, 1]) b.box(0.08, 0.1, 3, [s * 0.36, 0.5, 0], 'metal', dk);
  for (const z of [1.05, -1.05]) {
    b.rod('x', 0.045, 1.5, [0, 0.38, z], 'metal', dk, 8);
    if (n) b.add(new THREE.SphereGeometry(0.13, 10, 8), 'metal', dk, [z > 0 ? 0.22 : 0, 0.38, z]);
    if (n) for (const s of [-1, 1]) for (let k = 0; k < 3; k += 1) b.pipe([[s * 0.42, 0.47 - k * 0.018, z - 0.42 + k * 0.09], [s * 0.42, 0.42 - k * 0.018, z], [s * 0.42, 0.47 - k * 0.018, z + 0.42 - k * 0.09]], 0.011, 'metal', dk, 4);
  }
  // the tub: sides cut down for the doorway, floor, tail
  const side: [number, number][] = [[-1.55, 0.56], [-1.55, 1.12], [-0.62, 1.12], [-0.5, 1.06], [-0.4, 0.74], [-0.28, 0.66], [0.2, 0.66], [0.3, 0.74], [0.36, 1.1], [0.62, 1.12], [0.62, 0.56], [-0.62, 0.56], [-0.74, 0.74], [-1.36, 0.74], [-1.48, 0.56]];
  for (const s of [-1, 1]) {
    b.plate(side, s * 0.74, 0.035, 'paint', ol);
    // rolled edge along the top
    b.pipe([[s * 0.74, 1.12, -1.55], [s * 0.74, 1.12, -0.62], [s * 0.74, 1.06, -0.5], [s * 0.74, 0.74, -0.4], [s * 0.74, 0.66, -0.28], [s * 0.74, 0.66, 0.2], [s * 0.74, 0.74, 0.3], [s * 0.74, 1.1, 0.36]], 0.018, 'paint', ol);
    // rear wheel arch, and the flat front wing
    b.box(0.28, 0.03, 0.72, [s * 0.86, 0.86, -1.05], 'paint', ol);
    b.box(0.42, 0.025, 1.02, [s * 0.78, 0.9, 1.05], 'paint', ol);
    b.box(0.42, 0.2, 0.025, [s * 0.78, 0.8, 1.55], 'paint', ol, [-0.25, 0, 0]);
    b.box(0.42, 0.34, 0.025, [s * 0.78, 0.75, 0.53], 'paint', ol, [0.35, 0, 0]);
    b.box(0.3, 0.03, 0.34, [s * 0.84, 0.56, 0.05], 'metal', dk); // step
  }
  b.box(1.46, 0.03, 2.2, [0, 0.62, -0.46], 'metal', worn('#454a30', 0.9));
  b.box(1.5, 0.56, 0.035, [0, 0.84, -1.55], 'paint', ol);
  if (n) for (let k = 0; k < 5; k += 1) b.box(0.03, 0.015, 1.5, [-0.5 + k * 0.25, 0.64, -0.5], 'metal', '#575c3e', undefined, 0);
  // bonnet, crowned, with its hinge, and the slotted grille
  const top = tube([[0, 1.0, 0.6], [0, 1.0, 1.0], [0, 0.98, 1.52]], [[0.6, 0.17], [0.59, 0.17], [0.56, 0.15]], n ? 24 : 10, true, new THREE.Vector3(0, 1, 0));
  // squared off: a super-ellipse rather than an oval
  const tp = top.getAttribute('position');
  for (let i = 0; i < tp.count; i += 1) {
    const u = tp.getX(i) / 0.6;
    const v = (tp.getY(i) - 0.99) / 0.17;
    const k = Math.min(1.35, 1 / Math.max(0.05, (Math.abs(u) ** 5 + Math.abs(v) ** 5) ** 0.2)) * Math.hypot(u, v);
    tp.setX(i, tp.getX(i) * (Math.hypot(u, v) > 0.5 ? k : 1));
    tp.setY(i, 0.99 + (tp.getY(i) - 0.99) * (Math.hypot(u, v) > 0.5 ? k : 1) + 0.03 * (1 - u * u));
  }
  top.computeVertexNormals();
  b.add(top, 'paint', ol);
  b.box(1.16, 0.42, 0.95, [0, 0.78, 1.04], 'paint', ol);
  b.box(1.3, 0.56, 0.04, [0, 0.86, 1.57], 'paint', ol);
  for (let k = 0; k < (n ? 9 : 5); k += 1) b.box(n ? 0.042 : 0.06, 0.36, 0.012, [(k - (n ? 4 : 2)) * (n ? 0.078 : 0.14), 0.88, 1.59], 'rubber', '#0f100d');
  if (n) {
    b.pipe([[0, 1.215, 0.62], [0, 1.2, 1.1], [0, 1.165, 1.54]], 0.009, 'metal', ol, 5);
    for (const s of [-1, 1]) {
      b.box(0.02, 0.1, 0.05, [s * 0.6, 0.98, 1.36], 'metal', '#6d7150');
      b.box(0.02, 0.1, 0.05, [s * 0.61, 0.98, 0.72], 'metal', '#6d7150');
    }
  }
  for (const s of [-1, 1]) {
    b.turned([[0.001, 0.02], [0.085, 0.012], [0.1, 0], [0.1, -0.05]], [s * 0.47, 0.98, 1.62], 'lamp', '#efe6c2', 16);
    b.turned([[0.1, 0.02], [0.112, 0.01], [0.112, -0.04]], [s * 0.47, 0.98, 1.62], 'metal', ol, 16);
    if (n) b.turned([[0.001, 0.01], [0.035, 0], [0.035, -0.03]], [s * 0.47, 0.76, 1.61], 'glass', '#c98a2c', 10);
    if (n) b.turned([[0.001, 0.02], [0.04, 0.01], [0.045, -0.02]], [s * 0.6, 0.72, -1.58], 'glass', '#8c1f1c', 10, 'z');
  }
  // bumpers and the towing hook
  b.box(1.56, 0.14, 0.06, [0, 0.5, 1.75], 'paint', ol);
  for (const s of [-1, 1]) {
    b.box(0.07, 0.09, 0.26, [s * 0.36, 0.5, 1.6], 'metal', dk);
    b.box(0.22, 0.14, 0.05, [s * 0.5, 0.56, -1.62], 'paint', ol);
  }
  if (n) b.pipe([[0, 0.55, -1.58], [0, 0.55, -1.7], [0, 0.6, -1.74], [0, 0.63, -1.69]], 0.02, 'metal', dk);
  // windscreen: frame, glass (seen from outside; the driver looks through), wipers
  const tilt = 0.12;
  for (const [y, h] of [[1.165, 0.05], [1.63, 0.04]]) b.box(1.36, h, 0.035, [0, y, 0.42 - (y - 1.15) * tilt], 'paint', ol, [-tilt, 0, 0]);
  for (const x of [-0.665, 0, 0.665]) b.box(x ? 0.045 : 0.03, 0.47, 0.035, [x, 1.4, 0.39], 'paint', ol, [-tilt, 0, 0]);
  for (const s of [-1, 1]) {
    b.add(new THREE.PlaneGeometry(0.62, 0.43), 'glass', '#5d7378', [s * 0.335, 1.4, 0.392], [-tilt, 0, 0]);
    if (n) b.pipe([[s * 0.34, 1.62, 0.39], [s * 0.42, 1.36, 0.425]], 0.006, 'rubber', '#151512', 4);
  }
  // dashboard, dials, wheel on its column, levers
  b.box(1.4, 0.2, 0.03, [0, 1.05, 0.38], 'paint', ol);
  if (n) {
    for (const [x, r] of [[-0.1, 0.045], [0, 0.05], [0.1, 0.045], [-0.05, 0.028], [0.05, 0.028]] as const) b.rod('z', r, 0.02, [x, r > 0.03 ? 1.08 : 1.0, 0.36], 'glass', '#d9d3b8', 12);
    b.pipe([[0.02, 0.62, 0.1], [0.04, 0.95, -0.02]], 0.012, 'metal', '#55534c').add(new THREE.SphereGeometry(0.026, 8, 6), 'rubber', '#161614', [0.04, 0.96, -0.02]);
    b.pipe([[0.14, 0.62, 0.12], [0.15, 0.86, 0.05]], 0.01, 'metal', '#55534c').add(new THREE.SphereGeometry(0.02, 8, 6), 'rubber', '#161614', [0.15, 0.87, 0.05]);
  }
  b.pipe([[-0.38, 0.78, 0.46], [-0.38, 1.17, 0.21]], 0.02, 'metal', dk);
  const hub: V = [-0.38, 1.18, 0.2];
  const col: V = [0, 0.84, -0.54];
  b.on(PART.column, hub, col);
  const ring = new THREE.TorusGeometry(0.19, 0.013, n ? 7 : 4, n ? 26 : 12);
  b.add(ring, 'rubber', '#1b1b18', hub, [1.0, 0, 0]);
  for (let k = 0; k < 3; k += 1) {
    const a = k * 2.094 + 0.5;
    const d = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(0.185).applyEuler(new THREE.Euler(1.0, 0, 0));
    b.pipe([hub, [hub[0] + d.x, hub[1] + d.y, hub[2] + d.z]], 0.008, 'metal', '#4a4a44', 4);
  }
  b.on(PART.none);
  // canvas seats on tube frames
  const canvas = worn('#6b6440', 0);
  for (const s of [-1, 1]) {
    b.box(0.46, 0.1, 0.46, [s * 0.38, 1.05, -0.06], 'cotton', canvas, [-0.06, 0, 0], 0.045);
    b.box(0.46, 0.4, 0.08, [s * 0.38, 1.28, -0.33], 'cotton', canvas, [-0.16, 0, 0], 0.038);
    b.box(0.42, 0.34, 0.38, [s * 0.38, 0.82, -0.06], 'metal', worn('#4c5232', 0.9));
    if (n) b.pipe([[s * 0.38 - 0.22, 0.95, -0.28], [s * 0.38 - 0.22, 1.5, -0.38], [s * 0.38 + 0.22, 1.5, -0.38], [s * 0.38 + 0.22, 0.95, -0.28]], 0.013, 'metal', dk);
  }
  b.box(1.02, 0.1, 0.42, [0, 1.0, -1.05], 'cotton', canvas, undefined, 0.045);
  b.box(1.02, 0.3, 0.07, [0, 1.2, -1.32], 'cotton', canvas, [-0.12, 0, 0], 0.034);
  // on the tail: spare wheel and jerrycan
  b.frame = new THREE.Matrix4().makeRotationY(H).setPosition(0.3, 1.0, -1.7);
  wheel(b, [0, 0, 0], 0.36, 0.2, 1, '#59633a');
  b.frame = null;
  const can: V = [-0.46, 0.98, -1.7];
  b.box(0.34, 0.46, 0.15, can, 'paint', worn('#4d5530', 0.4), undefined, 0.03);
  if (n) {
    b.box(0.24, 0.02, 0.012, [can[0], can[1], can[2] - 0.078], 'paint', '#434a29', [0, 0, 0.9]).box(0.24, 0.02, 0.012, [can[0], can[1], can[2] - 0.078], 'paint', '#434a29', [0, 0, -0.9]);
    for (const x of [-0.07, 0, 0.07]) b.pipe([[can[0] + x, can[1] + 0.22, can[2] - 0.045], [can[0] + x, can[1] + 0.27, can[2] - 0.03], [can[0] + x, can[1] + 0.27, can[2] + 0.03], [can[0] + x, can[1] + 0.22, can[2] + 0.045]], 0.009, 'paint', '#4d5530', 5);
    // pioneer tools strapped to the driver's side, grab handles, exhaust, aerial, folded hood
    b.pipe([[-0.79, 0.82, 0.42], [-0.79, 0.83, -0.0], [-0.79, 0.82, -0.52]], 0.017, 'wood', '#8f6a3e');
    b.box(0.03, 0.2, 0.26, [-0.79, 0.82, 0.5], 'metal', '#5b5b52');
    b.pipe([[-0.79, 0.7, 0.55], [-0.79, 0.7, -0.34]], 0.016, 'wood', '#83603a');
    b.box(0.035, 0.16, 0.12, [-0.79, 0.69, -0.38], 'metal', '#5b5b52');
    for (const z of [0.3, -0.25]) b.box(0.05, 0.22, 0.03, [-0.79, 0.76, z], 'leather', '#4a2f1c');
    for (const s of [-1, 1]) b.pipe([[s * 0.77, 1.02, -1.22], [s * 0.81, 1.02, -1.24], [s * 0.81, 1.02, -1.46], [s * 0.77, 1.02, -1.48]], 0.012, 'metal', dk);
    b.pipe([[0.3, 0.45, 0.8], [0.32, 0.44, -0.3], [0.62, 0.44, -0.5], [0.76, 0.42, -0.56]], 0.028, 'metal', '#5a3f2c');
    b.pipe([[-0.7, 1.1, -1.5], [-0.71, 1.9, -1.53], [-0.76, 2.7, -1.66]], 0.007, 'metal', '#2a2a26', 4);
    b.pipe([[-0.55, 1.18, -1.48], [0, 1.2, -1.5], [0.55, 1.18, -1.48]], 0.055, 'cotton', canvas, 9);
    for (const x of [-0.4, 0, 0.4]) b.pipe([[x, 1.24, -1.44], [x, 1.26, -1.5], [x, 1.2, -1.56], [x, 1.12, -1.55]], 0.012, 'leather', '#3f2a1a', 4);
    b.box(0.34, 0.09, 0.01, [0.42, 0.72, 1.6], 'paint', '#20221c').box(0.3, 0.05, 0.012, [0.42, 0.72, 1.6], 'paint', '#cfc9b4');
  }
  roundel(b, [0, 1.205, 1.12], 0.17, [-H + 0.05, 0, 0]);
  for (const s of [-1, 1]) roundel(b, [s * 0.762, 0.93, -1.05], 0.12, [0, s * H, 0]);
  for (const [i, [x, z]] of [[0.78, 1.05], [-0.78, 1.05], [0.78, -1.05], [-0.78, -1.05]].entries()) {
    b.on(i < 2 ? PART.front : PART.wheels, [x, 0.38, z]);
    wheel(b, [x, 0.38, z], 0.38, 0.2, Math.sign(x), '#59633a');
  }
  b.on(PART.none);
}

// ---------------------------------------------------------------- the boat

/** Half-breadth, keel and sheer of the hull at `t` (0 stern, 1 stem). */
const lines = (t: number) => {
  const full = Math.sin(Math.PI * clamp(0.16 + t * 0.84, 0, 1)) ** 0.62;
  return { z: -2 + t * 4.15, half: 0.8 * full + 0.02 * (1 - t), keel: 0.06 + 0.34 * Math.max(0, (t - 0.72) / 0.28) ** 2.2 + 0.1 * Math.max(0, (0.14 - t) / 0.14) ** 2, sheer: 0.58 + 0.34 * Math.max(0, t - 0.45) ** 1.7 * 2.1 + 0.1 * Math.max(0, 0.3 - t) };
};
function hullPoint(t: number, u: number, inset: number): V {
  const l = lines(t);
  // u: 0 keel .. 1 gunwale; round bilge, sides flaring
  const a = u * H;
  const x = Math.max(0, l.half * Math.sin(a) ** 0.72 - inset);
  const y = l.keel + inset * (1 - u) + (l.sheer - l.keel) * (1 - Math.cos(a) ** 1.35);
  return [x, y, l.z];
}

function boat(b: Bench): void {
  const n = b.near;
  const along = n ? 30 : 12;
  const strakes = n ? 7 : 4;
  const blue = new THREE.Color('#2f74a3');
  const red = new THREE.Color('#8d3527');
  const cream = new THREE.Color('#e7dcc0');
  const salt = new THREE.Color('#b8c0b8');
  const skin = (side: number, outer: boolean) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const col: THREE.Color[] = [];
    const ix: number[] = [];
    // clinker: every plank overlaps the one below, so each strake has its own two rows
    const rows: [number, number, number][] = [];
    for (let k = 0; k < strakes; k += 1) rows.push([k / strakes, outer ? -0.018 : 0, k], [(k + 1) / strakes, 0, k]);
    for (const [u, lap, k] of rows) for (let i = 0; i <= along; i += 1) {
      const t = i / along;
      const p = hullPoint(t, u, (outer ? 0 : 0.03) + lap);
      pos.push(p[0] * side, p[1], p[2]);
      uv.push(p[2], u * 1.2 + k * 0.37);
      const c = (k === strakes - 1 ? cream : p[1] < 0.24 ? red : blue).clone();
      if (!outer) c.set('#8b6540');
      c.multiplyScalar(0.86 + 0.24 * Math.abs(Math.sin(k * 7.3 + 1)) + 0.1 * Math.sin(p[2] * 9 + k * 5) * Math.sin(p[2] * 23));
      if (outer) c.lerp(salt, 0.35 * Math.exp(-(((p[1] - 0.26) / 0.05) ** 2)));
      col.push(c);
    }
    const w = along + 1;
    for (let r = 0; r < rows.length - 1; r += 1) for (let i = 0; i < along; i += 1) {
      const q = r * w + i;
      const f = (side > 0) === outer;
      ix.push(...(f ? [q, q + w, q + 1, q + 1, q + w, q + w + 1] : [q, q + 1, q + w, q + 1, q + w + 1, q + w]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    let i = 0;
    b.add(g, 'wood', (_p, c) => c.copy(col[i++]));
  };
  for (const s of [-1, 1]) {
    skin(s, true);
    skin(s, false);
    // gunwale and rubbing strake
    const rail = (u: number, out: number) => Array.from({ length: n ? 19 : 8 }, (_, i, a = n ? 18 : 7) => { const p = hullPoint(i / a, u, 0); return [(p[0] + out) * s, p[1] + (u === 1 ? 0.012 : 0), p[2]] as V; });
    b.pipe(rail(1, -0.012), 0.032, 'wood', '#a5793f', 7);
    if (n) b.pipe(rail(0.84, 0.012), 0.016, 'wood', '#c9a24a', 5);
  }
  // transom, stem post and keel
  const stern: [number, number][] = Array.from({ length: 13 }, (_, i) => { const p = hullPoint(0, Math.abs(i - 6) / 6, 0); return [p[0] * Math.sign(i - 6), p[1]]; });
  const sg = new THREE.ShapeGeometry(new THREE.Shape(stern.map(([x, y]) => new THREE.Vector2(x, y))));
  b.add(sg.clone(), 'wood', worn('#2f74a3', 0.1), [0, 0, -2.005], [0, Math.PI, 0]).add(sg, 'wood', '#8b6540', [0, 0, -1.985]);
  b.add(tube([[0, 0.36, 2.02], [0, 0.6, 2.14], [0, 0.98, 2.2], [0, 1.14, 2.19]], [[0.03, 0.07], [0.032, 0.06], [0.034, 0.05], [0.026, 0.04]], n ? 8 : 5), 'wood', (p, c) => c.set(p.y > 1.02 ? '#c23a2c' : '#a5793f'));
  b.pipe([[0, 0.03, -2], [0, 0.03, 0.8], [0, 0.12, 1.45], [0, 0.38, 2.02]], 0.035, 'wood', '#6b3a28', 6);
  // ribs, floorboards, thwarts on their risers
  if (n) for (let i = 1; i < 12; i += 1) {
    const t = i / 12;
    const pts = [-1, -0.8, -0.55, -0.3, 0, 0.3, 0.55, 0.8, 1].map((u) => { const p = hullPoint(t, Math.abs(u) * 0.97, 0.045); return [p[0] * Math.sign(u || 1), p[1], p[2]] as V; });
    b.pipe(pts, 0.017, 'wood', '#6f4b2c', 5);
  }
  for (let k = 0; k < 5; k += 1) b.box(0.15, 0.022, 2.7 - Math.abs(k - 2) * 0.25, [(k - 2) * 0.165, 0.17, -0.25], 'wood', planks('#94714a', 'x', 0.165));
  for (const [z, d] of [[-1.55, 0.36], [-0.4, 0.28], [0.75, 0.26]] as const) {
    const t = (z + 2) / 4.15;
    const w = hullPoint(t, 0.78, 0.03)[0] * 2;
    b.box(w, 0.045, d, [0, hullPoint(t, 0.78, 0)[1] + 0.02, z], 'wood', planks('#8a6238', 'z', d / 2 + 0.001));
    if (n) for (const s of [-1, 1]) b.rivets([s * (w / 2 - 0.05), hullPoint(t, 0.78, 0)[1] + 0.046, z - d * 0.3], [s * (w / 2 - 0.05), hullPoint(t, 0.78, 0)[1] + 0.046, z + d * 0.3], 2, 0.009, '#3d3a34');
  }
  // foredeck
  const deck: [number, number][] = [];
  for (let i = 0; i <= 6; i += 1) { const p = hullPoint(0.8 + (i / 6) * 0.2, 1, 0.02); deck.push([p[0], p[2]]); }
  const ds = new THREE.Shape([...deck, ...deck.slice().reverse().map(([x, z]) => [-x, z] as [number, number])].map(([x, z]) => new THREE.Vector2(x, -z)));
  const dg = new THREE.ShapeGeometry(ds);
  dg.rotateX(-H);
  const dp = dg.getAttribute('position');
  for (let i = 0; i < dp.count; i += 1) dp.setY(i, lines(clamp((dp.getZ(i) + 2) / 4.15, 0, 1)).sheer - 0.01);
  dg.computeVertexNormals();
  b.add(dg, 'wood', planks('#a07c4c', 'x', 0.1));
  // painted eye on each bow, against the evil eye
  for (const s of [-1, 1]) {
    const p = hullPoint(0.86, 0.72, 0);
    const q = hullPoint(0.9, 0.72, 0);
    const yaw = Math.atan2(q[2] - p[2], (p[0] - q[0]));
    for (const [r, c, o] of [[0.075, '#f0e8d2', 0.02], [0.045, '#1f3c5a', 0.026], [0.02, '#0c0c0c', 0.031]] as const) b.add(new THREE.CircleGeometry(r, n ? 16 : 8), 'paint', c, [s * (p[0] + o), p[1], p[2] + o * 0.6], [0, s * (Math.PI / 2 - (H - yaw)), 0], [1.5, 1, 1]);
  }
  if (n) {
    // the fisherman's things: net with cork floats, rope, basket, grapnel, lantern on a pole
    b.add(sculpt([{ a: [-0.2, 0.24, 0.2], ra: 0.17, s: [1.3, 0.65, 1.1] }, { a: [0.1, 0.25, 0.28], ra: 0.17, k: 0.1, s: [1.2, 0.75, 1] }, { a: [0.02, 0.33, 0.12], ra: 0.12, k: 0.1, s: [1.4, 0.7, 1] }], 0.045), 'wool', (p, c) => c.set('#9c8a62').multiplyScalar(0.72 + 0.4 * Math.abs(Math.sin(p.x * 70 + p.y * 30) * Math.sin(p.z * 70 - p.y * 30))));
    for (let k = 0; k < 9; k += 1) b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 7), 'wood', k % 3 ? '#c79a5e' : '#b5472f', [-0.3 + k * 0.075, 0.33 + 0.05 * Math.sin(k * 1.9), 0.2 + 0.13 * Math.sin(k * 2.3)], [k, k * 2, 0]);
    const coil: V[] = Array.from({ length: 64 }, (_, i) => [Math.cos(i * 0.5) * (0.17 - i * 0.0012), 0.2 + i * 0.0014, 1.25 + Math.sin(i * 0.5) * (0.17 - i * 0.0012)]);
    b.pipe(coil, 0.014, 'wool', '#b79f6e', 5);
    b.pipe([[0.12, 0.95, 2.1], [0.2, 0.9, 1.9], [0.1, 0.6, 1.5], [0.12, 0.29, 1.35]], 0.012, 'wool', '#b79f6e', 5);
    b.turned([[0.001, 0], [0.13, 0.005], [0.17, 0.12], [0.18, 0.2], [0.165, 0.2], [0.15, 0.1], [0.001, 0.04]], [0.28, 0.18, -1.05], 'wool', (p, c) => c.set('#b8914f').multiplyScalar(0.75 + 0.35 * Math.abs(Math.sin(p.y * 90 + Math.atan2(p.x - 0.28, p.z + 1.05) * 8))), 16, 'y');
    for (let k = 0; k < 5; k += 1) b.add(sculpt([{ a: [0, 0, -0.07], b: [0, 0, 0.06], ra: 0.012, rb: 0.022, s: [0.6, 1, 1] }, { a: [0, 0, 0.1], ra: 0.02, k: 0.02, s: [0.25, 1.3, 1] }], 0.014), 'metal', '#a9b4b8', [0.22 + (k % 3) * 0.055, 0.31 + k * 0.008, -1.08 + (k % 2) * 0.07], [0, k * 1.3, H]);
    for (let k = 0; k < 4; k += 1) b.pipe([[-0.22, 0.24, 1.05], [-0.22 + Math.cos(k * H) * 0.09, 0.2, 1.05 + Math.sin(k * H) * 0.09], [-0.22 + Math.cos(k * H) * 0.13, 0.27, 1.05 + Math.sin(k * H) * 0.13]], 0.012, 'metal', '#4a4640', 5);
    b.pipe([[-0.22, 0.22, 1.05], [-0.12, 0.42, 0.92]], 0.013, 'metal', '#4a4640', 5);
  }
  b.pipe([[-0.4, 0.4, -1.75], [-0.4, 1.35, -1.8], [-0.4, 1.42, -1.72]], 0.016, 'wood', '#6b4a2c', 6);
  b.turned([[0.03, -0.09], [0.05, -0.08], [0.05, -0.06], [0.035, -0.05]], [-0.4, 1.31, -1.7], 'metal', '#8a7444', 10, 'y');
  b.turned([[0.034, -0.05], [0.046, 0], [0.034, 0.05]], [-0.4, 1.31, -1.7], 'lamp', '#ffb85a', 10, 'y');
  b.turned([[0.05, 0.05], [0.05, 0.062], [0.001, 0.1]], [-0.4, 1.31, -1.7], 'metal', '#8a7444', 10, 'y');
  // rudder, hung on the stern
  b.on(PART.rudder, [0, 0.4, -2.03], [0, 1, 0]);
  b.plate([[-2.05, 0.04], [-2.04, 0.75], [-2.12, 0.78], [-2.18, 0.6], [-2.34, 0.4], [-2.38, 0.08]], 0, 0.035, 'wood', worn('#2f74a3', 0.4));
  b.pipe([[0, 0.74, -2.1], [0, 0.8, -1.9], [0, 0.82, -1.5]], 0.02, 'wood', '#a5793f');
  // oars: loom, leather at the lock, blade
  for (const s of [-1, 1]) {
    const lock: V = [s * 0.8, 0.64, -0.2];
    b.on(PART.none).box(0.05, 0.06, 0.12, [s * 0.79, 0.61, -0.2], 'wood', '#6b4a2c');
    if (n) for (const z of [-0.05, 0.05]) b.rod('y', 0.011, 0.12, [s * 0.79, 0.68, -0.2 + z], 'wood', '#5a3c22', 6);
    b.on(s < 0 ? PART.oarL : PART.oarR, lock, [0, 0, s]);
    const at = (d: number, dy = 0): V => [lock[0] + s * d, lock[1] + 0.03 - d * 0.3 + dy, lock[2]];
    b.add(tube([at(-0.55), at(-0.4), at(0), at(0.9), at(1.1)], [0.017, 0.022, 0.026, 0.021, 0.018], n ? 8 : 5), 'wood', '#b08a52');
    b.add(tube([at(-0.09), at(0.09)], [0.031, 0.031], n ? 8 : 5), 'leather', '#4a2c1a');
    b.add(tube([at(1.05), at(1.2), at(1.42), at(1.62), at(1.66)], [[0.02, 0.018], [0.05, 0.014], [0.072, 0.011], [0.07, 0.01], [0.05, 0.008]], n ? 10 : 6, true, new THREE.Vector3(0, 1, 0)), 'wood', (p, c) => c.set(Math.abs(p.x) > 2.18 ? '#c23a2c' : '#b08a52'));
  }
  b.on(PART.none);
}

// ---------------------------------------------------------------- the train

const IRON = '#2b2c30';
function buffers(b: Bench, z: number, dir: number, y = 0.86): void {
  b.box(2.2, 0.3, 0.1, [0, y, z], 'paint', worn('#8d2a20', 0.6));
  for (const s of [-1, 1]) {
    b.turned([[0.12, 0], [0.09, 0.1], [0.075, 0.24], [0.06, 0.24]], [s * 0.72, y, z + dir * 0.05], 'metal', IRON, 12, 'z');
    b.turned([[0.001, 0.02], [0.17, 0], [0.17, -0.03], [0.05, -0.04]].map(([r, h]) => [r, dir * h] as [number, number]), [s * 0.72, y, z + dir * 0.32], 'metal', '#4b4c50', 16, 'z');
  }
  if (b.near) {
    b.pipe([[0, y - 0.03, z], [0, y - 0.06, z + dir * 0.2], [0, y + 0.02, z + dir * 0.28], [0, y + 0.07, z + dir * 0.2]], 0.026, 'metal', '#4b4c50');
    for (let k = 0; k < 4; k += 1) b.add(new THREE.TorusGeometry(0.045, 0.012, 5, 10), 'metal', '#5a5a5c', [0.14, y - 0.1 - k * 0.07, z + dir * 0.09], [0, (k % 2) * H, 0], [0.7, 1, 1]);
    for (const s of [-1, 1]) b.rivets([s * 0.2, y + 0.1, z + dir * 0.055], [s * 1.02, y + 0.1, z + dir * 0.055], 6, 0.016, '#6b2219');
  }
}
/** A spoked wheel with its flange; `crank` adds the pin boss and the balance weight. */
function railWheel(b: Bench, at: V, r: number, crank: number, hex: string): void {
  const s = Math.sign(at[0]);
  b.turned([[r * 0.8, -0.05], [r, -0.05], [r, 0.03], [r * 0.8, 0.05]], at, 'metal', '#6d6b66', 24, 'x');
  b.turned([[r * 0.98, -s * 0.05], [r * 1.09, -s * 0.05], [r * 1.09, -s * 0.075], [r * 0.8, -s * 0.075]].map(([a, y]) => [a, y] as [number, number]), at, 'metal', '#57554f', 24, 'x');
  if (!b.near) {
    b.turned([[0.001, 0.02 * s], [r * 0.82, 0.02 * s]], at, 'paint', hex, 12, 'x', s);
    return;
  }
  b.rod('x', r * 0.17, 0.12, at, 'paint', hex, 12);
  for (let k = 0; k < 10; k += 1) {
    const a = (k / 10) * Math.PI * 2;
    b.box(0.035, r * 0.7, r * 0.075, [at[0], at[1] + Math.cos(a) * r * 0.48, at[2] + Math.sin(a) * r * 0.48], 'paint', hex, [a, 0, 0], 0.008);
  }
  if (crank) {
    b.rod('x', r * 0.12, 0.17, [at[0] + s * 0.03, at[1] - crank, at[2]], 'metal', '#8d8a82', 10);
    b.add(new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.05, 12, 1, false, -0.6, 1.2), 'paint', hex, [at[0] + s * 0.01, at[1], at[2]], [0, 0, -H]);
  }
}
/** Two axles, their boxes and leaf springs under a wagon. */
function running(b: Bench): void {
  for (const z of [-2.4, 2.4]) {
    b.on(PART.wheels, [0, 0.45, z]);
    b.rod('x', 0.05, 1.8, [0, 0.45, z], 'metal', IRON, 8);
    for (const s of [-1, 1]) railWheel(b, [s * 0.86, 0.45, z], 0.45, 0, '#3a3a3c');
    b.on(PART.none);
    for (const s of [-1, 1]) {
      b.box(0.1, 0.2, 0.22, [s * 0.98, 0.46, z], 'metal', worn(IRON, 0.7));
      if (b.near) for (let k = 0; k < 4; k += 1) b.pipe([[s * 0.98, 0.69 - k * 0.022, z - 0.5 + k * 0.1], [s * 0.98, 0.6 - k * 0.022, z], [s * 0.98, 0.69 - k * 0.022, z + 0.5 - k * 0.1]], 0.014, 'metal', '#403f3d', 4);
    }
  }
}

function loco(b: Bench): void {
  const n = b.near;
  const black = worn('#25262b', 0.5, 0.2);
  const green = worn('#23452f', 0.6);
  const brass = '#c79a45';
  const y = 1.72;
  // boiler with its bands, the smokebox and its door
  b.turned([[0.001, -1.1], [0.74, -1.1], [0.75, -1.05], [0.75, 1.75], [0.001, 1.75]], [0, y, 0], 'paint', green, 30);
  for (const z of [-0.9, -0.1, 0.7, 1.5]) b.turned([[0.752, -0.025], [0.768, -0.025], [0.768, 0.025], [0.752, 0.025]], [0, y, z], 'metal', brass, 30);
  b.turned([[0.77, 0], [0.79, 0.02], [0.79, 1.18], [0.76, 1.24], [0.6, 1.25], [0.55, 1.3], [0.3, 1.36], [0.001, 1.38]], [0, y, 1.75], 'metal', black, 30);
  if (n) {
    for (let k = 0; k < 24; k += 1) b.rivets([Math.sin(k * 0.2618) * 0.7, y + Math.cos(k * 0.2618) * 0.7, 2.995], [0, 0, 0], 1, 0.016, '#34353a');
    for (const yy of [-0.22, 0.22]) b.box(0.9, 0.05, 0.03, [0.16, y + yy, 3.09], 'metal', black);
    b.rod('z', 0.05, 0.12, [0, y, 3.16], 'metal', brass, 10);
    for (const a of [0.4, 2.2]) b.pipe([[0, y, 3.2], [Math.cos(a) * 0.2, y + Math.sin(a) * 0.2, 3.2]], 0.014, 'metal', '#a8a69f', 5);
  }
  // chimney (its top at y 3.25), dome, sand box, safety valves, whistle
  b.turned([[0.36, -0.5], [0.27, -0.38], [0.21, -0.2], [0.2, 0.3], [0.26, 0.42], [0.3, 0.45], [0.3, 0.5], [0.22, 0.5], [0.17, 0.3]], [0, 2.75, 2.4], 'metal', (p, c) => c.set(p.y > 3.12 ? '#a86a3c' : '#25262b'), 20, 'y');
  b.turned([[0.4, -0.28], [0.3, -0.16], [0.29, 0.1], [0.2, 0.26], [0.001, 0.31]], [0, 2.66, 0.95], 'metal', brass, 20, 'y');
  b.turned([[0.36, -0.24], [0.27, -0.14], [0.27, 0.08], [0.1, 0.16], [0.001, 0.17]], [0, 2.62, 1.75], 'paint', green, 18, 'y');
  for (const x of [-0.09, 0.09]) b.rod('y', 0.045, 0.28, [x, 2.55, -0.2], 'metal', brass, 8);
  b.rod('y', [0.045, 0.03], 0.2, [0.3, 2.5, -0.55], 'metal', brass, 8);
  // frame, running boards, side tanks
  b.box(1.5, 0.34, 6.7, [0, 0.78, 0], 'metal', black);
  for (const s of [-1, 1]) {
    b.box(0.5, 0.05, 4.7, [s * 0.86, 1.13, 0.75], 'metal', black);
    b.box(0.42, 0.62, 2.0, [s * 0.86, 1.47, 0.1], 'paint', green, undefined, 0.04);
    if (n) {
      b.rivets([s * 1.075, 1.72, -0.82], [s * 1.075, 1.72, 1.02], 14, 0.012, '#31573d');
      b.rivets([s * 1.075, 1.22, -0.82], [s * 1.075, 1.22, 1.02], 14, 0.012, '#31573d');
      b.box(0.012, 0.16, 0.7, [s * 1.078, 1.5, 0.1], 'metal', brass);
      // handrail on its stanchions, sandpipes, steps
      b.pipe([[s * 0.8, 2.0, -0.95], [s * 0.8, 2.02, 1.2], [s * 0.8, 2.0, 2.9]], 0.016, 'metal', '#b9b6ad', 6);
      for (const z of [-0.6, 0.4, 1.4, 2.4]) b.pipe([[s * 0.7, 1.98, z], [s * 0.8, 2.01, z]], 0.014, 'metal', brass, 5);
      b.pipe([[s * 0.24, 2.6, 1.75], [s * 0.7, 2.2, 1.7], [s * 0.82, 1.2, 1.4], [s * 0.86, 0.35, 1.1]], 0.018, 'metal', black, 5);
      for (const yy of [0.36, 0.64]) b.box(0.32, 0.03, 0.2, [s * 1.0, yy, -1.2], 'metal', '#4b4c50');
      for (const z of [-1.3, -1.1]) b.box(0.02, 0.7, 0.03, [s * 1.1, 0.68, z], 'metal', IRON);
    }
    // cylinder, piston rod and crosshead at the front
    b.rod('z', 0.24, 0.85, [s * 0.98, 0.72, 3.0], 'metal', black, 18);
    b.rod('z', 0.25, 0.05, [s * 0.98, 0.72, 3.44], 'metal', '#5a5a5c', 18);
    b.box(0.3, 0.24, 0.7, [s * 0.98, 1.0, 3.0], 'metal', black);
    b.box(0.06, 0.05, 0.9, [s * 1.0, 0.86, 2.2], 'metal', '#8d8a82');
  }
  // four coupled axles; the rods ride on pins `c` below the axle
  const c = 0.2;
  const zs = [-2.4, -0.8, 0.8, 2.4];
  for (const z of zs) {
    b.on(PART.wheels, [0, 0.5, z]);
    b.rod('x', 0.07, 1.7, [0, 0.5, z], 'metal', IRON, 8);
    for (const s of [-1, 1]) railWheel(b, [s * 0.86, 0.5, z], 0.5, c, '#8d2a20');
  }
  b.on(PART.rod, [0, 0.5, 0], [0, -c, 0]);
  for (const s of [-1, 1]) {
    b.box(0.035, 0.09, 4.8, [s * 1.0, 0.5 - c, 0], 'metal', '#a5a29a');
    for (const z of zs) b.rod('x', 0.085, 0.05, [s * 1.0, 0.5 - c, z], 'metal', '#b8b4a8', 12);
    b.box(0.03, 0.08, 1.9, [s * 1.05, 0.5 - c + 0.02, 1.75], 'metal', '#b8b4a8', [-0.03, 0, 0]);
  }
  b.on(PART.none);
  // cab: panelled sides, windows, a rolled roof; coal in the bunker behind
  b.box(2.02, 1.8, 1.75, [0, 1.95, -2.0], 'paint', green, undefined, 0.03);
  for (const s of [-1, 1]) {
    b.box(0.03, 0.62, 0.72, [s * 1.02, 2.35, -1.75], 'metal', brass);
    b.box(0.03, 0.54, 0.64, [s * 1.028, 2.35, -1.75], 'lamp', '#d89a4a');
    b.box(0.03, 0.62, 0.4, [s * 1.02, 2.35, -2.5], 'metal', brass);
    b.box(0.03, 0.54, 0.32, [s * 1.028, 2.35, -2.5], 'lamp', '#d89a4a');
    b.rod('z', 0.2, 0.03, [s * 0.72, 2.45, -1.115], 'metal', brass, 16);
    b.rod('z', 0.16, 0.035, [s * 0.72, 2.45, -1.11], 'lamp', '#d89a4a', 16);
    if (n) {
      b.pipe([[s * 1.06, 1.2, -1.22], [s * 1.08, 1.3, -1.22], [s * 1.08, 2.4, -1.22], [s * 1.06, 2.5, -1.22]], 0.015, 'metal', '#b9b6ad', 6);
      b.rivets([s * 1.02, 1.12, -2.8], [s * 1.02, 1.12, -1.2], 12, 0.012, '#31573d');
      b.rivets([s * 1.02, 1.95, -2.8], [s * 1.02, 1.95, -1.2], 12, 0.012, '#31573d');
      b.box(0.02, 0.24, 0.56, [s * 1.022, 1.5, -2.0], 'metal', brass).box(0.02, 0.18, 0.5, [s * 1.03, 1.5, -2.0], 'paint', '#8d2a20');
    }
  }
  b.vault(1.75, 2.2, 2.74, 2.15, -1.98, 'metal', worn('#2a2b30', 0, 0.2));
  b.box(1.9, 0.6, 0.62, [0, 1.35, -3.15], 'paint', green);
  if (n) for (let k = 0; k < 34; k += 1) b.add(new THREE.IcosahedronGeometry(0.07 + 0.05 * Math.abs(Math.sin(k * 5.3)), 0), 'metal', k % 3 ? '#17171a' : '#25262b', [0.85 * Math.sin(k * 2.4), 1.66 + 0.1 * Math.abs(Math.sin(k * 1.7)), -3.15 + 0.22 * Math.sin(k * 3.9)], [k, k * 2, k * 3]);
  else b.box(1.7, 0.14, 0.5, [0, 1.68, -3.15], 'metal', '#1a1a1d');
  buffers(b, 3.5, 1);
  buffers(b, -3.42, -1);
  // lamps
  for (const s of [-1, 1]) {
    b.box(0.2, 0.24, 0.18, [s * 0.75, 1.18, 3.45], 'metal', IRON);
    b.turned([[0.001, 0.03], [0.08, 0.02], [0.095, 0]], [s * 0.75, 1.2, 3.545], 'lamp', '#ffe2a0', 14);
  }
  // cowcatcher
  for (let k = 0; k < (n ? 11 : 5); k += 1) {
    const x = (k / (n ? 10 : 4) - 0.5) * 1.9;
    b.pipe([[x * 0.75, 0.7, 3.55], [x, 0.14, 4.1 - Math.abs(x) * 0.35]], 0.022, 'metal', worn('#8d2a20', 0.6), 5);
  }
  b.pipe([[-0.98, 0.14, 3.76], [0, 0.14, 4.12], [0.98, 0.14, 3.76]], 0.03, 'metal', worn('#8d2a20', 0.6), 5);
}

function flat(b: Bench): void {
  const n = b.near;
  running(b);
  b.box(1.9, 0.2, 7.1, [0, 0.78, 0], 'metal', worn('#3a342d', 0.7));
  const deck = planks('#7d6448', 'z', 0.24);
  if (n) for (let k = 0; k < 30; k += 1) b.box(2.1, 0.06, 0.225, [0, 0.92, -3.48 + k * 0.24], 'wood', deck, undefined, 0.008);
  else b.box(2.1, 0.06, 7.2, [0, 0.92, 0], 'wood', deck);
  for (const s of [-1, 1]) for (const z of [-3.2, -1.1, 1.1, 3.2]) b.box(0.06, 0.6, 0.08, [s * 1.06, 1.12, z], 'wood', worn('#5e4630', 0.9));
  // crates: boards, corner battens, rope handles
  const crate = (x: number, z: number, w: number, h: number, d: number, turn: number, y0 = 0.95) => {
    const q = new THREE.Euler(0, turn, 0);
    const at = (dx: number, dy: number, dz: number): V => { const v = new THREE.Vector3(dx, 0, dz).applyEuler(q); return [x + v.x, y0 + dy, z + v.z]; };
    const wood = planks('#8d6f45', 'y', 0.12);
    b.box(w, h, d, at(0, h / 2, 0), 'wood', wood, [0, turn, 0]);
    if (n) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.box(0.07, h + 0.01, 0.03, at((sx * (w - 0.07)) / 2, h / 2, (sz * d) / 2 + sz * 0.012), 'wood', '#6d5232', [0, turn, 0]);
      b.box(0.03, 0.07, d, at((sx * w) / 2 + sx * 0.012, sz > 0 ? h - 0.05 : 0.05, 0), 'wood', '#6d5232', [0, turn, 0]);
      b.box(w, 0.07, 0.03, at(0, sx > 0 ? h - 0.05 : 0.05, (sz * d) / 2 + sz * 0.012), 'wood', '#6d5232', [0, turn, 0]);
    }
  };
  crate(-0.4, 1.5, 1, 0.7, 1.2, 0.03);
  crate(0.42, -0.8, 1, 0.7, 1.2, -0.05);
  crate(0.45, 1.55, 0.6, 0.45, 0.7, 0.2);
  crate(0.4, -0.75, 0.6, 0.4, 0.7, 0.25, 1.65);
  // sacks of grain, sagging on one another
  const sacks = [[-0.45, 1.1, -0.35, 0.1], [-0.45, 1.1, 0.15, -0.1], [-0.42, 1.36, -0.1, 0.4], [-0.5, 1.1, -0.9, 0.3], [-0.45, 1.34, -0.65, -0.2]];
  for (const [x, y, z, r] of sacks) b.add(n ? sculpt([{ a: [-0.2, 0, 0], b: [0.2, 0, 0], ra: 0.17, rb: 0.17, s: [1, 0.82, 1.15] }, { a: [0.36, 0.04, 0], ra: 0.05, k: 0.12 }, { a: [-0.3, -0.03, 0.12], ra: 0.05, k: 0.1 }, { a: [-0.3, -0.03, -0.12], ra: 0.05, k: 0.1 }], 0.06) : new THREE.SphereGeometry(0.2, 6, 4).scale(1.7, 0.8, 1.1), 'wool', (p, c) => c.set('#b39a6c').multiplyScalar(0.85 + 0.2 * noise(p)), [x, y, z], [0, r, 0]);
  // drums with rolled hoops, one lying down and chocked
  const drum = (at: V, axis: 'y' | 'x', hex: string) => b.turned([[0.001, -0.44], [0.29, -0.44], [0.31, -0.46], [0.31, -0.44], [0.3, -0.42], [0.3, -0.16], [0.318, -0.14], [0.3, -0.12], [0.3, 0.12], [0.318, 0.14], [0.3, 0.16], [0.3, 0.42], [0.31, 0.44], [0.31, 0.46], [0.29, 0.44], [0.001, 0.44]], at, 'paint', worn(hex, 1.3), 20, axis);
  drum([-0.5, 1.41, -2.1], 'y', '#4d5a3c');
  drum([0.2, 1.41, -2.25], 'y', '#8a4a2a');
  drum([-0.05, 1.41, -2.95], 'y', '#4d5a3c');
  if (n) {
    b.pipe([[-1.05, 0.98, -2.5], [-0.7, 1.9, -2.5], [0.4, 1.9, -2.6], [1.05, 0.98, -2.5]], 0.014, 'wool', '#a98f5e', 5);
    b.pipe([[-1.05, 0.98, 1.5], [-0.92, 1.67, 1.5], [0.1, 1.67, 1.5], [0.75, 1.42, 1.5], [1.05, 0.98, 1.5]], 0.014, 'wool', '#a98f5e', 5);
    b.pipe([[0.8, 0.9, 3.5], [0.8, 1.6, 3.5]], 0.022, 'metal', IRON).add(new THREE.TorusGeometry(0.2, 0.018, 6, 18), 'metal', IRON, [0.8, 1.6, 3.5], [H, 0, 0]);
  }
  buffers(b, 3.6, 1);
  buffers(b, -3.6, -1);
}

function coach(b: Bench): void {
  const n = b.near;
  running(b);
  b.box(2.0, 0.22, 7.1, [0, 0.82, 0], 'metal', worn(IRON, 0.7));
  const green = worn('#2c5a45', 0.4);
  const cream = worn('#d9caa2', 0);
  const len = 6.2;
  b.box(2.26, 0.86, len, [0, 1.36, 0], 'paint', green, undefined, 0.02);
  b.box(2.24, 1.1, len, [0, 2.3, 0], 'paint', cream, undefined, 0.02);
  for (const s of [-1, 1]) {
    b.box(0.03, 0.05, len, [s * 1.135, 1.8, 0], 'wood', '#8c6a34');
    b.box(0.03, 0.05, len, [s * 1.135, 2.78, 0], 'wood', '#8c6a34');
    for (let k = 0; k < 7; k += 1) {
      const z = -2.61 + k * 0.87;
      b.box(0.03, 0.74, 0.64, [s * 1.122, 2.28, z], 'wood', '#6b4a28', undefined, 0.02);
      b.box(0.03, 0.62, 0.52, [s * 1.132, 2.28, z], 'lamp', (p, c) => c.set(p.y > 2.46 || Math.abs(p.z - z) > 0.19 ? '#a8512f' : '#b98a48'));
      if (n) {
        b.box(0.03, 0.025, 0.52, [s * 1.142, 2.4, z], 'wood', '#6b4a28', undefined, 0);
        b.box(0.02, 0.62, 0.7, [s * 1.132, 1.36, z], 'paint', worn('#356a52', 0.4), undefined, 0.008);
        b.box(0.02, 0.96, 0.03, [s * 1.128, 2.28, z + 0.435], 'wood', '#8c6a34', undefined, 0);
      }
    }
    // truss rods and footboard
    b.pipe([[s * 0.85, 0.72, -2.2], [s * 0.85, 0.4, -0.7], [s * 0.85, 0.4, 0.7], [s * 0.85, 0.72, 2.2]], 0.018, 'metal', IRON);
    b.box(0.24, 0.03, 6.4, [s * 1.18, 0.62, 0], 'wood', worn('#5e4630', 0.9));
  }
  // clerestory roof
  const arch = (r: number, w: number, y: number, l: number, hex: string) => {
    b.vault(r, w, y, l, 0, 'metal', worn(hex, 0, 0.2));
  };
  arch(2.6, 2.44, 2.84, 7.3, '#6a6a66');
  b.box(1.1, 0.24, 5.8, [0, 3.16, 0], 'paint', cream);
  if (n) for (const s of [-1, 1]) for (let k = 0; k < 7; k += 1) b.box(0.02, 0.13, 0.5, [s * 0.553, 3.18, -2.4 + k * 0.8], 'lamp', '#b98a48', undefined, 0);
  arch(1.3, 1.26, 3.27, 6.0, '#6a6a66');
  if (n) for (const z of [-2, 0, 2]) b.turned([[0.08, 0], [0.08, 0.1], [0.14, 0.12], [0.001, 0.2]], [0, 3.42, z], 'metal', '#4b4c50', 10, 'y');
  // end platforms with rails, doors
  for (const d of [-1, 1]) {
    b.box(0.72, 1.7, 0.04, [0, 1.85, d * (len / 2 + 0.01)], 'wood', '#5a3c22');
    b.box(0.46, 0.6, 0.05, [0, 2.3, d * (len / 2 + 0.012)], 'lamp', '#b98a48');
    b.box(2.0, 0.05, 0.46, [0, 0.95, d * 3.35], 'wood', planks('#7d6448', 'x', 0.14));
    for (const s of [-1, 1]) {
      b.pipe([[s * 0.98, 0.95, d * 3.54], [s * 0.98, 2.8, d * 3.54]], 0.022, 'metal', IRON, 6);
      b.pipe([[s * 0.42, 1.82, d * 3.54], [s * 0.98, 1.82, d * 3.54]], 0.018, 'metal', '#c79a45', 6);
      if (n) for (let k = 0; k < 5; k += 1) b.pipe([[s * (0.46 + k * 0.12), 0.97, d * 3.54], [s * (0.46 + k * 0.12), 1.82, d * 3.54]], 0.01, 'metal', IRON, 4);
    }
  }
  buffers(b, 3.58, 1);
  buffers(b, -3.58, -1);
}

// ---------------------------------------------------------------- the plane

/** Height of the wing's skin over its chord line: a thick, cambered section. `t`: 0 leading edge .. 1 trailing. */
const foil = (t: number, top: boolean) => {
  const thick = 0.24 * (1.4845 * Math.sqrt(t) - 0.63 * t - 1.758 * t * t + 1.4215 * t ** 3 - 0.5075 * t ** 4);
  const camber = 0.09 * (1 - (2 * t - 0.8) ** 2 / 1.44);
  return camber + (top ? thick : -thick * 0.72);
};
/** A skin over a wing section from x0 to x1, between fractions of the chord; ribs show through the fabric. */
function wing(b: Bench, x0: number, x1: number, from: number, to: number, chord: number, lead: number, y: number, scale: number, paint: Paint, spanSeg: number): void {
  const ring = b.near ? 11 : 4;
  const span = b.near ? spanSeg : Math.max(1, Math.ceil(spanSeg / 6));
  const pos: number[] = [];
  const uv: number[] = [];
  const ix: number[] = [];
  const loop: [number, boolean][] = [];
  for (let i = 0; i <= ring; i += 1) loop.push([from + (to - from) * (1 - i / ring) ** 1.6, true]);
  for (let i = 0; i <= ring; i += 1) loop.push([from + (to - from) * (i / ring) ** 1.6, false]);
  loop.push(loop[0]);
  for (let j = 0; j <= span; j += 1) {
    const x = x0 + ((x1 - x0) * j) / span;
    const sag = b.near && j % 2 ? 0.006 : 0; // the fabric sinks between the ribs
    for (const [t, top] of loop) {
      const s = sag * Math.sin(Math.PI * clamp((t - from) / (to - from || 1), 0, 1)) * (top ? -1 : 1);
      pos.push(x, y + foil(t, top) * chord * scale + s, lead - t * chord);
      uv.push(x, t * chord);
    }
  }
  const w = loop.length;
  for (let j = 0; j < span; j += 1) for (let i = 0; i < w - 1; i += 1) {
    const q = j * w + i;
    ix.push(q, q + 1, q + w, q + 1, q + w + 1, q + w);
  }
  // tips
  for (const j of [0, span]) {
    const c = pos.length / 3;
    pos.push(j ? x1 : x0, y + 0.05 * chord * scale, lead - ((from + to) / 2) * chord);
    uv.push(0, 0);
    for (let i = 0; i < w - 1; i += 1) ix.push(...(j ? [c, j * w + i, j * w + i + 1] : [c, i + 1, i]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  b.add(g, 'cotton', paint);
}

function plane(b: Bench): void {
  const n = b.near;
  const khaki = worn('#7f7a52', 0.9);
  const steel = '#3f4042';
  // fuselage: rounded box sections, engine cowl to sternpost, longerons showing through the fabric
  const st: [number, number, number, number][] = [ // z, half width, bottom, top
    [2.42, 0.24, 1.36, 1.82], [2.3, 0.34, 1.24, 1.94], [1.9, 0.4, 1.12, 1.99], [1.55, 0.42, 1.06, 2.0], [1.3, 0.43, 1.03, 1.72], [0.2, 0.43, 1.03, 1.72], [-0.2, 0.4, 1.07, 2.16], [-1.0, 0.33, 1.16, 2.02], [-2.2, 0.22, 1.32, 1.86], [-3.2, 0.12, 1.48, 1.74], [-3.75, 0.05, 1.55, 1.7],
  ];
  const seg = n ? 24 : 8;
  const pos: number[] = [];
  const uv: number[] = [];
  const ix: number[] = [];
  for (const [z, hw, lo, hi] of st) for (let i = 0; i <= seg; i += 1) {
    const a = (i / seg) * Math.PI * 2;
    const p = z > 1.4 ? 0.75 : 0.5;
    const c = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** p;
    const s = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** p;
    pos.push(c * hw, (lo + hi) / 2 + (s * (hi - lo)) / 2, z);
    uv.push(z, i / seg);
  }
  for (let j = 0; j < st.length - 1; j += 1) for (let i = 0; i < seg; i += 1) {
    const q = j * (seg + 1) + i;
    ix.push(q, q + seg + 1, q + 1, q + 1, q + seg + 1, q + seg + 2);
  }
  const nose = pos.length / 3;
  pos.push(0, 1.6, 2.46);
  uv.push(0, 0);
  for (let i = 0; i < seg; i += 1) ix.push(nose, i, i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  b.add(g, 'paint', (p, c, nn) => {
    (khaki as Exclude<Paint, string>)(p, c, nn);
    if (p.z > 1.4) c.lerp(new THREE.Color('#5f5f55'), 0.45);
  });
  for (const s of [-1, 1]) {
    // exhaust stubs, louvres, panel fasteners
    if (n) {
      for (let k = 0; k < 4; k += 1) b.pipe([[s * 0.36, 1.32, 2.12 - k * 0.17], [s * 0.46, 1.27, 2.08 - k * 0.17], [s * 0.49, 1.22, 2.0 - k * 0.17]], 0.03, 'metal', '#6b4630', 7);
      for (let k = 0; k < 5; k += 1) b.box(0.02, 0.012, 0.3, [s * 0.402, 1.55 + k * 0.05, 1.85], 'metal', '#33342f', undefined, 0);
      b.rivets([s * 0.42, 1.92, 1.5], [s * 0.42, 1.1, 1.5], 9, 0.011, '#97937c');
      // stringers under the fabric
      for (const y of [1.35, 1.62]) b.pipe([[s * 0.405, y, -0.25], [s * 0.335, y + 0.04, -1.0], [s * 0.222, y + 0.08, -2.2], [s * 0.115, y + 0.1 - (y - 1.35) * 0.3, -3.2]], 0.008, 'cotton', khaki, 4);
    }
    roundel(b, [s * 0.315, 1.62, -1.25], 0.2, [0, s * (H + 0.09), 0]);
  }
  // the glasshouse: panes bulging past the fuselage so the crew can look straight down, and its frame
  const glass = '#526468';
  for (const s of [-1, 1]) {
    const col: V[] = [[s * 0.42, 1.7, 1.3], [s * 0.42, 1.7, -0.2], [s * 0.56, 2.02, -0.16], [s * 0.56, 2.02, 1.06], [s * 0.42, 2.33, -0.12], [s * 0.42, 2.33, 0.9]];
    const quad = (a: V, c: V, d: V, e: V) => {
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.Float32BufferAttribute([a, c, d, a, d, e].flat(), 3));
      q.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      if (s < 0) { const p = q.getAttribute('position'); const ar = p.array as Float32Array; for (let i = 0; i < 18; i += 9) for (let k = 0; k < 3; k += 1) [ar[i + 3 + k], ar[i + 6 + k]] = [ar[i + 6 + k], ar[i + 3 + k]]; }
      q.computeVertexNormals();
      b.add(q, 'glass', glass);
    };
    quad(col[0], col[1], col[2], col[3]);
    quad(col[3], col[2], col[4], col[5]);
    const f = 0.017;
    for (const [u, v] of [[0, 1], [3, 2], [5, 4], [0, 3], [3, 5], [1, 2], [2, 4]]) b.pipe([col[u], col[v]], f, 'paint', khaki, 5);
    for (const t of n ? [0.33, 0.66] : []) {
      const mix = (u: number, v: number): V => [0, 1, 2].map((k) => col[u][k] + (col[v][k] - col[u][k]) * t) as V;
      b.pipe([mix(0, 1), mix(3, 2), mix(5, 4)], 0.012, 'paint', khaki, 5);
    }
  }
  const shield = new THREE.BufferGeometry();
  shield.setAttribute('position', new THREE.Float32BufferAttribute([-0.42, 1.7, 1.3, 0.42, 1.7, 1.3, 0.42, 2.33, 0.9, -0.42, 1.7, 1.3, 0.42, 2.33, 0.9, -0.42, 2.33, 0.9, 0.42, 1.7, 1.3, 0.56, 2.02, 1.06, 0.42, 2.33, 0.9, -0.42, 1.7, 1.3, -0.42, 2.33, 0.9, -0.56, 2.02, 1.06], 3));
  shield.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0], 2));
  shield.computeVertexNormals();
  b.add(shield, 'glass', glass);
  for (const x of [-0.14, 0.14]) b.pipe([[x, 1.71, 1.31], [x, 2.34, 0.91]], 0.012, 'paint', khaki, 5);
  // wing in fixed centre part, flaps inboard and ailerons outboard, slats along the whole leading edge
  const chord = 1.75;
  const lead = 1.55;
  const y = 2.3;
  const wp: Paint = (p, c, nn) => {
    (khaki as Exclude<Paint, string>)(p, c, nn);
    if (n && Math.abs(((p.x / 0.26 + 1000) % 1) - 0.5) > 0.46) c.multiplyScalar(0.9);
  };
  wing(b, -6.25, 6.25, 0, 0.7, chord, lead, y, 1, wp, 48);
  for (const s of [-1, 1]) {
    const hinge = (part: Part, x: number) => b.on(PART[part], [x, y + foil(0.72, false) * chord * 0.4, lead - 0.72 * chord], [1, 0, 0]);
    hinge('flaps', s * 1.8);
    wing(b, s > 0 ? 0.5 : -3.3, s > 0 ? 3.3 : -0.5, 0.72, 1, chord, lead, y, 1, wp, 10);
    b.on(PART.aileron, [s * 4.7, y + 0.06, lead - 0.72 * chord], [s, 0, 0]);
    wing(b, s > 0 ? 3.36 : -6.2, s > 0 ? 6.2 : -3.36, 0.72, 1, chord, lead, y, 1, wp, 10);
    b.on(PART.none);
    b.add(tube([[s * 0.7, y + 0.08, lead + 0.07], [s * 6.1, y + 0.08, lead + 0.07]], [[0.035, 0.1], [0.035, 0.1]], n ? 8 : 4, true, new THREE.Vector3(0, 1, 0.6).normalize()), 'metal', worn('#8c8866', 0));
    if (n) for (let k = 0; k < 6; k += 1) b.box(0.02, 0.05, 0.16, [s * (0.9 + k * 1.02), y + 0.05, lead], 'metal', steel, undefined, 0);
    // V struts with their jury strut
    for (const z of [1.1, 0.35]) b.add(tube([[s * 0.42, 1.12, 0.75], [s * 1.7, 1.75, (0.75 + z) / 2], [s * 2.9, y - 0.02, z]], [[0.02, 0.045], [0.022, 0.05], [0.018, 0.04]], n ? 8 : 4), 'paint', khaki);
    if (n) b.pipe([[s * 1.7, 1.72, 0.92], [s * 1.72, 2.26, 0.9]], 0.012, 'metal', steel, 5);
    // long-travel undercarriage: leg with oleo, V brace, wheel
    b.pipe([[s * 0.42, 1.55, 1.25], [s * 0.88, 0.36, 1.2]], 0.032, 'paint', khaki, 8);
    b.pipe([[s * 0.62, 1.03, 1.23], [s * 0.88, 0.36, 1.2]], 0.045, 'metal', steel, 8);
    for (const z of [1.5, 0.6]) b.pipe([[s * 0.3, 1.08, z], [s * 0.86, 0.34, 1.2]], 0.02, 'paint', khaki, 6);
    b.on(PART.wheels, [s * 0.97, 0.32, 1.2]);
    wheel(b, [s * 0.97, 0.32, 1.2], 0.32, 0.15, s, '#6f6b4a');
    b.on(PART.none);
    // roundels laid on the skin of the wing, above and below
    for (const top of [true, false]) for (const [k, c, lift] of [[1, '#1f3c8a', 0.006], [0.66, '#f0ede4', 0.009], [0.33, '#b52a2a', 0.012]] as const) {
      const disc = new THREE.RingGeometry(0.001, 0.46 * k, n ? 22 : 9, n ? 4 : 1);
      disc.rotateX(top ? -H : H);
      const p = disc.getAttribute('position');
      for (let i = 0; i < p.count; i += 1) {
        const z = p.getZ(i) + 0.92;
        p.setXYZ(i, p.getX(i) + s * 4.5, y + foil(clamp((lead - z) / chord, 0, 1), top) * chord + (top ? lift : -lift), z);
      }
      disc.computeVertexNormals();
      b.add(disc, 'cotton', c);
    }
  }
  // tail: tailplane on struts, elevators, fin, rudder in the three colours
  wing(b, -1.75, 1.75, 0, 0.55, 1.05, -2.85, 1.66, 0.42, khaki, 14);
  for (const s of [-1, 1]) {
    b.on(PART.elevator, [0, 1.7, -2.85 - 0.57 * 1.05], [1, 0, 0]);
    wing(b, s > 0 ? 0.1 : -1.72, s > 0 ? 1.72 : -0.1, 0.57, 1, 1.05, -2.85, 1.66, 0.42, khaki, 7);
    b.on(PART.none).pipe([[s * 0.1, 1.5, -3.2], [s * 0.95, 1.64, -3.2]], 0.014, 'metal', steel, 5);
  }
  b.plate([[-2.85, 1.72], [-3.12, 2.2], [-3.38, 2.62], [-3.55, 2.68], [-3.55, 1.6]], 0, 0.06, 'cotton', khaki);
  b.on(PART.rudder, [0, 2, -3.57], [0, 1, 0]);
  for (const [i, c] of ['#1f3c8a', '#f0ede4', '#b52a2a'].entries()) {
    const z = -3.57 - i * 0.17;
    const hi = [2.68, 2.66, 2.5, 2.2];
    const lo = [1.52, 1.52, 1.58, 1.7];
    b.plate([[z, lo[i]], [z, hi[i]], [z - 0.17, hi[i + 1]], [z - 0.17, lo[i + 1]]], 0, 0.05 - i * 0.01, 'cotton', c);
  }
  b.on(PART.none);
  b.pipe([[0, 1.5, -3.4], [0, 1.1, -3.55]], 0.025, 'metal', steel, 6);
  b.turned([[0.03, -0.035], [0.1, -0.03], [0.115, 0], [0.1, 0.03], [0.03, 0.035]], [0, 1.0, -3.58], 'rubber', '#211f1c', 14, 'x');
  if (n) {
    // aerial from mast to fin, pitot, cockpit: panel, dials, stick and seat
    b.pipe([[0, 2.42, 0.1], [0, 2.78, 0.02]], 0.014, 'metal', steel, 5).pipe([[0, 2.77, 0.02], [0, 2.67, -3.4]], 0.004, 'metal', '#25262b', 3);
    b.pipe([[-4.9, 2.36, 1.5], [-4.9, 2.34, 1.95]], 0.012, 'metal', '#b9b6ad', 5);
    b.box(0.78, 0.26, 0.03, [0, 1.62, 1.22], 'paint', '#1f201e');
    for (let k = 0; k < 6; k += 1) b.turned([[0.001, -0.012], [0.045, -0.01], [0.05, 0]], [-0.28 + k * 0.112, 1.63 + (k % 2) * 0.04, 1.203], 'glass', '#cfcab4', 12);
    b.pipe([[0, 1.08, 0.8], [0, 1.5, 0.72]], 0.014, 'metal', steel, 6).box(0.42, 0.08, 0.4, [0, 1.17, 0.32], 'leather', '#5a3a24', undefined, 0.03).box(0.42, 0.5, 0.06, [0, 1.44, 0.1], 'leather', '#5a3a24', [-0.12, 0, 0], 0.025);
    b.pipe([[0.3, 1.2, 0.5], [0.44, 1.12, 0.6]], 0.02, 'metal', steel, 5);
  }
  // propeller: carved blades with brass edges, and the spinner
  b.on(PART.prop, [0, 1.6, 2.7], [0, 0, 1]);
  for (const s of [-1, 1]) {
    const blade = tube([[s * 0.08, 1.6, 2.7], [s * 0.3, 1.6, 2.7], [s * 0.65, 1.6, 2.7], [s * 0.95, 1.6, 2.7], [s * 1.12, 1.6, 2.7]], [[0.05, 0.05], [0.09, 0.035], [0.1, 0.024], [0.075, 0.016], [0.03, 0.01]], n ? 12 : 6, true, new THREE.Vector3(0, 0, 1));
    // twisted: coarse at the root, fine at the tip
    const p = blade.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) {
      const a = s * (0.75 - 0.5 * Math.min(1, Math.abs(p.getX(i)) / 1.1));
      const dy = p.getY(i) - 1.6;
      const dz = p.getZ(i) - 2.7;
      p.setY(i, 1.6 + dy * Math.cos(a) - dz * Math.sin(a));
      p.setZ(i, 2.7 + dy * Math.sin(a) + dz * Math.cos(a));
    }
    blade.computeVertexNormals();
    b.add(blade, 'wood', (q, c) => c.set(Math.abs(q.x) > 1.02 ? '#d8b23c' : '#6a452a'));
  }
  b.turned([[0.17, -0.2], [0.165, 0], [0.12, 0.12], [0.05, 0.19], [0.001, 0.2]], [0, 1.6, 2.7], 'metal', '#8a7a48', 18);
  b.on(PART.none);
}

// ---------------------------------------------------------------- assembly

const BUILD = { jeep, boat, loco, flat, coach, plane };
export type MachineKind = keyof typeof BUILD;

export function machineGeometry(kind: MachineKind, near: boolean): THREE.BufferGeometry {
  const b = new Bench(near);
  BUILD[kind](b);
  const g = b.build('limbs');
  g.boundingSphere!.radius *= 1.15; // the oars and the propeller reach out
  return g;
}

/** One vehicle: a detailed mesh close by, a light one further off, and the angles of its moving parts. */
export class Machine {
  readonly mesh: THREE.Mesh;
  private readonly near: THREE.BufferGeometry;
  private readonly far: THREE.BufferGeometry;

  constructor(kind: MachineKind, readonly turn: Float32Array, lamp: THREE.IUniform<number>, private readonly switchAt = 30) {
    this.near = machineGeometry(kind, true);
    this.far = machineGeometry(kind, false);
    const uniforms = { uTurn: { value: turn } };
    const mat = hideMaterial({}, { limbs: true, key: 'machine', uniforms, lamp, vertexHead: HEAD, bendNormal: 'vec3 bentAt = position; drive(bentAt, objectNormal);', bendPosition: 'transformed = bentAt;' });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = `${HEAD}\n${s.vertexShader}`.replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 bentN = vec3(0.0); drive(transformed, bentN);');
    };
    depth.customProgramCacheKey = () => 'machine-depth';
    this.mesh = new THREE.Mesh(this.far, mat);
    this.mesh.name = `machine-${kind}`;
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  /** Pick the body for the distance it is seen from. */
  see(distance: number): void {
    this.mesh.geometry = distance < this.switchAt * (this.mesh.geometry === this.near ? 1.1 : 1) ? this.near : this.far;
  }
}
