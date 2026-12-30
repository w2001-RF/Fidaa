import * as THREE from 'three';
import type { CampKind } from '../game/Items';
import { createSeededRandom } from '../utils/random';
import { Bench, noise, planks, type V } from './Bench';
import { sculpt, tube, type Paint } from './Sculpt';

/** What the fidāʾī builds for a camp: each piece is made once and shared by every copy. */

const H = Math.PI / 2;
const IRON = '#3c3d40';
const mottled = (hex: string, much = 0.14, fine = 1): Paint => {
  const base = new THREE.Color(hex);
  return (p, c) => c.copy(base).multiplyScalar(1 + much * noise(p.clone().multiplyScalar(fine)));
};

/** A sheet seen from both sides: `f(u, v)` over the unit square. */
function sheet(f: (u: number, v: number) => V, nu: number, nv: number): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const half = (nu + 1) * (nv + 1);
  for (let side = 0; side < 2; side += 1) {
    for (let j = 0; j <= nv; j += 1) for (let i = 0; i <= nu; i += 1) {
      const p = f(i / nu, j / nv);
      position.push(p[0], p[1] - side * 0.012, p[2]);
      uv.push(p[0], p[2]);
    }
    for (let j = 0; j < nv; j += 1) for (let i = 0; i < nu; i += 1) {
      const a = side * half + j * (nu + 1) + i;
      const [b, c, d] = [a + 1, a + nu + 1, a + nu + 2];
      if (side) index.push(a, b, c, b, d, c);
      else index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A field stone: a ball knocked about. */
function stone(b: Bench, at: V, r: number, seed: number, hex = '#7a7066'): void {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + 0.22 * Math.sin((v.x / r) * 2.3 + seed) * Math.cos((v.z / r) * 2.9 + seed * 1.7) + 0.08 * Math.sin((v.y / r) * 5 + seed));
    p.setXYZ(i, v.x * 1.15, v.y * 0.78, v.z);
  }
  g.computeVertexNormals();
  const base = new THREE.Color(hex);
  // licked by smoke on the side of the fire
  b.add(g, 'rubber', (q, c) => c.copy(base).multiplyScalar(0.85 + 0.2 * Math.sin(seed * 3) + 0.15 * noise(q.clone().multiplyScalar(5))).multiplyScalar(Math.min(1, 0.35 + Math.max(0, Math.hypot(q.x, q.z) - 0.36) * 3)), at, [0, seed, 0]);
}

/** A split log from `a` to `z`, bark outside and pale ends. */
function log(b: Bench, a: V, z: V, r: number, hex = '#5b4330', char = false): void {
  const mid: V = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2 + r * 0.25, (a[2] + z[2]) / 2 + r * 0.3];
  const base = new THREE.Color(hex);
  b.add(tube([a, mid, z], [r, r * 1.08, r * 0.9], 9), 'wood', (p, c) => {
    c.copy(base).multiplyScalar(1 + 0.25 * noise(p.clone().multiplyScalar(6)));
    const end = Math.min(p.distanceTo(new THREE.Vector3(...a)), p.distanceTo(new THREE.Vector3(...z)));
    if (!char && end < r * 0.7) c.set('#b08a5e');
    if (char) c.multiplyScalar(0.25 + 0.75 * Math.min(1, Math.hypot(p.x, p.z) / 0.42));
  });
}

function bench(b: Bench): void {
  const rnd = createSeededRandom(7);
  // three thick boards, unevenly sawn, on splayed legs with stretchers pegged through
  for (let k = 0; k < 3; k += 1) b.box(2 + rnd() * 0.05, 0.075, 0.262, [rnd() * 0.02, 0.9 + rnd() * 0.004, (k - 1) * 0.27], 'wood', planks(['#7d5636', '#86603c', '#734d30'][k], 'z', 0.27), undefined, 0.01);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      b.add(tube([[x * 0.92, 0, z * 0.37], [x * 0.86, 0.86, z * 0.29]], [[0.05, 0.046], [0.046, 0.044]], 8), 'wood', planks('#5e3f28', 'y', 0.9));
      b.rod('x', 0.014, 0.12, [x * 0.9, 0.3, z * 0.34], 'wood', '#a57f52', 8);
    }
    b.box(0.05, 0.09, 0.72, [x * 0.9, 0.3, 0], 'wood', '#664530').box(0.06, 0.08, 0.66, [x * 0.86, 0.82, 0], 'wood', '#664530');
  }
  b.box(1.74, 0.09, 0.04, [0, 0.8, 0.31], 'wood', '#6d4a30').box(1.74, 0.09, 0.04, [0, 0.8, -0.31], 'wood', '#6d4a30');
  for (let k = 0; k < 4; k += 1) b.box(1.76, 0.028, 0.145, [0, 0.36, -0.225 + k * 0.15], 'wood', planks('#75502f', 'z', 0.15), undefined, 0.004);
  for (let k = 0; k < 3; k += 1) for (const x of [-0.86, 0.86]) for (const d of [-0.07, 0.07]) b.add(new THREE.SphereGeometry(0.008, 6, 4), 'metal', IRON, [x, 0.938, (k - 1) * 0.27 + d], undefined, [1, 0.4, 1]);
  // the vise: swivel base, fixed and sliding jaws, screw and tommy bar
  const vx = -0.68;
  b.turned([[0.085, 0], [0.085, 0.02], [0.05, 0.04], [0.045, 0.07]], [vx, 0.937, 0.26], 'metal', IRON, 16, 'y');
  b.box(0.11, 0.07, 0.15, [vx, 1.03, 0.25], 'metal', mottled('#4a5a52', 0.2, 3), undefined, 0.012);
  b.box(0.13, 0.1, 0.035, [vx, 1.075, 0.32], 'metal', '#4a5a52', undefined, 0.01).box(0.13, 0.1, 0.035, [vx, 1.075, 0.4], 'metal', '#4a5a52', undefined, 0.01);
  for (const z of [0.337, 0.383]) b.box(0.12, 0.028, 0.008, [vx, 1.108, z], 'metal', '#8f9296', undefined, 0.002);
  b.rod('z', 0.014, 0.3, [vx, 1.045, 0.42], 'metal', '#77797c', 10).rod('z', 0.024, 0.03, [vx, 1.045, 0.565], 'metal', IRON, 12).rod('x', 0.006, 0.2, [vx + 0.02, 1.045, 0.567], 'metal', '#8f9296', 8);
  for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.011, 8, 6), 'metal', '#8f9296', [vx + 0.02 + s * 0.1, 1.045, 0.567]);
  // hammer
  b.frame = new THREE.Matrix4().makeRotationY(0.5).setPosition(0.05, 0.955, -0.12);
  b.add(tube([[-0.2, 0, 0], [-0.05, 0.004, 0], [0.16, 0.002, 0]], [[0.013, 0.016], [0.0115, 0.013], [0.01, 0.012]], 10), 'wood', '#a87c4c');
  b.rod('z', 0.017, 0.09, [0.16, 0.004, 0.02], 'metal', IRON, 10).rod('z', 0.02, 0.018, [0.16, 0.004, 0.07], 'metal', '#8f9296', 12).box(0.02, 0.028, 0.06, [0.16, 0.004, -0.05], 'metal', IRON, undefined, 0.006);
  // handsaw, lying flat: toothed blade, open grip riveted on
  const lying = new THREE.Matrix4().makeRotationY(-0.12).setPosition(0.5, 0.942, 0.12);
  b.frame = lying.clone().multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  const teeth: [number, number][] = [[-0.26, -0.055], [0.28, -0.012]];
  for (let k = 40; k >= 0; k -= 1) teeth.push([-0.26 + k * 0.0135, k % 2 ? 0.054 : 0.047]);
  b.plate(teeth, 0, 0.0018, 'metal', '#a9adb0');
  b.plate([[-0.22, -0.06], [-0.22, 0.05], [-0.36, 0.065], [-0.39, 0.04], [-0.37, -0.02], [-0.39, -0.06]], 0, 0.022, 'wood', '#7a4c2c', [[[-0.27, -0.03], [-0.345, -0.03], [-0.34, 0.03], [-0.28, 0.025]]]);
  b.frame = lying;
  for (const z of [-0.03, 0.02]) b.rod('y', 0.007, 0.026, [-0.235, 0, z], 'metal', '#c49a48', 10);
  // plane, with its wedge and iron
  b.frame = new THREE.Matrix4().makeRotationY(0.25).setPosition(0.6, 0.97, -0.24);
  b.box(0.26, 0.06, 0.06, [0, 0, 0], 'wood', '#9a6d41', undefined, 0.006).box(0.012, 0.1, 0.045, [0.01, 0.05, 0], 'metal', '#8f9296', [0, 0, -0.6], 0.002).box(0.02, 0.09, 0.043, [0.022, 0.045, 0], 'wood', '#6b4527', [0, 0, -0.6], 0.004);
  b.add(tube([[-0.08, 0.02, 0], [-0.095, 0.06, 0], [-0.075, 0.085, 0]], [0.012, 0.011, 0.012], 8), 'wood', '#6b4527');
  b.frame = null;
  // curled shavings, a tin of nails, a coil of rope, timber on the shelf
  for (let k = 0; k < 7; k += 1) {
    const pts: V[] = [];
    for (let i = 0; i <= 9; i += 1) pts.push([Math.cos(i * 0.9) * 0.014 + i * 0.003, Math.sin(i * 0.9) * 0.014 + 0.014, 0]);
    b.add(tube(pts, pts.map(() => [0.0008, 0.009]), 4, false, new THREE.Vector3(0, 0, 1)), 'wood', '#d3ab75', [0.28 + rnd() * 0.5, 0.94, -0.3 + rnd() * 0.25], [0, rnd() * 6, 0]);
  }
  b.turned([[0.04, 0], [0.04, 0.09], [0.043, 0.093], [0.037, 0.09], [0.036, 0.05], [0, 0.05]], [-0.28, 0.937, -0.27], 'metal', mottled('#8a7f70', 0.3, 6), 16, 'y');
  for (let k = 0; k < 9; k += 1) b.rod('y', 0.0022, 0.07, [-0.28 + (rnd() - 0.5) * 0.05, 1.01, -0.27 + (rnd() - 0.5) * 0.05], 'metal', '#6d6e70', 5);
  for (let k = 0; k < 4; k += 1) b.add(new THREE.TorusGeometry(0.14 - (k % 2) * 0.012, 0.013, 6, 26), 'wool', '#a98d5e', [-0.45, 0.39 + k * 0.022, 0.02], [H, 0, 0]);
  for (let k = 0; k < 5; k += 1) b.box(0.95 + rnd() * 0.2, 0.032, 0.12, [0.36, 0.393 + Math.floor(k / 2) * 0.034, -0.08 + (k % 2) * 0.13], 'wood', ['#a37b4d', '#957045', '#ae8657'][k % 3], [0, (rnd() - 0.5) * 0.06, 0], 0.004);
}

function oven(b: Bench): void {
  const clay = new THREE.Color('#b9835a');
  const soot = new THREE.Color('#1c1512');
  // the dome is one lump of clay, hollowed out from the mouth and up the flue
  const g = sculpt([
    { a: [0, 0.05, 0], b: [0, 0.35, 0], ra: 0.84, rb: 0.78, s: [1, 0.8, 1] },
    { a: [0, 0.7, 0], ra: 0.68, k: 0.25, s: [1, 0.85, 1] },
    { a: [0.2, 1.15, -0.1], b: [0.2, 1.4, -0.1], ra: 0.15, rb: 0.12, k: 0.12 },
    { a: [-0.3, 0.42, 0.74], b: [0, 0.68, 0.74], ra: 0.07, k: 0.09 },
    { a: [0.3, 0.42, 0.74], b: [0, 0.68, 0.74], ra: 0.07, k: 0.09 },
    { a: [0, 0.34, 0.1], ra: 0.42, s: [1, 0.72, 1], cut: true, k: 0.05 },
    { a: [0, 0.34, 0.3], b: [0, 0.34, 1.1], ra: 0.23, cut: true, k: 0.04 },
    { a: [0.2, 0.9, -0.1], b: [0.2, 1.7, -0.1], ra: 0.075, cut: true, k: 0.02 },
  ], b.near ? 0.04 : 0.1);
  b.add(g, 'rubber', (p, c) => {
    // finger-smoothed clay, straw in it, hairline cracks, black where the smoke comes out
    const crack = Math.abs(Math.sin(p.x * 9 + Math.sin(p.y * 7) * 2 + p.z * 5)) < 0.05 ? 0.72 : 1;
    c.copy(clay).multiplyScalar((0.92 + 0.14 * noise(p.clone().multiplyScalar(2)) + 0.06 * Math.sin(p.y * 40)) * crack);
    const mouth = Math.max(0, 1 - Math.hypot(p.x, p.y - 0.45, Math.max(0, 0.8 - p.z) * 0.2) / 0.52) * (p.z > 0.3 ? 1 : 0);
    const inside = Math.hypot(p.x, p.z) < 0.5 && p.y > 0.05 && p.y < 0.64 ? 1 : 0;
    const flue = Math.max(0, (p.y - 1.25) * 3);
    c.lerp(soot, Math.min(0.95, Math.max(Math.min(1, mouth * 2.6) * (0.75 + 0.25 * noise(p.clone().multiplyScalar(4))), inside, flue)));
    c.lerp(new THREE.Color('#8a6a48'), Math.max(0, 0.15 - p.y) * 4);
  });
  // plinth stones, embers' ash, wood for the next bread, the peel and two loaves on a board
  for (let k = 0; k < 15; k += 1) {
    const a = 0.62 + (k / 14) * (Math.PI * 2 - 1.24);
    stone(b, [Math.sin(a) * 0.86, 0.07, Math.cos(a) * 0.86], 0.13, k * 1.9, '#9a8a78');
  }
  for (let k = 0; k < 6; k += 1) log(b, [-0.95 + (k % 3) * 0.12, 0.06 + Math.floor(k / 3) * 0.1, 0.75], [-0.98 + (k % 3) * 0.13, 0.06 + Math.floor(k / 3) * 0.1, 1.35], 0.05, k % 2 ? '#6b5038' : '#5b4330');
  b.add(tube([[0.72, 0.05, 1.0], [0.55, 0.65, 0.8], [0.38, 1.25, 0.6]], [0.016, 0.015, 0.015], 8), 'wood', '#a87c4c');
  b.box(0.24, 0.32, 0.016, [0.335, 1.4, 0.545], 'wood', '#a87c4c', [-0.32, 0, 0.27], 0.006);
  b.box(0.42, 0.03, 0.26, [0.78, 0.18, 0.92], 'wood', '#8a6238', [0, 0.4, 0]);
  stone(b, [0.78, 0.07, 0.92], 0.13, 4, '#9a8a78');
  for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.09, 14, 8), 'rubber', (p, c) => c.set('#c08a4a').multiplyScalar(0.9 + 0.25 * Math.sin(p.x * 80) * Math.sin(p.z * 80)), [0.78 + s * 0.09, 0.215, 0.92 - s * 0.04], undefined, [1, 0.35, 1]);
}

function fire(b: Bench): void {
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * Math.PI * 2;
    stone(b, [Math.cos(a) * 0.52, 0.07, Math.sin(a) * 0.52], 0.13 + (i % 3) * 0.018, i * 2.3);
  }
  b.add(new THREE.SphereGeometry(0.42, 18, 6, 0, Math.PI * 2, 0, H), 'rubber', (p, c) => c.set(noise(p.clone().multiplyScalar(5)) > 0.1 ? '#8d8780' : '#2b2624'), [0, 0, 0], undefined, [1, 0.14, 1]);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    log(b, [Math.cos(a) * 0.4, 0.05, Math.sin(a) * 0.4], [Math.cos(a + 2.8) * 0.06, 0.36, Math.sin(a + 2.8) * 0.06], 0.042, '#6a4c34', true);
  }
  // forked green-wood posts, the spit across and a kettle hanging from its chain
  for (const s of [-1, 1]) {
    b.add(tube([[s * 0.62, 0, 0], [s * 0.6, 0.5, 0.01], [s * 0.58, 0.98, 0]], [0.022, 0.018, 0.016], 8), 'wood', '#5a4330');
    for (const f of [-1, 1]) b.add(tube([[s * 0.58, 0.96, 0], [s * 0.58, 1.03, f * 0.03], [s * 0.58, 1.12, f * 0.05]], [0.013, 0.011, 0.008], 6), 'wood', '#5a4330');
  }
  b.add(tube([[-0.7, 1.03, 0], [0, 1.02, 0], [0.72, 1.035, 0]], [0.011, 0.012, 0.01], 8), 'wood', '#6b5038');
  for (let k = 0; k < 7; k += 1) b.add(new THREE.TorusGeometry(0.014, 0.0035, 5, 9), 'metal', IRON, [0.05, 1.0 - k * 0.022, 0], [0, k % 2 ? H : 0, 0], [0.7, 1, 1]);
  b.pipe([[-0.06, 0.74, 0], [-0.03, 0.83, 0], [0.05, 0.855, 0], [0.13, 0.83, 0], [0.16, 0.74, 0]], 0.005, 'metal', IRON, 6);
  b.turned([[0, 0.56], [0.09, 0.565], [0.115, 0.62], [0.108, 0.7], [0.075, 0.75], [0.08, 0.76], [0.03, 0.78], [0.012, 0.785], [0.016, 0.8], [0, 0.81]], [0.05, 0, 0], 'metal', mottled('#3a3633', 0.3, 5), 20, 'y');
  b.add(tube([[-0.05, 0.64, 0], [-0.1, 0.67, 0], [-0.13, 0.73, 0]], [0.018, 0.012, 0.008], 8), 'metal', '#3a3633');
  // the tea: berrad and glasses on a brass tray
  b.turned([[0, 0.06], [0.17, 0.06], [0.185, 0.075], [0.18, 0.078], [0.165, 0.066], [0, 0.066]], [0.92, 0, 0.3], 'metal', '#c49a48', 28, 'y');
  stone(b, [0.92, 0.0, 0.3], 0.1, 3);
  b.turned([[0, 0.066], [0.045, 0.068], [0.066, 0.1], [0.062, 0.135], [0.035, 0.165], [0.038, 0.17], [0.02, 0.19], [0.006, 0.2], [0.01, 0.212], [0, 0.22]], [0.88, 0, 0.28], 'metal', '#c9c6bd', 20, 'y');
  b.add(tube([[0.94, 0.1, 0.28], [0.97, 0.125, 0.28], [0.985, 0.17, 0.28]], [0.012, 0.008, 0.005], 8), 'metal', '#c9c6bd').pipe([[0.84, 0.16, 0.28], [0.79, 0.155, 0.28], [0.785, 0.11, 0.28], [0.822, 0.095, 0.28]], 0.005, 'metal', '#c9c6bd');
  for (const [x, z] of [[0.96, 0.4], [0.88, 0.41], [1.02, 0.33]]) b.turned([[0, 0.068], [0.014, 0.068], [0.018, 0.11], [0.016, 0.11], [0.013, 0.1], [0, 0.1]], [x, 0, z], 'glass', '#7a5a22', 12, 'y');
}

function tent(b: Bench): void {
  // black goat-hair strips over a ridge, sagging between its poles, pegged low behind and open in front
  const W = 1.75;
  const height = (x: number, z: number) => {
    const ridge = z < -0.2 ? 1.95 - ((-0.2 - z) / 1.7) ** 1.25 * 1.75 : 1.95 - ((z + 0.2) / 1.45) ** 1.4 * 0.55;
    const sag = 0.12 * Math.sin((Math.abs(x) / W) * Math.PI) + 0.05 * Math.cos(x * 5) * Math.min(1, Math.abs(z + 0.2));
    const side = Math.max(0, (Math.abs(x) - W * 0.68) / (W * 0.32)) ** 1.6 * 1.3;
    return Math.max(0.05, ridge - sag - side);
  };
  const strips = ['#2b221d', '#231b17', '#30261f', '#271e19'].map((h) => new THREE.Color(h));
  b.add(sheet((u, v) => {
    const x = (u * 2 - 1) * W;
    const z = -1.9 + v * 3.15;
    return [x, height(x, z) + 0.008 * Math.sin(x * 40) * Math.sin(z * 9), z];
  }, b.near ? 44 : 12, b.near ? 36 : 10), 'wool', (p, c) => {
    const k = Math.floor((p.z + 2) / 0.42);
    const e = Math.abs(((p.z + 2) / 0.42) % 1 - 0.5);
    c.copy(strips[Math.abs(k) % 4]).multiplyScalar(1 + 0.15 * noise(p));
    if (e > 0.46) c.set('#7d6a52'); // the seams, sewn with pale thread
    if (p.z > 1.16) c.set(Math.floor(p.x * 12) % 2 ? '#a03a2a' : '#d2b27c'); // woven border over the door
  });
  const pole = (x: number, z: number, top: number) => b.add(tube([[x, 0, z], [x + 0.01, top / 2, z], [x, top, z]], [0.03, 0.027, 0.022], 8), 'wood', '#6b4a30').add(new THREE.SphereGeometry(0.04, 8, 6), 'wood', '#7d5a3a', [x, top, z]);
  for (const x of [-0.95, 0.95]) pole(x, -0.2, height(x, -0.2));
  for (const x of [-1.1, 0, 1.1]) pole(x, 1.2, height(x, 1.2));
  // guy ropes to their pegs
  for (const [x, z, px, pz] of [[-1.1, 1.22, -1.55, 2.3], [1.1, 1.22, 1.55, 2.3], [-1.7, -0.2, -2.35, -0.3], [1.7, -0.2, 2.35, -0.3], [-1.2, -1.85, -1.6, -2.35], [1.2, -1.85, 1.6, -2.35]] as const) {
    const y = height(x, Math.min(z, 1.2));
    b.pipe([[x, y, z], [(x + px) / 2, y / 2 - 0.05, (z + pz) / 2], [px, 0.08, pz]], 0.007, 'wool', '#a98d5e', 5);
    b.add(tube([[px * 0.98, 0.14, pz * 0.98], [px * 1.01, -0.05, pz * 1.01]], [0.018, 0.008], 6), 'wood', '#7a5a3a');
  }
  // inside: a woven rug, a rolled bed, cushions, a chest and a water skin on the pole
  const rug = ['#8a2b22', '#c48a2a', '#2c3a55', '#d9c7a0'].map((h) => new THREE.Color(h));
  b.add(sheet((u, v) => [(u * 2 - 1) * 1.15, 0.03 + 0.008 * Math.sin(u * 17 + v * 11), -1.1 + v * 2.9], b.near ? 48 : 8, b.near ? 60 : 8), 'wool', (p, c) => {
    const z = Math.abs((p.z * 2.2) % 1);
    const d = Math.abs(((p.x * 2.6 + 10) % 1) - 0.5) + Math.abs(z - 0.5);
    const edge = Math.max(Math.abs(p.x) / 1.15, Math.abs(p.z - 0.35) / 1.45);
    c.copy(edge > 0.97 ? rug[3] : edge > 0.86 ? rug[2] : d < 0.2 ? rug[1] : d < 0.32 ? rug[3] : rug[0]);
  });
  b.add(tube([[-0.55, 0.16, -1.05], [0.1, 0.17, -1.08], [0.6, 0.16, -1.05]], [0.13, 0.135, 0.13], 14), 'striped', '#8d6a48');
  for (const x of [-0.4, 0.45]) b.add(new THREE.TorusGeometry(0.137, 0.008, 6, 18), 'leather', '#5d3a22', [x, 0.165, -1.07], [0, H, 0]);
  for (const [x, z, hex] of [[-0.85, -0.5, '#9a3426'], [-0.82, 0.05, '#b98a30']] as const) b.add(new THREE.SphereGeometry(0.24, 14, 10), 'wool', mottled(hex), [x, 0.14, z], [0, 0.3, 0.2], [1, 0.45, 0.8]);
  b.box(0.5, 0.28, 0.32, [0.85, 0.17, -0.55], 'wood', planks('#6b4527', 'y', 0.09), [0, -0.3, 0]).box(0.52, 0.03, 0.34, [0.85, 0.32, -0.55], 'wood', '#7a5232', [0, -0.3, 0]);
  b.add(tube([[1.04, 1.1, 1.16], [1.05, 0.95, 1.12], [1.05, 0.72, 1.12], [1.04, 0.62, 1.13]], [0.02, 0.075, 0.1, 0.03], 12), 'leather', '#5b3a24');
}

const BUILD: Record<CampKind, (b: Bench) => void> = { bench, oven, fire, tent };
const made = new Map<string, THREE.BufferGeometry>();
export function campGeometry(kind: CampKind, near = true): THREE.BufferGeometry {
  const key = `${kind}:${near}`;
  let g = made.get(key);
  if (!g) {
    const b = new Bench(near);
    BUILD[kind](b);
    made.set(key, (g = b.build()));
  }
  return g;
}

/** Fire on a card that turns to the camera: tongues of noise rising and thinning out. */
export function flameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv; vec4 o = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); vSeed = o.x * 3.1 + o.z * 1.7;
        vec3 side = normalize(vec3(cameraPosition.z - o.z, 0.0, o.x - cameraPosition.x));
        gl_Position = projectionMatrix * viewMatrix * (o + vec4(side * position.x + vec3(0.0, position.y, 0.0), 0.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying float vSeed;
      float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.0), f.x), f.y); }
      void main() {
        vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
        float t = uTime + vSeed;
        float w = n2(vec2(p.x * 2.5, p.y * 2.2 - t * 1.9)) * 0.65 + n2(vec2(p.x * 6.0 + 7.0, p.y * 5.0 - t * 3.4)) * 0.35;
        p.x += (w - 0.5) * 0.7 * p.y;
        float body = (1.0 - p.y) * (0.72 + 0.28 * n2(vec2(t * 2.0, vSeed))) - abs(p.x) * 1.15 * (0.55 + p.y) ;
        float f = smoothstep(0.0, 0.55, body + (w - 0.5) * 0.75 * smoothstep(0.0, 0.3, p.y)) * smoothstep(0.0, 0.06, vUv.y);
        vec3 c = mix(vec3(1.5, 0.22, 0.02), vec3(3.2, 1.7, 0.45), smoothstep(0.25, 0.95, f));
        gl_FragColor = vec4(c, f * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
