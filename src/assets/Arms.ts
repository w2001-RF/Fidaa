import * as THREE from 'three';
import { Bench, noise, planks, type V } from './Bench';
import { hideMaterial } from './Hide';
import { sculpt, tube, type Paint } from './Sculpt';

/**
 * Weapons and working tools, held in the hand's space: the barrel (or blade,
 * or head) along -y, the stock behind the hand along +y, sights on the -z side
 * and the trigger on +z. Each has a close body and a light one for guards far
 * off; everybody's copy shares them.
 */

const H = Math.PI / 2;
const STEEL = '#4b5059';
const BRIGHT = '#a4a8ad';
const BRASS = '#c49a48';

/** Oiled wood: figured along the grain, worn pale where hands and shoulders rub. */
const walnut = (hex: string, rub = 0): Paint => {
  const base = new THREE.Color(hex);
  const pale = new THREE.Color('#b98a58');
  return (p, c) => {
    const grain = Math.sin(p.z * 210 + Math.sin(p.y * 13) * 3 + p.x * 90) * 0.09 + Math.sin(p.y * 31 + p.z * 60) * 0.05;
    c.copy(base).multiplyScalar(1 + grain).lerp(pale, rub * Math.exp(-((p.y / 0.07) ** 2)) + 0.1 * rub);
  };
};
/** Blued steel gone bright on its edges. */
const blued = (hex = STEEL): Paint => {
  const base = new THREE.Color(hex);
  return (p, c) => c.copy(base).multiplyScalar(1 + 0.25 * noise(p.clone().multiplyScalar(9)));
};

/** Flat facets instead of smooth ones: ground blades, dressed stone. */
const facet = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  g.dispose();
  return f;
};
/** Wood shaped along the gun: points [y, z, half width, half height]. */
function stock(b: Bench, pts: [number, number, number, number][], paint: Paint, seg = 12): void {
  b.add(tube(pts.map(([y, z]) => [0, y, z] as V), pts.map(([, , w, h]) => [w, h]), b.near ? seg : 5, true, new THREE.Vector3(0, 0, 1)), 'wood', paint);
}
const barrel = (b: Bench, x: number, z: number, r0: number, r1: number, from: number, to: number, seg = 14) => b.add(tube([[x, from, z], [x, (from + to) / 2, z], [x, to, z]], [r0, (r0 + r1) / 2, r1], b.near ? seg : 5), 'metal', blued());
function trigger(b: Bench, y: number, z: number, hex = STEEL): void {
  if (!b.near) return;
  b.add(tube([[0, y + 0.035, z], [0, y + 0.03, z + 0.022], [0, y, z + 0.03], [0, y - 0.03, z + 0.024], [0, y - 0.037, z]], [[0.006, 0.002], [0.006, 0.002], [0.006, 0.002], [0.006, 0.002], [0.006, 0.002]], 6, false, new THREE.Vector3(1, 0, 0)), 'metal', blued(hex));
  b.pipe([[0, y + 0.004, z], [0, y - 0.001, z + 0.012], [0, y - 0.008, z + 0.022]], 0.0024, 'metal', BRIGHT, 5);
}
/** A band round barrel and wood. */
const band = (b: Bench, y: number, z: number, w: number, h: number, wide: number, hex: string) => b.add(tube([[0, y + wide, z], [0, y - wide, z]], [[w, h], [w, h]], b.near ? 12 : 5, true, new THREE.Vector3(0, 0, 1)), 'metal', blued(hex));
const strap = (b: Bench, pts: V[]) => b.near && b.add(tube(pts, pts.map(() => [0.0025, 0.013]), 6, false, new THREE.Vector3(0, 0, 1)), 'leather', '#5d3a22');

/** MAS-36 pattern bolt rifle. */
function rifle(b: Bench): void {
  stock(b, [[0.365, 0.052, 0.018, 0.062], [0.33, 0.049, 0.02, 0.06], [0.22, 0.034, 0.02, 0.047], [0.12, 0.022, 0.0175, 0.032], [0.05, 0.019, 0.016, 0.024], [0.0, 0.01, 0.019, 0.026], [-0.05, 0.004, 0.0235, 0.029], [-0.2, 0.002, 0.0225, 0.025], [-0.42, -0.002, 0.019, 0.02], [-0.6, -0.006, 0.016, 0.017]], walnut('#6f4526', 0.35));
  b.box(0.036, 0.012, 0.122, [0, 0.372, 0.053], 'metal', blued(), undefined, 0.005);
  barrel(b, 0, -0.024, 0.0125, 0.0078, -0.1, -0.955);
  // receiver, bolt with its turned-down handle, charger bridge, magazine floorplate
  b.add(tube([[0, 0.05, -0.022], [0, 0.03, -0.024], [0, -0.12, -0.024], [0, -0.14, -0.024]], [0.012, 0.0165, 0.0165, 0.013], b.near ? 14 : 6), 'metal', blued());
  b.box(0.026, 0.09, 0.02, [0, -0.06, 0.036], 'metal', blued());
  if (b.near) {
    // (the bolt is a part of its own: see PARTS)
    // brass disc of the regiment let into the butt, screws of its plate, sling bar, stacking hook, hood of the front sight
    b.rod('x', 0.0135, 0.0025, [0.0195, 0.27, 0.046], 'metal', blued(BRASS), 20).rod('x', 0.0045, 0.0035, [0.0197, 0.27, 0.046], 'metal', '#6d5526', 10);
    for (const z of [0.02, 0.088]) b.rod('y', 0.0055, 0.002, [0, 0.3785, z], 'metal', BRIGHT, 10).box(0.0085, 0.001, 0.0012, [0, 0.3798, z], 'metal', '#16171a', undefined, 0);
    b.rod('x', 0.004, 0.044, [0, 0.3, 0.07], 'metal', BRIGHT, 8);
    b.pipe([[0, -0.9, -0.012], [0, -0.935, 0.0], [0, -0.945, 0.016], [0, -0.93, 0.02]], 0.0026, 'metal', blued(), 6);
    b.add(new THREE.TorusGeometry(0.0105, 0.0016, 5, 14, Math.PI), 'metal', blued(), [0, -0.925, -0.041], [H, 0, 0]);
    for (const q of [-1, 1]) for (let k = 0; k < 7; k += 1) b.box(0.0012, 0.03, 0.0013, [q * 0.0222, -0.19 - k * 0.011, 0.004], 'wood', '#3f2512', [0.6, 0, 0], 0); // chequered grip
    for (let k = 0; k < 3; k += 1) b.box(0.0012, 0.006, 0.0012, [0.0167, 0.018 - k * 0.009, -0.014], 'metal', '#1a1b1e', undefined, 0); // arsenal marks
    b.box(0.018, 0.02, 0.012, [0, -0.018, -0.04], 'metal', blued());
    b.box(0.006, 0.05, 0.022, [0.0165, -0.045, -0.026], 'metal', '#141517', undefined, 0); // ejection port
    // sights, bayonet tube, screws, sling
    b.box(0.018, 0.045, 0.008, [0, -0.15, -0.042], 'metal', blued(), [0.12, 0, 0]);
    for (const s of [-1, 1]) b.box(0.0035, 0.02, 0.016, [s * 0.0085, -0.925, -0.043], 'metal', blued(), undefined, 0);
    b.box(0.0025, 0.012, 0.018, [0, -0.925, -0.041], 'metal', BRIGHT, undefined, 0);
    b.rod('y', 0.005, 0.32, [0, -0.77, -0.006], 'metal', blued(), 8);
    b.rivets([0.0235, -0.02, 0.01], [0.0235, -0.1, 0.008], 2, 0.0045, BRIGHT);
    strap(b, [[-0.021, 0.27, 0.05], [-0.03, 0.12, 0.075], [-0.03, -0.12, 0.062], [-0.024, -0.38, 0.026], [-0.018, -0.46, 0.012]]);
  } else b.box(0.012, 0.03, 0.025, [0.03, 0.01, -0.012], 'metal', BRIGHT);
  trigger(b, 0.022, 0.036);
  band(b, -0.33, -0.008, 0.0215, 0.03, 0.009, STEEL);
  band(b, -0.6, -0.012, 0.0165, 0.024, 0.011, STEEL);
  b.box(0.012, 0.03, 0.014, [0, -0.93, -0.034], 'metal', blued(), undefined, 0.002);
}

/** Moroccan moukahla: barrel over a metre long, slim stock banded in brass, bone and silver inlay, flared butt. */
function musket(b: Bench): void {
  stock(b, [[0.43, 0.052, 0.02, 0.072], [0.4, 0.05, 0.022, 0.07], [0.3, 0.036, 0.021, 0.044], [0.16, 0.022, 0.0185, 0.028], [0.04, 0.012, 0.0185, 0.023], [-0.05, 0.004, 0.0225, 0.026], [-0.3, 0.002, 0.0195, 0.021], [-0.7, 0.0, 0.017, 0.018], [-1.05, -0.004, 0.0155, 0.016]], walnut('#75391c', 0.3));
  b.box(0.044, 0.02, 0.146, [0, 0.436, 0.052], 'horn', '#e6dabd', undefined, 0.008);
  barrel(b, 0, -0.023, 0.0145, 0.0105, 0.0, -1.265, 8);
  if (b.near) b.turned([[0.0085, -0.02], [0.0125, -0.02], [0.0145, 0.004], [0.0125, 0.014], [0.0105, 0.02]], [0, -1.25, -0.023], 'metal', blued(BRASS), 12, 'y');
  for (let k = 0; k < (b.near ? 9 : 4); k += 1) {
    const y = -0.13 - k * (b.near ? 0.112 : 0.25);
    band(b, y, -0.009, 0.0215 - k * 0.0004, 0.029 - k * 0.0005, 0.013, k % 2 ? '#cfd0cc' : BRASS);
    if (b.near) band(b, y, -0.009, 0.0224 - k * 0.0004, 0.0299 - k * 0.0005, 0.003, k % 2 ? '#a9aaa6' : '#9a7430');
  }
  if (b.near) {
    // bone lozenges and silver studs down the butt
    for (const s of [-1, 1]) for (let k = 0; k < 6; k += 1) {
      const y = 0.11 + k * 0.052;
      const z = 0.018 + k * 0.0062;
      b.add(new THREE.CylinderGeometry(0.011 + k * 0.0013, 0.011 + k * 0.0013, 0.0016, 4), 'horn', k % 2 ? '#e6dabd' : '#b8412c', [s * (0.0188 + k * 0.0006), y, z], [0, 0, H], [1.5, 1, 1]);
      b.rivets([s * 0.0205, y + 0.026, z + 0.003], [s * 0.0205, y + 0.026, z + 0.003], 1, 0.0032, '#d9d9d4');
    }
    // miquelet lock: plate, cock with its flint, pan and frizzen
    b.box(0.006, 0.105, 0.03, [0.0235, -0.025, -0.006], 'metal', blued('#6d6a64'), undefined, 0.003);
    // (the cock is a part of its own) mainspring, touch hole, engraved scrolls, thimbles of the ramrod, carved fore-end
    b.pipe([[0.0275, 0.022, 0.004], [0.0285, -0.02, 0.008], [0.0275, -0.066, 0.002]], 0.0022, 'metal', BRIGHT, 5);
    b.rod('x', 0.0022, 0.004, [0.0145, -0.062, -0.024], 'metal', '#0c0c0e', 7);
    for (let k = 0; k < 3; k += 1) b.add(new THREE.TorusGeometry(0.0065 - k * 0.001, 0.0008, 4, 12, 4.4), 'metal', '#3b3833', [0.0268, 0.012 - k * 0.024, -0.004], [0, H, k * 2.1]);
    for (const y of [-0.24, -0.58, -0.92]) b.add(new THREE.TorusGeometry(0.0062, 0.0018, 5, 12), 'metal', blued(BRASS), [0, y, 0.0205], [H, 0, 0]);
    for (const q of [-1, 1]) for (let k = 0; k < 10; k += 1) b.box(0.001, 0.02, 0.0013, [q * 0.0224, -0.075 - k * 0.005, 0.0], 'wood', '#4a2210', [k % 2 ? 0.7 : -0.7, 0, 0], 0);
    b.box(0.014, 0.004, 0.026, [0.029, -0.058, -0.034], 'metal', BRIGHT, [0.35, 0, 0], 0.0015).box(0.014, 0.022, 0.006, [0.029, -0.054, -0.018], 'metal', blued(BRASS));
    b.pipe([[0, -0.07, 0.022], [0, -0.6, 0.021], [0, -1.08, 0.014]], 0.0038, 'wood', '#9a6a36', 6);
    // a red silk tassel at the sling ring
    b.add(new THREE.TorusGeometry(0.011, 0.002, 5, 12), 'metal', BRASS, [-0.024, 0.09, 0.03], [0, H, 0]);
    for (let k = 0; k < 5; k += 1) b.pipe([[-0.024, 0.09, 0.04], [-0.028 - (k % 2) * 0.006, 0.088 + (k - 2) * 0.006, 0.07], [-0.028, 0.088 + (k - 2) * 0.009, 0.1]], 0.0022, 'wool', '#a32a22', 4);
  }
  trigger(b, 0.045, 0.03, BRASS);
}

/** MAS-38: the barrel set at an angle to the bolt's path into the butt, machined receiver. */
function smg(b: Bench): void {
  stock(b, [[0.315, 0.062, 0.019, 0.05], [0.28, 0.058, 0.0205, 0.049], [0.15, 0.036, 0.019, 0.036], [0.04, 0.014, 0.018, 0.027], [0.01, 0.008, 0.0165, 0.022]], walnut('#6a4326', 0.1));
  b.box(0.038, 0.01, 0.1, [0, 0.32, 0.063], 'metal', blued(), undefined, 0.004);
  b.rod('y', [0.0175, 0.0175], 0.33, [0, -0.09, -0.02], 'metal', blued(), 14);
  b.box(0.034, 0.24, 0.036, [0, -0.11, -0.002], 'metal', blued(), undefined, 0.005);
  barrel(b, 0, -0.02, 0.0115, 0.0088, -0.24, -0.505);
  b.box(0.022, 0.135, 0.034, [0, -0.17, 0.07], 'metal', blued('#2a2b2e'), [H + 0.12, 0, 0], 0.004); // magazine, hanging down
  b.add(tube([[0, 0.0, 0.012], [0, 0.012, 0.045], [0, 0.026, 0.088]], [[0.014, 0.019], [0.0155, 0.018], [0.0145, 0.019]], b.near ? 10 : 5, true, new THREE.Vector3(0, 1, 0)), 'wood', walnut('#5c3a20', 0.2));
  if (b.near) {
    for (let k = 0; k < 6; k += 1) b.add(new THREE.TorusGeometry(0.0128, 0.0016, 5, 14), 'metal', blued(), [0, -0.27 - k * 0.018, -0.02], [H, 0, 0]);
    b.turned([[0.009, -0.016], [0.0135, -0.013], [0.0135, 0.013], [0.009, 0.016]], [0, -0.5, -0.02], 'metal', blued(), 12, 'y');
    b.box(0.0025, 0.012, 0.024, [0, -0.485, -0.04], 'metal', BRIGHT, undefined, 0).box(0.016, 0.02, 0.012, [0, -0.06, -0.041], 'metal', blued());
    b.box(0.005, 0.075, 0.016, [0.0185, -0.13, -0.022], 'metal', '#121315', undefined, 0);
    // (the cocking handle is a part of its own) end cap of the receiver, magazine catch and lips, flip sight, swivels, marks
    b.turned([[0.008, -0.01], [0.0185, -0.008], [0.0195, 0.0], [0.0185, 0.008], [0.008, 0.011]], [0, 0.078, -0.02], 'metal', blued(), 16, 'y');
    for (let k = 0; k < 10; k += 1) b.box(0.0016, 0.014, 0.0016, [Math.sin(k * 0.628) * 0.0193, 0.078, -0.02 + Math.cos(k * 0.628) * 0.0193], 'metal', '#25272b', undefined, 0);
    b.box(0.01, 0.022, 0.012, [0, -0.144, 0.03], 'metal', BRIGHT, [0.3, 0, 0], 0.002).box(0.028, 0.008, 0.008, [0, -0.145, 0.016], 'metal', blued(), undefined, 0.002);
    b.add(new THREE.TorusGeometry(0.0095, 0.0018, 5, 12), 'metal', BRIGHT, [-0.021, 0.25, 0.055], [0, H, 0]).add(new THREE.TorusGeometry(0.0085, 0.0018, 5, 12), 'metal', BRIGHT, [-0.019, -0.25, -0.008], [0, H, 0]);
    for (let k = 0; k < 5; k += 1) b.box(0.0012, 0.006, 0.0012, [-0.0176, -0.03 - k * 0.011, 0.004], 'metal', '#17181b', undefined, 0);
    b.rivets([-0.0178, -0.2, 0.006], [-0.0178, -0.02, 0.006], 3, 0.0032, BRIGHT);
    for (let k = 0; k < 4; k += 1) b.box(0.0235, 0.004, 0.12, [0, -0.158 - k * 0.008, 0.072], 'metal', '#222326', undefined, 0);
    for (const s of [-1, 1]) for (let k = 0; k < 5; k += 1) b.box(0.0015, 0.024, 0.0016, [s * 0.0152, 0.012 + k * 0.003, 0.04 + k * 0.009], 'wood', '#3b2413', undefined, 0);
    strap(b, [[-0.02, 0.25, 0.055], [-0.032, 0.1, 0.085], [-0.03, -0.1, 0.05], [-0.02, -0.25, -0.01]]);
  }
  trigger(b, -0.04, 0.018);
}

/** Side-by-side hunting gun with engraved side plates and two hammers. */
function shotgun(b: Bench): void {
  stock(b, [[0.36, 0.064, 0.019, 0.062], [0.32, 0.06, 0.0215, 0.059], [0.2, 0.038, 0.0205, 0.043], [0.1, 0.02, 0.0165, 0.027], [0.03, 0.01, 0.0175, 0.0235]], walnut('#7d4c28', 0.4));
  b.box(0.036, 0.01, 0.124, [0, 0.366, 0.065], 'horn', '#1f1b18', undefined, 0.004);
  if (!b.near) shotgunBarrels(b);
  b.box(0.046, 0.088, 0.05, [0, -0.012, -0.008], 'metal', blued('#7f7b72'), undefined, 0.007);
  if (b.near) {
    // second trigger, grip cap, heel screws, and a thumb's wear of brass on the safety
    b.pipe([[0, 0.012, 0.026], [0, 0.008, 0.038], [0, 0.0, 0.047]], 0.0022, 'metal', BRIGHT, 5);
    b.rod('z', 0.0105, 0.004, [0, 0.094, 0.05], 'horn', '#1f1b18', 14);
    for (const z of [0.03, 0.1]) b.rod('y', 0.005, 0.002, [0, 0.3715, z], 'metal', BRIGHT, 10);
    b.box(0.008, 0.014, 0.004, [0, 0.062, -0.018], 'metal', blued(BRASS), undefined, 0.0015);
    for (const s of [-1, 1]) {
      b.pipe([[s * 0.021, 0.012, -0.022], [s * 0.022, 0.018, -0.042], [s * 0.021, 0.034, -0.05]], 0.0042, 'metal', blued('#6d6a64'), 7);
      // engraved scrolls
      for (let k = 0; k < 3; k += 1) b.add(new THREE.TorusGeometry(0.007 - k * 0.001, 0.0008, 4, 14, 4.6), 'metal', '#3b3833', [s * 0.0236, -0.036 + k * 0.022, -0.006], [0, H, k * 2]);
      for (let k = 0; k < 6; k += 1) b.box(0.0012, 0.036, 0.0014, [s * 0.0165, 0.068 + k * 0.003, 0.004 + k * 0.006], 'wood', '#4d2d16', [0.35, 0, 0], 0);
    }
    b.box(0.007, 0.036, 0.006, [0, 0.036, -0.031], 'metal', blued(), [0, 0, 0.25]);
    strap(b, [[-0.021, 0.27, 0.062], [-0.034, 0.1, 0.082], [-0.034, -0.15, 0.056], [-0.02, -0.36, 0.0]]);
  }
  trigger(b, 0.026, 0.026);
}

/** The side-by-side's barrels, rib and fore-end, which drop open on their hinge pin. */
function shotgunBarrels(b: Bench): void {
  for (const x of [-0.0125, 0.0125]) {
    barrel(b, x, -0.022, 0.0135, 0.0112, -0.045, -0.775);
    b.rod('y', 0.0088, 0.004, [x, -0.7765, -0.022], 'metal', '#08080a', 10);
    if (b.near) b.rod('y', 0.0102, 0.004, [x, -0.0425, -0.022], 'metal', blued(BRASS), 12).rod('y', 0.003, 0.005, [x, -0.0415, -0.022], 'metal', '#7d2a20', 7); // the shells' heads
  }
  b.box(0.007, 0.7, 0.007, [0, -0.41, -0.033], 'metal', blued(), undefined, 0.002);
  stock(b, [[-0.07, 0.004, 0.024, 0.017], [-0.2, 0.004, 0.0255, 0.018], [-0.32, -0.002, 0.018, 0.013], [-0.345, -0.006, 0.01, 0.008]], walnut('#7d4c28', 0.1));
  if (!b.near) return;
  b.add(new THREE.SphereGeometry(0.004, 8, 6), 'metal', BRASS, [0, -0.768, -0.039]);
  for (const s of [-1, 1]) for (let k = 0; k < 12; k += 1) b.box(0.0012, 0.03, 0.0013, [s * 0.0248, -0.11 - k * 0.012, 0.006], 'wood', '#4d2d16', [k % 2 ? 0.7 : -0.7, 0, 0], 0);
  b.rod('x', 0.005, 0.053, [0, -0.2, 0.01], 'metal', BRIGHT, 10);
}

/** Ruby-pattern pocket automatic. */
function pistol(b: Bench): void {
  if (!b.near) b.box(0.026, 0.168, 0.03, [0, -0.085, -0.014], 'metal', blued(), undefined, 0.005);
  b.box(0.024, 0.135, 0.018, [0, -0.07, 0.008], 'metal', blued('#3c3d41'), undefined, 0.004);
  barrel(b, 0, -0.016, 0.0065, 0.0065, -0.15, -0.178, 10);
  b.box(0.022, 0.042, 0.098, [0, 0.0, 0.045], 'metal', blued('#3c3d41'), [-0.2, 0, 0], 0.007);
  for (const s of [-1, 1]) b.box(0.006, 0.036, 0.078, [s * 0.0125, 0.0, 0.049], 'wood', walnut('#5c3a20', 0.3), [-0.2, 0, 0], 0.0028);
  if (b.near) {
    b.rod('y', 0.0042, 0.003, [0, -0.1785, -0.016], 'metal', '#060607', 8);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k += 1) b.box(0.0012, 0.03, 0.0014, [s * 0.0158, 0.003 - k * 0.0012, 0.024 + k * 0.012], 'wood', '#3b2413', [0.5, 0, 0], 0);
      b.rivets([s * 0.0155, -0.002, 0.045], [s * 0.0155, -0.002, 0.045], 1, 0.003, BRIGHT);
    }
    // safety lever, slide stop, magazine floor and its catch, maker's marks on the frame
    b.pipe([[-0.0135, -0.034, 0.008], [-0.016, -0.028, 0.012], [-0.016, -0.014, 0.01]], 0.0024, 'metal', BRIGHT, 6).rod('x', 0.0048, 0.004, [-0.0135, -0.036, 0.007], 'metal', blued(), 10);
    b.box(0.019, 0.034, 0.005, [0, 0.0095, 0.096], 'metal', BRIGHT, [-0.2, 0, 0], 0.0015).box(0.01, 0.006, 0.012, [0, 0.03, 0.09], 'metal', blued(), undefined, 0.001);
    for (let k = 0; k < 6; k += 1) b.box(0.001, 0.005, 0.0011, [0.0123, -0.06 - k * 0.009, 0.008], 'metal', '#1c1d20', undefined, 0);
    b.pipe([[0, 0.002, -0.014], [0, 0.014, -0.02], [0, 0.016, -0.03]], 0.0035, 'metal', blued(), 6);
    b.add(new THREE.TorusGeometry(0.007, 0.0014, 5, 10), 'metal', BRIGHT, [0, 0.026, 0.094], [H, 0, 0]);
  }
  trigger(b, -0.045, 0.017);
}

// ------------------------------------------------------------- what moves on a gun

/** The rifle's bolt: body, cocking piece, and the handle turned down to a knob. */
function rifleBolt(b: Bench): void {
  b.rod('y', 0.0085, 0.13, [0, 0.042, -0.024], 'metal', BRIGHT, 12).rod('y', 0.011, 0.018, [0, 0.108, -0.024], 'metal', blued(), 12);
  for (let k = 0; k < 8; k += 1) b.box(0.0016, 0.016, 0.0016, [Math.sin(k * 0.785) * 0.0112, 0.108, -0.024 + Math.cos(k * 0.785) * 0.0112], 'metal', '#25272b', undefined, 0);
  b.pipe([[0.008, 0.03, -0.024], [0.032, 0.022, -0.016], [0.045, 0.004, 0.0]], 0.0045, 'metal', BRIGHT, 8).add(new THREE.SphereGeometry(0.0095, 12, 9), 'metal', BRIGHT, [0.047, 0.0, 0.003]);
}
/** The pistol's slide: serrations, ejection port, sights. */
function pistolSlide(b: Bench): void {
  b.box(0.026, 0.168, 0.03, [0, -0.085, -0.014], 'metal', blued(), undefined, 0.005);
  for (const s of [-1, 1]) for (let k = 0; k < 8; k += 1) b.box(0.0014, 0.0022, 0.018, [s * 0.0133, -0.012 - k * 0.0046, -0.016], 'metal', '#1b1c20', undefined, 0);
  b.box(0.005, 0.03, 0.012, [0.0135, -0.075, -0.017], 'metal', '#101113', undefined, 0).box(0.003, 0.02, 0.005, [0.0138, -0.048, -0.02], 'metal', BRIGHT, undefined, 0.001);
  b.box(0.0028, 0.008, 0.006, [0, -0.16, -0.031], 'metal', BRIGHT, undefined, 0).box(0.009, 0.006, 0.006, [0, -0.008, -0.031], 'metal', blued(), undefined, 0);
  for (let k = 0; k < 7; k += 1) b.box(0.001, 0.005, 0.0011, [-0.0134, -0.06 - k * 0.0095, -0.014], 'metal', '#1c1d20', undefined, 0);
}
/** The submachine gun's cocking handle and the bolt face behind the port. */
function smgBolt(b: Bench): void {
  b.pipe([[0.018, -0.1, -0.02], [0.034, -0.1, -0.02]], 0.004, 'metal', BRIGHT, 8).add(new THREE.SphereGeometry(0.0062, 10, 7), 'metal', BRIGHT, [0.036, -0.1, -0.02]);
  b.box(0.0045, 0.03, 0.013, [0.0192, -0.115, -0.022], 'metal', BRIGHT, undefined, 0.001);
}
/** The musket's cock with the flint in its jaws. */
function musketCock(b: Bench): void {
  b.pipe([[0.03, 0.005, -0.006], [0.032, -0.002, -0.028], [0.031, -0.02, -0.044], [0.031, -0.034, -0.045]], 0.0045, 'metal', blued('#77746d'), 8);
  b.rod('x', 0.006, 0.006, [0.031, 0.005, -0.006], 'metal', BRIGHT, 10).rod('z', 0.0025, 0.02, [0.031, -0.03, -0.056], 'metal', blued(BRASS), 7);
  b.add(facet(new THREE.OctahedronGeometry(0.0085)), 'horn', '#7d6d58', [0.031, -0.042, -0.042]);
}

/** How the moving part of a gun travels: metres back along the gun, and turn about its own axis. */
const PARTS: Partial<Record<string, { kind: ArmKind; at: V; axis: 'x' | 'y' }>> = {
  rifle: { kind: 'rifleBolt', at: [0, 0, -0.024], axis: 'y' },
  pistol: { kind: 'pistolSlide', at: [0, 0, 0], axis: 'x' },
  smg: { kind: 'smgBolt', at: [0, 0, 0], axis: 'x' },
  musket: { kind: 'musketCock', at: [0.03, 0.005, -0.006], axis: 'x' },
  shotgun: { kind: 'shotgunBarrels', at: [0, -0.056, 0.016], axis: 'x' },
};
/** Move a gun's bolt, slide, cock or barrels: `back` metres toward the butt, `turn` radians about its axis. */
export function workArm(gun: THREE.Object3D, back: number, turn: number): void {
  const part = gun.userData.part as THREE.Object3D | undefined;
  const how = PARTS[gun.userData.arm as string];
  if (!part || !how) return;
  const [x, y, z] = how.at;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  part.rotation.set(how.axis === 'x' ? turn : 0, how.axis === 'y' ? turn : 0, 0);
  // turn about `at`, not about the hand
  if (how.axis === 'x') part.position.set(0, y - (y * c - z * s) + back, z - (y * s + z * c));
  else part.position.set(x - (x * c + z * s), back, z - (z * c - x * s));
}

/** Plaited palm cords, a leather pouch, a round stone in it. */
function sling(b: Bench): void {
  for (const s of [-1, 1]) {
    const pts: V[] = Array.from({ length: b.near ? 24 : 5 }, (_, i, a = b.near ? 23 : 4) => { const t = i / a; return [s * (0.004 + 0.026 * Math.sin(t * Math.PI * 0.55)), 0.02 - t * 0.42, 0.004 * Math.sin(t * 20 + s)]; });
    b.add(tube(pts, pts.map((_, i) => (b.near ? 0.0032 + 0.0009 * (i % 2) : 0.0035)), b.near ? 6 : 3), 'wool', '#9b7a48');
  }
  b.add(sculpt([{ a: [0, -0.425, 0], ra: 0.036, s: [1, 1.25, 0.8] }, { a: [0, -0.415, 0.03], ra: 0.028, s: [0.9, 1.1, 0.7], k: 0.008, cut: true }], b.near ? 0.0085 : 0.02), 'leather', '#6b4526');
  b.add(facet(new THREE.IcosahedronGeometry(0.024, b.near ? 1 : 0)), 'horn', '#9a9088', [0, -0.42, 0.016], [0.4, 0.2, 0], [1, 1.15, 0.9]);
  if (b.near) b.add(new THREE.TorusGeometry(0.014, 0.003, 5, 14), 'wool', '#9b7a48', [0, 0.034, 0], [0, H, 0]);
}

/** Olive-wood crossbow: steel prod lashed on, twisted string, a bolt in the groove. */
function crossbow(b: Bench): void {
  stock(b, [[0.32, 0.05, 0.02, 0.05], [0.28, 0.046, 0.0215, 0.048], [0.15, 0.024, 0.0195, 0.032], [0.05, 0.008, 0.0185, 0.024], [-0.05, 0.002, 0.0215, 0.0235], [-0.3, 0.0, 0.0205, 0.0215], [-0.5, 0.0, 0.0215, 0.022]], walnut('#835a34', 0.3));
  const prod: V[] = [[-0.34, -0.39, -0.012], [-0.27, -0.432, -0.012], [-0.14, -0.468, -0.012], [0, -0.48, -0.012], [0.14, -0.468, -0.012], [0.27, -0.432, -0.012], [0.34, -0.39, -0.012]];
  b.add(tube(prod, [[0.004, 0.007], [0.0055, 0.0095], [0.008, 0.0125], [0.0095, 0.014], [0.008, 0.0125], [0.0055, 0.0095], [0.004, 0.007]], b.near ? 10 : 4, true, new THREE.Vector3(0, 0, 1)), 'metal', blued('#5a5c61'));
  const nut: V = [0, -0.11, -0.027];
  for (const s of [-1, 1]) b.pipe([[s * 0.338, -0.392, -0.014], [s * 0.17, -0.25, -0.022], nut], 0.0022, 'wool', '#d9caa4', 5);
  b.rod('x', 0.0125, 0.024, nut, 'horn', '#d8c9a2', 12);
  // the bolt: shaft, socketed square head, two leather vanes
  b.rod('y', 0.0048, 0.36, [0, -0.3, -0.028], 'wood', '#a9834f', 7);
  b.add(facet(new THREE.ConeGeometry(0.009, 0.045, 4)), 'metal', BRIGHT, [0, -0.502, -0.028], [Math.PI, 0, 0]);
  if (b.near) {
    for (const s of [-1, 1]) b.box(0.013, 0.055, 0.0012, [s * 0.009, -0.155, -0.03], 'leather', '#7d3a28', undefined, 0);
    for (let k = 0; k < 5; k += 1) for (const s of [-1, 1]) b.pipe([[-0.023, -0.462 - k * 0.006, s * 0.02], [0.023, -0.497 + k * 0.006, s * 0.022]], 0.0024, 'wool', '#b79f6e', 4);
    b.add(tube([[0.023, -0.5, 0.016], [0.028, -0.555, 0.02], [0, -0.585, 0.022], [-0.028, -0.555, 0.02], [-0.023, -0.5, 0.016]], [0.0042, 0.0042, 0.0042, 0.0042, 0.0042], 7), 'metal', blued('#5a5c61'));
    for (const s of [-1, 1]) b.box(0.002, 0.1, 0.02, [s * 0.0215, -0.1, -0.002], 'metal', blued(BRASS), undefined, 0.001);
    for (let k = 0; k < 5; k += 1) b.rivets([0.0225, -0.06 - k * 0.02, -0.002], [0.0225, -0.06 - k * 0.02, -0.002], 1, 0.0022, '#e0c078');
    // carved rosette and a bone edge along the groove
    for (const s of [-1, 1]) {
      for (let k = 0; k < 8; k += 1) b.box(0.0012, 0.013, 0.0022, [s * 0.0204, 0.16 + Math.cos(k * 0.785) * 0.009, 0.026 + Math.sin(k * 0.785) * 0.009], 'horn', '#e0d2ab', [k * 0.785, 0, 0], 0);
      b.box(0.003, 0.36, 0.002, [s * 0.0085, -0.3, -0.0225], 'horn', '#e0d2ab', undefined, 0);
    }
    b.pipe([[0, 0.02, 0.026], [0, -0.02, 0.05], [0, 0.06, 0.062], [0, 0.13, 0.058]], 0.0042, 'metal', blued(), 6);
  } else trigger(b, 0, 0.026);
}

/** Half a limb of the horse bow as [forward y, up z]; the other half is its mirror. */
const LIMB: [number, number][] = [[-0.02, 0], [-0.045, 0.1], [-0.05, 0.2], [-0.03, 0.32], [0.01, 0.42], [0.06, 0.5], [0.12, 0.55], [0.17, 0.57]];
function arrow(b: Bench, ty: number, z = -0.02): void {
  b.rod('y', 0.0042, 0.74, [0, ty - 0.37, z], 'wood', '#c8a46e', 7);
  // tanged iron head, sinew binding, three feathers with their barbs
  b.add(facet(tube([[0, ty - 0.735, z], [0, ty - 0.752, z], [0, ty - 0.79, z]], [[0.002, 0.0025], [0.0024, 0.0105], [0.0006, 0.0008]], 4)), 'metal', BRIGHT);
  if (!b.near) {
    b.box(0.002, 0.08, 0.022, [0, ty - 0.06, z], 'hair', '#3b3530', undefined, 0);
    return;
  }
  for (const y of [-0.722, -0.012, -0.112]) b.rod('y', 0.0052, 0.016, [0, ty + y, z], 'wool', '#d9caa4', 7);
  for (let k = 0; k < 3; k += 1) {
    const a = k * 2.094;
    const [sx, sz] = [Math.sin(a), Math.cos(a)];
    const v: number[] = [];
    for (let j = 0; j < 9; j += 1) {
      const y0 = ty - 0.024 - j * 0.0095;
      const h = 0.0145 * Math.sin(Math.min(1, (j + 1.4) / 6) * H) * (j > 6 ? 0.75 : 1);
      v.push(sx * 0.004, y0, z + sz * 0.004, sx * 0.004, y0 - 0.0098, z + sz * 0.004, sx * (0.004 + h), y0 + 0.004, z + sz * (0.004 + h));
      v.push(sx * (0.004 + h), y0 + 0.004, z + sz * (0.004 + h), sx * 0.004, y0 - 0.0098, z + sz * 0.004, sx * (0.004 + h), y0 - 0.0045, z + sz * (0.004 + h));
    }
    for (const back of [false, true]) {
      const g = new THREE.BufferGeometry();
      const w = back ? v.slice() : v;
      if (back) for (let i = 0; i < w.length; i += 9) for (let c = 0; c < 3; c += 1) [w[i + c], w[i + 3 + c]] = [w[i + 3 + c], w[i + c]];
      g.setAttribute('position', new THREE.Float32BufferAttribute(w, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: (w.length / 3) * 2 }, (_, i) => (i * 0.37) % 1), 2));
      g.computeVertexNormals();
      b.add(g, 'hair', k ? '#3b3530' : '#e4dccb');
    }
  }
}
/** Horn-and-sinew recurve bow, its limbs sweeping forward from a bound grip, an arrow on the string. */
function bow(b: Bench): void {
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3(LIMB.map(([y, z]) => new THREE.Vector3(0, y, s * z)));
    const n = b.near ? 22 : 7;
    const pts = curve.getPoints(n).map((p) => p.toArray() as V);
    // broad flat limbs narrowing to stiff ears
    b.add(tube(pts, pts.map((_, i) => { const t = i / n; return t > 0.72 ? [0.0085, 0.012 - (t - 0.72) * 0.012] : [0.0145 - Math.abs(t - 0.35) * 0.008, 0.0072]; }), b.near ? 12 : 5, true, new THREE.Vector3(1, 0, 0)), 'horn', (p, c) => {
      const t = Math.abs(p.z) / 0.57;
      c.set(t > 0.86 ? '#e2cfb0' : '#b8925c').multiplyScalar(1 + 0.12 * Math.sin(p.z * 160 + p.x * 200) * (t < 0.86 ? 1 : 0.3));
      if (p.y < -0.052 + t * 0.02 && t < 0.8) c.multiplyScalar(0.72); // sinew back
    });
    if (b.near) {
      const wrap = (z0: number, y0: number, count: number, tilt: number, hex: string) => {
        for (let k = 0; k < count; k += 1) b.add(new THREE.TorusGeometry(0.0125, 0.002, 5, 12), 'leather', hex, [0, y0 + k * 0.0036 * tilt, s * (z0 + k * 0.0036)], [0, 0, 0], [1.05, 0.85, 1]);
      };
      wrap(0.092, -0.044, 9, 0.02, '#5a3c24');
      wrap(0.44, 0.022, 8, 0.6, '#5a3c24');
      // painted bands
      for (const z of [0.2, 0.26]) b.add(new THREE.TorusGeometry(0.0125, 0.0022, 5, 12), 'paint', '#a32a22', [0, z === 0.2 ? -0.05 : -0.043, s * z], [0, 0, 0], [1.12, 0.72, 1.4]);
      b.rivets([0, LIMB[7][0], s * 0.16], [0, LIMB[7][0], s * 0.16], 1, 0.005, BRASS);
    }
  }
  b.add(tube([[0, -0.034, -0.085], [0, -0.027, -0.04], [0, -0.024, 0], [0, -0.027, 0.04], [0, -0.034, 0.085]], [[0.0135, 0.014], [0.0155, 0.0175], [0.0165, 0.0185], [0.0155, 0.0175], [0.0135, 0.014]], b.near ? 14 : 6, true, new THREE.Vector3(0, 1, 0)), 'cotton', (p, c) => c.set('#e2d9c6').multiplyScalar(0.88 + 0.14 * Math.abs(Math.sin(p.z * 330))));
  const [ty, tz] = LIMB[LIMB.length - 1];
  b.pipe([[0, ty, -tz], [0, ty, 0], [0, ty, tz]], 0.002, 'wool', '#cfc4a8', 5);
  arrow(b, ty);
}

/** Koummiya: a double-edged blade curving forward, brass-bound horn hilt with a peacock-tail pommel. */
function khanjar(b: Bench): void {
  const pts: V[] = [[0, -0.05, 0], [0, -0.12, -0.006], [0, -0.18, -0.002], [0, -0.235, 0.012], [0, -0.28, 0.032], [0, -0.312, 0.052]];
  b.add(facet(tube(pts, [[0.0032, 0.0165], [0.0032, 0.0165], [0.003, 0.0155], [0.0028, 0.0125], [0.002, 0.007], [0.0004, 0.0006]], b.near ? 8 : 4)), 'metal', '#c9cdd1');
  if (b.near) for (const s of [-1, 1]) b.pipe([[s * 0.0026, -0.06, 0], [s * 0.0028, -0.14, -0.005], [s * 0.0026, -0.21, 0.004]], 0.001, 'metal', '#6d7074', 4); // fuller
  b.add(tube([[0, -0.048, 0], [0, -0.02, 0], [0, 0.01, 0], [0, 0.04, 0]], [[0.011, 0.017], [0.0105, 0.0135], [0.0115, 0.0145], [0.012, 0.018]], b.near ? 12 : 6), 'horn', '#3a2618');
  b.add(tube([[0, -0.056, 0], [0, -0.04, 0]], [[0.0125, 0.028], [0.0125, 0.0225]], b.near ? 14 : 6), 'metal', blued(BRASS));
  b.add(tube([[0, 0.034, 0], [0, 0.05, 0], [0, 0.066, 0]], [[0.012, 0.02], [0.012, 0.032], [0.008, 0.022]], b.near ? 14 : 6), 'metal', blued(BRASS));
  if (b.near) {
    for (const y of [-0.022, 0.0, 0.022]) b.add(tube([[0, y - 0.002, 0], [0, y + 0.002, 0]], [[0.0125, 0.0158], [0.0125, 0.0158]], 12), 'metal', '#d9d9d4');
    for (const s of [-1, 1]) {
      // chased scrolls on guard and pommel
      for (let k = 0; k < 3; k += 1) b.add(new THREE.TorusGeometry(0.0042, 0.0006, 4, 10, 4.5), 'metal', '#7c5d24', [s * 0.0126, -0.048, -0.015 + k * 0.015], [0, H, k * 2]);
      b.rivets([s * 0.0125, 0.05, -0.016], [s * 0.0125, 0.05, 0.016], 5, 0.0022, '#e9d9a8');
      b.add(new THREE.SphereGeometry(0.0036, 8, 6), 'glass', '#a3231f', [s * 0.0125, -0.048, 0]);
    }
  }
}

/** Felling axe: a bearded head wedged on a long ash handle; the edge faces -z. */
function axe(b: Bench): void {
  b.add(tube([[0, 0.3, 0.006], [0, 0.26, 0.0], [0, 0.1, -0.004], [0, -0.2, 0.003], [0, -0.46, 0], [0, -0.53, 0]], [[0.013, 0.021], [0.0115, 0.0165], [0.011, 0.015], [0.0112, 0.0155], [0.011, 0.0175], [0.01, 0.0165]], b.near ? 12 : 5), 'wood', walnut('#a87c4c', 0.5));
  const head = new THREE.Shape();
  head.moveTo(0.035, -0.045);
  head.lineTo(0.035, 0.04);
  head.lineTo(-0.02, 0.036);
  head.quadraticCurveTo(-0.07, 0.05, -0.105, 0.085);
  head.quadraticCurveTo(-0.128, 0, -0.105, -0.072);
  head.quadraticCurveTo(-0.06, -0.045, -0.02, -0.042);
  head.closePath();
  // ground down to an edge on the cutting side
  const g = new THREE.ExtrudeGeometry(head, { depth: 0.032, steps: 1, bevelEnabled: false, curveSegments: b.near ? 10 : 3 });
  g.translate(0, 0, -0.016);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const z = p.getX(i);
    p.setXYZ(i, p.getZ(i) * Math.max(0.04, Math.min(1, (z + 0.118) / 0.1)), p.getY(i) - 0.47, z);
  }
  g.computeVertexNormals();
  b.add(g, 'metal', (q, c) => c.set(q.z < -0.082 ? '#c9ccd0' : '#4a4a4c').multiplyScalar(1 + 0.3 * noise(q.clone().multiplyScalar(14))));
  if (b.near) {
    b.box(0.006, 0.012, 0.03, [0, -0.533, 0], 'metal', '#77756e', undefined, 0.001);
    for (let k = 0; k < 7; k += 1) b.add(new THREE.TorusGeometry(0.0128, 0.0022, 5, 12), 'leather', '#4a2f1c', [0, 0.14 + k * 0.0046, -0.004], [H, 0, 0], [1, 1.3, 1]);
  }
}

/** Quarryman's sledge: an octagonal head, faces mushroomed by use. */
function sledge(b: Bench): void {
  b.add(tube([[0, 0.3, 0], [0, 0.1, 0], [0, -0.2, 0.002], [0, -0.5, 0]], [[0.0135, 0.018], [0.012, 0.0155], [0.0118, 0.0152], [0.0115, 0.0155]], b.near ? 12 : 5), 'wood', walnut('#a87c4c', 0.5));
  b.add(facet(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 8, 1)), 'metal', blued('#55565a'), [0, -0.47, 0], [H, 0.39, 0]);
  for (const s of [-1, 1]) b.add(facet(new THREE.CylinderGeometry(s > 0 ? 0.034 : 0.03, s > 0 ? 0.03 : 0.034, 0.014, b.near ? 14 : 8)), 'metal', BRIGHT, [0, -0.47, s * 0.068], [H, 0, 0]);
  if (b.near) for (let k = 0; k < 9; k += 1) b.add(new THREE.TorusGeometry(0.0145, 0.0022, 5, 12), 'wool', '#8d7148', [0, -0.4 + k * 0.0046, 0], [H, 0, 0], [1, 1.2, 1]);
}

/** Skinner's knife: a short belly blade, scales pinned to the tang. */
function knife(b: Bench): void {
  b.add(facet(tube([[0, -0.05, 0], [0, -0.09, -0.004], [0, -0.13, -0.002], [0, -0.165, 0.007], [0, -0.182, 0.014]], [[0.0016, 0.012], [0.0016, 0.0175], [0.0015, 0.0165], [0.0011, 0.009], [0.0003, 0.0008]], b.near ? 8 : 4)), 'metal', '#c4c8cc');
  b.add(tube([[0, -0.048, 0], [0, -0.01, 0.002], [0, 0.03, 0], [0, 0.058, 0.004]], [[0.0085, 0.012], [0.0095, 0.0145], [0.009, 0.0125], [0.0095, 0.0155]], b.near ? 10 : 5), 'wood', walnut('#6b3f22', 0.4));
  if (b.near) for (const y of [-0.03, 0.005, 0.04]) b.rod('x', 0.0028, 0.0205, [0, y, 0.001], 'metal', BRASS, 7);
}

const BUILD = { rifleBolt, pistolSlide, smgBolt, musketCock, shotgunBarrels, rifle, pistol, musket, smg, sling, shotgun, crossbow, bow, khanjar, axe, sledge, knife, arrow: (b: Bench) => arrow(b, 0.17), crate: (b: Bench) => {
  // the ammunition box carried off the convoy: slatted, rope handles, stencil bar
  b.box(0.55, 0.42, 0.32, [0, 0, 0], 'wood', planks('#5d6840', 'y', 0.14), undefined, 0.008);
  for (const x of [-0.25, 0.25]) for (const z of [-0.165, 0.165]) b.box(0.05, 0.43, 0.014, [x, 0, z], 'wood', '#4b5532', undefined, 0.003);
  for (const s of [-1, 1]) b.pipe([[s * 0.278, 0.06, -0.07], [s * 0.3, 0.01, -0.03], [s * 0.3, 0.01, 0.03], [s * 0.278, 0.06, 0.07]], 0.009, 'wool', '#b79f6e', 6).box(0.012, 0.05, 0.2, [s * 0.28, 0.08, 0], 'wood', '#4b5532', undefined, 0.003);
  b.box(0.3, 0.05, 0.012, [0, 0.02, -0.162], 'paint', '#d9d3b8', undefined, 0.001);
  for (const x of [-0.12, 0.12]) b.box(0.035, 0.07, 0.012, [x, 0.17, -0.163], 'metal', '#3b3c38', undefined, 0.002);
} };
export type ArmKind = keyof typeof BUILD;

const made = new Map<string, THREE.BufferGeometry>();
export function armGeometry(kind: ArmKind, near: boolean): THREE.BufferGeometry {
  const key = `${kind}:${near}`;
  let g = made.get(key);
  if (!g) {
    const b = new Bench(near);
    BUILD[kind](b);
    made.set(key, (g = b.build()));
  }
  return g;
}

/** Hand space → how far ahead shots leave, and whether it is worn at the belt. */
const CARRY: Partial<Record<ArmKind, { muzzle: number; pistol?: boolean }>> = {
  rifle: { muzzle: -0.96 }, pistol: { muzzle: -0.19, pistol: true }, musket: { muzzle: -1.27 }, smg: { muzzle: -0.52 }, sling: { muzzle: -0.44, pistol: true },
  shotgun: { muzzle: -0.78 }, crossbow: { muzzle: -0.56 }, bow: { muzzle: -0.62 },
};
const LIGHT = new Set<ArmKind>(['rifleBolt', 'pistolSlide', 'smgBolt', 'musketCock']);

let shared: THREE.MeshStandardMaterial | null = null;
/** One material for everything held or built by hand. */
export const gearMaterial = (): THREE.MeshStandardMaterial => (shared ??= hideMaterial({}, { key: 'gear' }));

export function arm(kind: ArmKind, near = false): THREE.Mesh {
  const m = new THREE.Mesh(armGeometry(kind, near), gearMaterial());
  m.name = kind;
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData = { arm: kind, muzzle: CARRY[kind]?.muzzle ?? 0, pistol: CARRY[kind]?.pistol ?? false };
  const how = PARTS[kind];
  if (how) {
    const part = new THREE.Mesh(armGeometry(how.kind, true), gearMaterial());
    part.name = how.kind;
    part.castShadow = !LIGHT.has(how.kind);
    part.receiveShadow = true;
    part.visible = near;
    m.add(part);
    m.userData.part = part;
  }
  return m;
}

/** Swap a held thing for its close or its light body (generated models are left alone). */
export function detailArm(o: THREE.Object3D, near: boolean): void {
  if (!o.userData.arm) return;
  (o as THREE.Mesh).geometry = armGeometry(o.userData.arm as ArmKind, near);
  if (o.userData.part) (o.userData.part as THREE.Object3D).visible = near;
}
