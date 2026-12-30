import * as THREE from 'three';
import { Assembly, both, loft, sculpt, tube, wrapUv, type Blob, type Paint, type Ring, type Surface, type Weigh } from '../assets/Sculpt';
import { clamp } from '../utils/noise';

export type Outfit =
  | 'fidai'
  | 'french'
  | 'lieutenant'
  | 'mokhazni'
  | 'khalifa'
  | 'zahra'
  | 'lahcen'
  | 'villager'
  | 'villagerF'
  | 'prisoner';

// Bone indices
export const ROOT = 0, HIPS = 1, SPINE = 2, CHEST = 3, NECK = 4, HEAD = 5;
export const UARM_L = 6, FARM_L = 7, HAND_L = 8, UARM_R = 9, FARM_R = 10, HAND_R = 11;
export const THIGH_L = 12, SHIN_L = 13, FOOT_L = 14, THIGH_R = 15, SHIN_R = 16, FOOT_R = 17;
export const JAW = 18, EYE_L = 19, EYE_R = 20, LID_L = 21, LID_R = 22, HAT = 23;

export const BONE_DEFS: [number, number, number, number][] = [
  // parent, x, y, z (offset from parent)
  [-1, 0, 0, 0],
  [ROOT, 0, 0.98, 0],
  [HIPS, 0, 0.16, 0],
  [SPINE, 0, 0.24, 0],
  [CHEST, 0, 0.185, 0],
  [NECK, 0, 0.08, 0],
  [CHEST, 0.21, 0.15, 0],
  [UARM_L, 0, -0.29, 0],
  [FARM_L, 0, -0.26, 0],
  [CHEST, -0.21, 0.15, 0],
  [UARM_R, 0, -0.29, 0],
  [FARM_R, 0, -0.26, 0],
  [HIPS, 0.1, -0.04, 0],
  [THIGH_L, 0, -0.44, 0],
  [SHIN_L, 0, -0.44, 0],
  [HIPS, -0.1, -0.04, 0],
  [THIGH_R, 0, -0.44, 0],
  [SHIN_R, 0, -0.44, 0],
  [HEAD, 0, 0.07, 0.005],
  [HEAD, 0.032, 0.115, 0.0745],
  [HEAD, -0.032, 0.115, 0.0745],
  [HEAD, 0.032, 0.115, 0.0745],
  [HEAD, -0.032, 0.115, 0.0745],
  [HEAD, 0, 0.17, -0.01],
];
/** rest position of every bone in the body's space */
export const REST: THREE.Vector3[] = [];
for (const [parent, x, y, z] of BONE_DEFS) REST.push(new THREE.Vector3(x, y, z).add(parent >= 0 ? REST[parent] : new THREE.Vector3()));

type Face = {
  /** heavier jaw, longer nose, fuller cheeks: around 0 */
  jaw?: number;
  nose?: number;
  cheek?: number;
  old?: boolean;
  female?: boolean;
  beard?: { color: string; length: number; full: boolean };
  moustache?: string;
  brow: string;
  eyes?: string;
};
type Head = 'hood' | 'kepi' | 'kepiOfficer' | 'turban' | 'fez' | 'scarf' | 'haik' | 'bare' | 'hoodDown';
type Extra = 'bandolier' | 'pouches' | 'cloak' | 'satchel' | 'samBrowne' | 'dagger' | 'buttons' | 'sfifa' | 'necklace' | 'puttees' | 'boots' | 'epaulettes' | 'packstraps';
type Palette = {
  skin: string;
  cloth: Surface;
  torso: string;
  sleeve: string;
  /** sleeve width at the shoulder and the cuff */
  arm: [number, number];
  skirt?: { color: string; length: number; bottom: number };
  legs: string;
  /** leg width: 1 = close-fitting */
  baggy: number;
  shin?: string;
  feet: string;
  pointed?: boolean;
  belt?: string;
  head: Head;
  headColor: string;
  hair: string;
  trim?: string;
  extra?: Extra[];
  cloak?: string;
  face: Face;
};

const PALETTES: Record<Outfit, Palette> = {
  fidai: {
    skin: '#a8714c', cloth: 'striped', torso: '#6a4c33', sleeve: '#6a4c33', arm: [0.07, 0.088],
    skirt: { color: '#6a4c33', length: 0.78, bottom: 0.3 }, legs: '#d8d0bd', baggy: 1.25, feet: '#c49a45', pointed: true, belt: '#8c2a22',
    head: 'hood', headColor: '#644830', hair: '#1d130c', trim: '#c9a86a', extra: ['bandolier', 'satchel', 'dagger', 'sfifa'],
    face: { jaw: 0.25, brow: '#1a110b', beard: { color: '#22160e', length: 0.03, full: true }, moustache: '#22160e' },
  },
  french: {
    skin: '#d8a888', cloth: 'wool', torso: '#8b7f55', sleeve: '#877b52', arm: [0.064, 0.05],
    skirt: { color: '#8b7f55', length: 0.24, bottom: 0.2 }, legs: '#7f744d', baggy: 1.1, shin: '#6b6346', feet: '#2b2018', belt: '#4a3523',
    head: 'kepi', headColor: '#a19366', hair: '#4a3320', extra: ['pouches', 'buttons', 'puttees', 'packstraps'],
    face: { brow: '#4a3320', eyes: '#5a7486' },
  },
  lieutenant: {
    skin: '#e0b090', cloth: 'wool', torso: '#6c6443', sleeve: '#6c6443', arm: [0.063, 0.05],
    skirt: { color: '#6c6443', length: 0.34, bottom: 0.225 }, legs: '#7d7450', baggy: 1.35, shin: '#3a2a1c', feet: '#2a1b10', belt: '#3a2618',
    head: 'kepiOfficer', headColor: '#1f2a4a', hair: '#4a3322', extra: ['samBrowne', 'buttons', 'boots', 'epaulettes'],
    face: { nose: 0.3, brow: '#4a3322', moustache: '#5a4030', eyes: '#6a7f8a' },
  },
  mokhazni: {
    skin: '#9c6845', cloth: 'wool', torso: '#24304e', sleeve: '#d9d3c4', arm: [0.068, 0.08],
    skirt: { color: '#222d49', length: 0.86, bottom: 0.34 }, legs: '#d9d3c4', baggy: 1.3, feet: '#5a3a22', belt: '#9a2a1f',
    head: 'turban', headColor: '#ebe6da', hair: '#15100c', trim: '#b8382c', extra: ['cloak', 'pouches', 'sfifa'], cloak: '#1b2440',
    face: { jaw: 0.3, nose: 0.2, brow: '#15100c', beard: { color: '#1d140e', length: 0.025, full: true }, moustache: '#1d140e' },
  },
  khalifa: {
    skin: '#a57250', cloth: 'cotton', torso: '#efeadf', sleeve: '#efeadf', arm: [0.07, 0.1],
    skirt: { color: '#efeadf', length: 0.92, bottom: 0.34 }, legs: '#efeadf', baggy: 1.3, feet: '#e0c25a', pointed: true, belt: '#b08a3a',
    head: 'fez', headColor: '#a51d1d', hair: '#1a120c', trim: '#c9a24a', extra: ['cloak', 'dagger', 'sfifa'], cloak: '#2f5a3e',
    face: { cheek: 0.5, brow: '#1a120c', beard: { color: '#2a1d14', length: 0.02, full: false }, moustache: '#2a1d14' },
  },
  zahra: {
    skin: '#b07a55', cloth: 'cotton', torso: '#3b3f7a', sleeve: '#3b3f7a', arm: [0.06, 0.092],
    skirt: { color: '#3b3f7a', length: 0.96, bottom: 0.33 }, legs: '#3b3f7a', baggy: 1, feet: '#b0302a', pointed: true, belt: '#d1a64a',
    head: 'scarf', headColor: '#a0384a', hair: '#1a100a', trim: '#e0bd68', extra: ['sfifa', 'necklace'],
    face: { female: true, brow: '#1a100a' },
  },
  lahcen: {
    skin: '#9c6a48', cloth: 'striped', torso: '#77746a', sleeve: '#77746a', arm: [0.07, 0.092],
    skirt: { color: '#77746a', length: 0.84, bottom: 0.31 }, legs: '#d8d0bd', baggy: 1.25, feet: '#d1a64a', pointed: true, belt: '#4a3523',
    head: 'hoodDown', headColor: '#ebe6da', hair: '#c9c2b5', trim: '#e6e0d2', extra: ['sfifa'],
    face: { old: true, nose: 0.4, brow: '#b8b0a2', beard: { color: '#d2cbbe', length: 0.055, full: true }, moustache: '#d2cbbe' },
  },
  villager: {
    skin: '#9a6644', cloth: 'striped', torso: '#8a7a62', sleeve: '#8a7a62', arm: [0.07, 0.09],
    skirt: { color: '#8a7a62', length: 0.82, bottom: 0.31 }, legs: '#d8d0bd', baggy: 1.25, feet: '#c49a45', pointed: true,
    head: 'turban', headColor: '#d9d2c2', hair: '#1d140e', trim: '#d8ccb2', extra: ['sfifa'],
    face: { brow: '#1d140e', beard: { color: '#2a1d14', length: 0.03, full: true }, moustache: '#2a1d14' },
  },
  villagerF: {
    skin: '#a87452', cloth: 'cotton', torso: '#efe9de', sleeve: '#efe9de', arm: [0.066, 0.09],
    skirt: { color: '#efe9de', length: 0.95, bottom: 0.35 }, legs: '#efe9de', baggy: 1, feet: '#8a2a22', pointed: true,
    head: 'haik', headColor: '#f1ece2', hair: '#1a100a',
    face: { female: true, brow: '#1a100a' },
  },
  prisoner: {
    skin: '#9a6644', cloth: 'wool', torso: '#6e6a62', sleeve: '#6e6a62', arm: [0.066, 0.07],
    skirt: { color: '#6e6a62', length: 0.5, bottom: 0.255 }, legs: '#7a756a', baggy: 1.2, feet: '#7c5237',
    head: 'bare', headColor: '#1d140e', hair: '#1d140e',
    face: { cheek: -0.6, brow: '#1d140e', beard: { color: '#2a1d14', length: 0.014, full: true }, moustache: '#2a1d14' },
  },
};

/** What differs from one villager or soldier to the next: cloth, skin, face, beard. */
const VARIANTS: Partial<Record<Outfit, Partial<Palette>[]>> = {
  french: [
    { skin: '#dcae90', hair: '#7a5a34', face: { jaw: 0.4, brow: '#7a5a34', eyes: '#6f8894', moustache: '#8a6a40' } },
    { skin: '#c89a78', hair: '#2a1c12', face: { nose: 0.4, cheek: -0.3, brow: '#2a1c12', eyes: '#4a3826', beard: { color: '#5b432f', length: 0.004, full: true } } },
  ],
  mokhazni: [
    { skin: '#8a5a3a', headColor: '#e2d9c4', face: { cheek: -0.3, nose: 0.5, brow: '#15100c', moustache: '#1d140e' } },
    { skin: '#7c4e32', headColor: '#c9bfa6', face: { jaw: -0.2, brow: '#15100c', beard: { color: '#1a120c', length: 0.045, full: true }, moustache: '#1a120c' } },
  ],
  villager: [
    { torso: '#5f5142', sleeve: '#5f5142', skirt: { color: '#5f5142', length: 0.84, bottom: 0.32 }, headColor: '#c8963c', skin: '#8a5a3c', face: { old: true, nose: 0.4, brow: '#6d6258', beard: { color: '#8d8478', length: 0.045, full: true }, moustache: '#8d8478' } },
    { torso: '#b9ab90', sleeve: '#b9ab90', skirt: { color: '#b9ab90', length: 0.8, bottom: 0.3 }, headColor: '#efe9dc', trim: '#7a5a3a', skin: '#a87450', face: { jaw: -0.2, cheek: 0.3, brow: '#1d140e', moustache: '#1d140e' } },
    { torso: '#4d5a63', sleeve: '#4d5a63', skirt: { color: '#4d5a63', length: 0.82, bottom: 0.31 }, headColor: '#d9d2c2', face: { jaw: 0.3, brow: '#1d140e', beard: { color: '#201610', length: 0.02, full: false }, moustache: '#201610' } },
  ],
  villagerF: [
    { torso: '#e3d3b6', sleeve: '#e3d3b6', skirt: { color: '#e3d3b6', length: 0.95, bottom: 0.35 }, headColor: '#e8dabf', feet: '#c49a45' },
    { torso: '#6d3f4a', sleeve: '#6d3f4a', skirt: { color: '#6d3f4a', length: 0.95, bottom: 0.34 }, headColor: '#efe7da', skin: '#93623f' },
  ],
};
export const variantCount = (o: Outfit): number => 1 + (VARIANTS[o]?.length ?? 0);
const palette = (o: Outfit, variant: number): Palette => ({ ...PALETTES[o], ...(variant > 0 ? VARIANTS[o]?.[variant - 1] : undefined) });

/** Headgear that can be knocked off, and what it weighs down to: null when tied or part of the robe. */
export const looseHat = (o: Outfit): boolean => ['kepi', 'kepiOfficer', 'fez'].includes(PALETTES[o].head);

// ------------------------------------------------------------- soft parts

/** Cloth hanging from the body: chains of points, neighbours tied together (see Garments.ts). */
export type Drape = {
  /** the bone its top hangs from */
  pin: number;
  /** first bone of the drape; bone = first + chain * segments + segment */
  first: number;
  chains: number;
  segments: number;
  /** rest points, chain by chain, segments + 1 to a chain */
  points: THREE.Vector3[];
  /** neighbours tied round: all the way, or an open cloak */
  closed: boolean;
  /** clearance from the legs and the back (m) */
  margin: number;
};

type Skirt = { top: number; bottom: number; hem: number; r0: number; r1: number };
const skirtOf = (p: Palette): Skirt | null => (p.skirt ? { top: 1.1, hem: 1.1 - p.skirt.length, bottom: 1.1 - p.skirt.length, r0: 0.168, r1: p.skirt.bottom } : null);
const CLOAK = { top: 1.56, hem: 0.3, arc: 2.3 };
const cloakRing = (t: number): Ring => {
  // off the shoulders and out
  const s = Math.min(1, t / 0.1) ** 0.4;
  return { y: CLOAK.top + (CLOAK.hem - CLOAK.top) * t, rx: 0.1 + 0.215 * s + 0.075 * t, rz: 0.1 + 0.075 * s + 0.14 * t, z: -0.015 - 0.03 * t };
};

export function drapesOf(outfit: Outfit): Drape[] {
  const p = PALETTES[outfit];
  const out: Drape[] = [];
  let first = BONE_DEFS.length;
  const push = (d: Omit<Drape, 'first'>) => {
    out.push({ ...d, first });
    first += d.chains * d.segments;
  };
  const s = skirtOf(p);
  if (s) {
    const chains = 8;
    const segments = p.skirt!.length > 0.6 ? 3 : 1;
    const points: THREE.Vector3[] = [];
    for (let c = 0; c < chains; c += 1) {
      const a = (c / chains) * Math.PI * 2;
      for (let k = 0; k <= segments; k += 1) {
        const t = k / segments;
        const r = s.r0 + (s.r1 - s.r0) * t;
        points.push(new THREE.Vector3(Math.sin(a) * r, s.top + (s.hem - s.top) * t, Math.cos(a) * r * 0.88));
      }
    }
    push({ pin: HIPS, chains, segments, points, closed: true, margin: 0.045 });
  }
  if (p.extra?.includes('cloak')) {
    const chains = 6;
    const segments = 3;
    const points: THREE.Vector3[] = [];
    for (let c = 0; c < chains; c += 1) {
      const a = Math.PI - CLOAK.arc + ((c / (chains - 1)) * 2) * CLOAK.arc;
      for (let k = 0; k <= segments; k += 1) {
        const r = cloakRing(0.16 + 0.84 * (k / segments));
        points.push(new THREE.Vector3(Math.sin(a) * r.rx, r.y, (r.z ?? 0) + Math.cos(a) * r.rz));
      }
    }
    push({ pin: CHEST, chains, segments, points, closed: false, margin: 0.07 });
  }
  if (p.head === 'turban') {
    // the loose end of the rezza hangs behind the ear
    push({ pin: HEAD, chains: 1, segments: 3, points: [0, 1, 2, 3].map((k) => new THREE.Vector3(0.05, 1.795 - k * 0.09, -0.11 - k * 0.006)), closed: false, margin: 0.02 });
  }
  if (p.head === 'scarf') {
    push({ pin: HEAD, chains: 1, segments: 3, points: [0, 1, 2, 3].map((k) => new THREE.Vector3(0, 1.685 - k * 0.13, -0.135 - k * 0.012)), closed: false, margin: 0.02 });
  }
  return out;
}

/** Run the cloth's length the other way (tubes are drawn along themselves). */
const turnUv = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getY(i), uv.getX(i));
  return g;
};

// ------------------------------------------------------------- painting

const C = new THREE.Color();
const DUST = new THREE.Color('#a58a66');
const wobble = (x: number, y: number, z: number) => Math.sin(x * 31 + Math.sin(z * 23) * 2) * Math.sin(y * 27 + x * 13) * Math.sin(z * 29 + y * 11);
/** Worn cloth: dust climbing from the hem, bleached shoulders, patches rubbed thin. */
const worn = (hex: string, wear = 1): Paint => {
  const base = new THREE.Color(hex);
  return (p, c, n) => {
    const patch = wobble(p.x, p.y, p.z);
    c.copy(base).multiplyScalar(1 + patch * 0.1 * wear + Math.max(0, n.y) * 0.08);
    const dust = clamp((0.5 - p.y) / 0.45 + patch * 0.35, 0, 1) * 0.5 * wear;
    c.lerp(DUST, dust);
  };
};
const shade = (hex: string, f: number): string => `#${new THREE.Color(hex).multiplyScalar(f).getHexString()}`;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------- weights

const solid = (bone: number): Weigh => (_p, i, w) => {
  i[0] = bone;
  w[0] = 1;
};
const spine: Weigh = (p, i, w) => {
  const chest = sstep(1.22, 1.42, p.y);
  const hips = 1 - sstep(1.02, 1.2, p.y);
  const neck = sstep(1.55, 1.62, p.y);
  i[0] = HIPS; i[1] = SPINE; i[2] = CHEST; i[3] = NECK;
  w[0] = hips;
  w[1] = (1 - hips) * (1 - chest);
  w[2] = (1 - hips) * chest * (1 - neck);
  w[3] = (1 - hips) * chest * neck;
};
const armWeights = (left: boolean): Weigh => {
  const [u, f, h] = left ? [UARM_L, FARM_L, HAND_L] : [UARM_R, FARM_R, HAND_R];
  return (p, i, w) => {
    const out = sstep(0.12, 0.215, Math.abs(p.x) + (1.53 - p.y) * 0.35);
    const fore = 1 - sstep(REST[f].y - 0.055, REST[f].y + 0.055, p.y);
    const hand = 1 - sstep(REST[h].y - 0.02, REST[h].y + 0.012, p.y);
    i[0] = CHEST; i[1] = u; i[2] = f; i[3] = h;
    w[0] = 1 - out;
    w[1] = out * (1 - fore);
    w[2] = out * fore * (1 - hand);
    w[3] = out * fore * hand;
  };
};
const legWeights = (left: boolean): Weigh => {
  const [t, s, f] = left ? [THIGH_L, SHIN_L, FOOT_L] : [THIGH_R, SHIN_R, FOOT_R];
  return (p, i, w) => {
    const hip = sstep(0.88, 1.0, p.y);
    const shin = 1 - sstep(REST[s].y - 0.06, REST[s].y + 0.06, p.y);
    const foot = 1 - sstep(REST[f].y - 0.015, REST[f].y + 0.04, p.y);
    i[0] = HIPS; i[1] = t; i[2] = s; i[3] = f;
    w[0] = hip;
    w[1] = (1 - hip) * (1 - shin);
    w[2] = (1 - hip) * shin * (1 - foot);
    w[3] = (1 - hip) * shin * foot;
  };
};
/** Robes seen from afar: the hem follows the thighs, no simulation. */
const followLegs = (bone: number, top: number, span: number, amount: number): Weigh => (p, i, w) => {
  const t = clamp((top - p.y) / span, 0, 1) * amount * Math.min(1, Math.abs(p.x) / 0.12);
  i[0] = bone;
  i[1] = p.x >= 0 ? THIGH_L : THIGH_R;
  w[0] = 1 - t;
  w[1] = t;
};
/** Robes close up: each vertex between two chains and two links of the simulated cloth. */
const hang = (d: Drape, angle0: number, span: number, top: number, hem: number): Weigh => (p, i, w) => {
  let a = Math.atan2(p.x, p.z - (d.closed ? 0 : -0.02)) - angle0;
  if (d.closed || a < -0.2) a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const u = d.chains === 1 ? 0 : clamp(a / span, 0, 1) * (d.closed ? d.chains : d.chains - 1);
  const c0 = Math.min(Math.floor(u), d.closed ? d.chains : d.chains - 1) % d.chains;
  const c1 = d.closed ? (c0 + 1) % d.chains : Math.min(c0 + 1, d.chains - 1);
  const fu = u - Math.floor(u);
  const t = clamp((top - p.y) / (top - hem), 0, 1) * d.segments;
  const s0 = clamp(Math.floor(t - 0.5), 0, d.segments - 1);
  const s1 = Math.min(s0 + 1, d.segments - 1);
  const fs = s0 === s1 ? 0 : clamp(t - 0.5 - s0, 0, 1);
  i[0] = d.first + c0 * d.segments + s0; i[1] = d.first + c1 * d.segments + s0;
  i[2] = d.first + c0 * d.segments + s1; i[3] = d.first + c1 * d.segments + s1;
  w[0] = (1 - fu) * (1 - fs); w[1] = fu * (1 - fs); w[2] = (1 - fu) * fs; w[3] = fu * fs;
};

// ------------------------------------------------------------- body

const TORSO: Ring[] = [
  { y: 0.9, rx: 0.15, rz: 0.115 }, { y: 0.97, rx: 0.166, rz: 0.13, z: -0.004 }, { y: 1.06, rx: 0.16, rz: 0.122 }, { y: 1.12, rx: 0.156, rz: 0.117, z: 0.004 },
  { y: 1.2, rx: 0.162, rz: 0.12, z: 0.006 }, { y: 1.29, rx: 0.176, rz: 0.128, z: 0.006 }, { y: 1.38, rx: 0.19, rz: 0.132, z: 0.002 }, { y: 1.46, rx: 0.198, rz: 0.122, z: -0.004 },
  { y: 1.515, rx: 0.186, rz: 0.1, z: -0.01 }, { y: 1.555, rx: 0.135, rz: 0.084, z: -0.012 }, { y: 1.59, rx: 0.068, rz: 0.068, z: -0.008 },
];
const torsoAt = (y: number): Ring => {
  let j = 0;
  while (j < TORSO.length - 2 && TORSO[j + 1].y < y) j += 1;
  const a = TORSO[j];
  const b = TORSO[j + 1];
  const t = clamp((y - a.y) / (b.y - a.y), 0, 1);
  const mix = (u = 0, v = 0) => u + (v - u) * t;
  return { y, rx: mix(a.rx, b.rx), rz: mix(a.rz, b.rz), z: mix(a.z, b.z) };
};
/** A point on the clothed torso, `lift` off the cloth. */
const onTorso = (angle: number, y: number, lift: number): [number, number, number] => {
  const r = torsoAt(y);
  return [Math.sin(angle) * (r.rx + lift), y, (r.z ?? 0) + Math.cos(angle) * (r.rz + lift)];
};

/** level 0: close up (simulated cloth, fingers, full face); 1: mid distance; 2: far away */
export function buildBody(outfit: Outfit, variant: number, level: 0 | 1 | 2): THREE.BufferGeometry {
  const pal = palette(outfit, variant);
  const drapes = drapesOf(outfit);
  const near = level === 0;
  const seg = [30, 14, 8][level];
  const A = new Assembly();
  const cloth = worn(pal.torso);
  const ph = variant * 1.7 + outfit.length;
  const has = (e: Extra) => pal.extra?.includes(e) ?? false;

  // --- torso: folds pulled toward the belt, a hollow down the spine
  const loose = pal.skirt && pal.skirt.length > 0.6 ? 0.012 : 0.004;
  const rings = level === 2 ? TORSO.filter((_r, i) => i % 2 === 0) : TORSO;
  A.add(
    loft([...rings].reverse(), seg, {
      fold: (a, t) => loose + (near ? 0.0035 * Math.sin(a * 9 + ph + t * 5) * Math.sin(t * Math.PI) + 0.003 * Math.sin(a * 17 - t * 9) * t : 0) - 0.008 * Math.exp(-(((Math.abs(a) - Math.PI) / 0.25) ** 2)) * Math.sin(t * Math.PI),
    }),
    pal.cloth, cloth, spine,
  );
  // --- neck
  if (level < 2) A.add(tube([[0, 1.52, -0.012], [0, 1.58, -0.006], [0, 1.64, 0.002], [0, 1.695, 0.006]], [0.07, 0.056, 0.053, 0.055], near ? 16 : 8, false), 'skin', (p, c) => c.set(pal.skin).multiplyScalar(0.86 + 0.1 * Math.sin(Math.atan2(p.x, p.z) * 2)), (p, i, w) => {
    const h = sstep(1.59, 1.675, p.y);
    i[0] = NECK; i[1] = HEAD; w[0] = 1 - h; w[1] = h;
  });
  if (level < 2 && pal.head !== 'haik') {
    // collar: standing on the uniforms, a soft band on the robes
    const stiff = outfit === 'french' || outfit === 'lieutenant';
    A.add(loft([{ y: stiff ? 1.632 : 1.605, rx: 0.066, rz: 0.066, z: -0.002 }, { y: 1.585, rx: 0.074, rz: 0.072, z: -0.006 }, { y: 1.56, rx: 0.1, rz: 0.083, z: -0.01 }], near ? 20 : 10, { fold: () => 0.008 }), pal.cloth, shade(pal.trim ?? pal.torso, 0.9), solid(CHEST));
  }

  // --- arms and hands
  for (const left of [true, false]) {
    const s = left ? 1 : -1;
    const cuff = pal.arm[1];
    const top = pal.arm[0] * (has('cloak') ? 0.86 : 1);
    const wide = cuff > 0.075;
    const sleeve: [number, number, number, number][] = [
      [0.1, 1.52, -0.006, top * 0.6], [0.15, 1.518, -0.004, top * 0.82], [0.19, 1.498, 0, top * 0.95], [0.208, 1.45, 0, top * 0.95], [0.212, 1.36, 0, top * 0.88],
      [0.211, 1.29, -0.002, top * 0.9], [0.21, 1.24, -0.004, top * 0.92 + (wide ? 0.004 : 0)], [0.21, 1.18, 0, top * 0.62 + cuff * 0.35], [0.21, 1.09, 0, top * 0.25 + cuff * 0.72], [0.21, wide ? 1.005 : 1.0, 0, cuff],
    ];
    const pts = level === 2 ? sleeve.filter((_p, i) => [0, 2, 4, 6, 9].includes(i)) : sleeve;
    const g = tube(pts.map(([x, y, z]) => [x * s, y, z]), pts.map((q) => q[3]), [16, 9, 6][level], false);
    if (near) {
      // creases bunch at the elbow and run round the forearm
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i += 1) {
        const y = p.getY(i);
        const r = 1 + 0.05 * Math.sin(y * 150 + p.getZ(i) * 40) * Math.exp(-(((y - 1.235) / 0.05) ** 2)) + 0.025 * Math.sin(y * 90 + p.getZ(i) * 60);
        p.setX(i, s * 0.21 + (p.getX(i) - s * 0.21) * (y < 1.44 ? r : 1));
        p.setZ(i, p.getZ(i) * (y < 1.44 ? r : 1));
      }
      g.computeVertexNormals();
    }
    A.add(turnUv(g), pal.cloth, worn(pal.sleeve), armWeights(left));
    if (near) A.add(tube([[0.21 * s, 1.018, 0], [0.21 * s, 0.998, 0]], [cuff + 0.003, cuff + 0.003], 16, false), pal.cloth, shade(pal.trim ?? pal.sleeve, 0.85), solid(left ? FARM_L : FARM_R));
    addHand(A, pal, left, level);
  }

  // --- legs
  for (const left of [true, false]) {
    const s = left ? 1 : -1;
    const b = pal.baggy;
    const knee = REST[SHIN_L].y;
    const boots = has('boots');
    const wrap = has('puttees');
    const tight = boots || wrap;
    // under a robe the trousers stay close until they show below it
    const slim = pal.skirt && pal.skirt.length > 0.6 ? 0.7 : 1;
    const thigh: [number, number][] = [[1.0, 0.088 * slim], [0.93, 0.093 * b * slim], [0.8, 0.086 * b * slim], [0.66, 0.076 * b * slim], [knee + 0.05, 0.068 * b * (slim + 1) * 0.5], [knee, 0.063 * b], [knee - 0.05, tight ? 0.06 : 0.062 * b], [0.36, tight ? 0.052 : 0.06 * b], [0.22, tight ? 0.05 : 0.05 * b], [0.12, 0.044 * Math.min(b, 1.15)]];
    const pts = level === 2 ? thigh.filter((_p, i) => [0, 2, 5, 7, 9].includes(i)) : thigh;
    const g = tube(pts.map(([y]) => [0.1 * s, y, y < knee ? -0.006 : 0]), pts.map((q) => q[1]), [14, 8, 6][level], false);
    A.add(g, pal.cloth === 'striped' ? 'cotton' : pal.cloth, worn(pal.legs), legWeights(left));
    if (tight && level < 2) {
      // boots shine; puttees wind up the calf in overlapping turns
      const rows = near ? 30 : 7;
      const calf = (t: number) => 0.049 + 0.016 * Math.sin(clamp(t * 1.25, 0, 1) * Math.PI) + 0.01 * t;
      const ys = Array.from({ length: rows }, (_, i) => i / (rows - 1));
      const cg = tube(ys.map((t) => [0.1 * s, 0.1 + t * 0.35, -0.01]), ys.map((t, i) => calf(t) + (wrap && near ? (i % 3) * 0.0022 : 0.002)), near ? 14 : 8, false);
      A.add(cg, boots ? 'leather' : 'wool', boots ? shade(pal.shin!, 1.1) : worn(pal.shin!, 1.2), legWeights(left));
    }
    addFoot(A, pal, left, level);
  }

  // --- robe
  const sk = skirtOf(pal);
  if (sk) {
    const rows = [11, 5, 3][level];
    const long = pal.skirt!.length > 0.6;
    const d = drapes[0];
    const g = loft(
      Array.from({ length: rows + 1 }, (_, j) => {
        const t = j / rows;
        return { y: sk.top + (sk.hem - sk.top) * t, rx: sk.r0 + (sk.r1 - sk.r0) * t, rz: (sk.r0 + (sk.r1 - sk.r0) * t) * 0.88 };
      }),
      near ? 44 : seg + 2,
      {
        // deep folds opening toward the hem
        fold: (a, t) => (long ? (0.02 * t + 0.002) * (Math.sin(a * 7 + ph) + 0.55 * Math.sin(a * 12 + ph * 2.1) + (near ? 0.3 * Math.sin(a * 19 + 1) : 0)) * (level === 2 ? 0.5 : 1) : 0.004 * Math.sin(a * 8) * t),
        fray: near && long ? 0.02 : 0,
      },
    );
    const weigh = near ? hang(d, 0, Math.PI * 2, sk.top, sk.hem) : followLegs(HIPS, 1.05, Math.max(0.25, pal.skirt!.length * 0.9), 0.82);
    A.add(g, pal.cloth, worn(pal.skirt!.color), weigh);
    if (level < 2 && long) {
      const y = sk.hem + 0.03;
      A.add(loft([{ y: y + 0.014, rx: sk.r1 * 0.985, rz: sk.r1 * 0.87 }, { y: y - 0.012, rx: sk.r1, rz: sk.r1 * 0.88 }], near ? 44 : seg + 2, { fold: (a) => 0.0215 * (Math.sin(a * 7 + ph) + 0.55 * Math.sin(a * 12 + ph * 2.1) + (near ? 0.3 * Math.sin(a * 19 + 1) : 0)) + 0.002 }), pal.cloth, worn(shade(pal.trim ?? pal.skirt!.color, 0.75)), weigh);
    }
    if (near && has('sfifa')) {
      // sfifa: the braided seam down the front, with its little knotted buttons (aakad)
      const pts: [number, number, number][] = [];
      for (let k = 0; k <= 8; k += 1) pts.push(onTorso(0, 1.56 - k * 0.055, loose + 0.004));
      A.add(tube(pts, pts.map(() => [0.011, 0.004]), 6, false), 'cotton', pal.trim!, spine);
      for (let k = 0; k < 11; k += 1) A.add(new THREE.SphereGeometry(0.0062, 6, 5), 'cotton', shade(pal.trim!, 1.1), spine, new THREE.Matrix4().setPosition(...onTorso(0, 1.54 - k * 0.036, loose + 0.009)));
    }
  }
  // --- belt or sash
  if (pal.belt) {
    const sash = pal.cloth !== 'wool' || outfit === 'mokhazni';
    const h = sash ? 0.05 : 0.025;
    A.add(loft([-1, -0.5, 0, 0.5, 1].map((k) => ({ y: 1.1 - k * h, rx: 0.176 + (sash ? 0.004 : 0) - Math.abs(k) * 0.005, rz: 0.136 + (sash ? 0.004 : 0) - Math.abs(k) * 0.005, z: 0.002 })), near ? 26 : 12, { fold: (a, t) => (sash ? 0.003 * Math.sin(t * 16 + a * 2) : 0) + 0.004 }), sash ? 'cotton' : 'leather', worn(pal.belt, 0.4), (p, i, w) => spine(p, i, w));
    if (level < 2 && !sash) A.add(new THREE.BoxGeometry(0.045, 0.04, 0.008), 'metal', '#b89a4a', spine, new THREE.Matrix4().setPosition(0, 1.1, 0.145));
  }

  if (level < 2) addExtras(A, pal, outfit, near, has);
  // --- cloak: a selham open at the front, from the collar to the calf
  if (has('cloak')) {
    const d = drapes.find((q) => q.pin === CHEST)!;
    const n = [12, 6, 4][level];
    const g = loft(
      Array.from({ length: n + 1 }, (_, j) => cloakRing((j / n) ** 1.25)),
      near ? 34 : seg,
      { arc: [Math.PI - CLOAK.arc, Math.PI + CLOAK.arc], fold: (a, t) => 0.016 * t * (Math.sin(a * 9) + 0.6 * Math.sin(a * 15 + 1)) + 0.006, fray: near ? 0.012 : 0 },
    );
    const top = cloakRing(0.16).y;
    const wDrape = hang(d, Math.PI - CLOAK.arc, CLOAK.arc * 2, top, CLOAK.hem);
    const weigh: Weigh = near ? (p, i, w) => (p.y > top ? solid(CHEST)(p, i, w) : wDrape(p, i, w)) : followLegs(CHEST, 1.03, 0.6, 0.6);
    A.add(g, 'wool', worn(pal.cloak!, 0.8), weigh);
    if (level < 2) {
      // braided edge and the clasp at the throat
      for (const s of [-1, 1]) {
        const a = Math.PI + s * CLOAK.arc;
        const pts = Array.from({ length: near ? 11 : 5 }, (_, j) => {
          const t = (j / (near ? 10 : 4)) ** 1.25;
          const r = cloakRing(t);
          return [Math.sin(a) * (r.rx + 0.008), r.y, (r.z ?? 0) + Math.cos(a) * (r.rz + 0.008)] as [number, number, number];
        });
        A.add(tube(pts, pts.map(() => 0.007), 5, false), 'cotton', outfit === 'khalifa' ? '#c9a24a' : '#8a2f26', weigh);
      }
      A.add(tube([[-0.06, 1.55, 0.078], [0, 1.545, 0.098], [0.06, 1.55, 0.078]], [0.006, 0.01, 0.006], 6), 'cotton', '#c9a24a', solid(CHEST));
    }
  }
  addHead(A, pal, outfit, level, drapes);
  return A.build('skeleton');
}

function addHand(A: Assembly, pal: Palette, left: boolean, level: number): void {
  const s = left ? 1 : -1;
  const bone = left ? HAND_L : HAND_R;
  const h = REST[bone];
  const skin: Paint = (p, c) => {
    // knuckles and fingertips are redder, the fold of the wrist darker
    const y = h.y - p.y;
    c.set(pal.skin).multiplyScalar(0.95 - 0.1 * Math.exp(-(((y - 0.085) / 0.012) ** 2)));
    c.r *= 1 + 0.06 * sstep(0.08, 0.17, y);
  };
  const w = solid(bone);
  const at = (x: number, y: number, z: number): [number, number, number] => [h.x + x, h.y + y, h.z + z];
  A.add(tube([at(0, 0.05, 0), at(0, 0.0, 0), at(0, -0.035, 0.004), at(0, -0.07, 0.007), at(0, -0.092, 0.008)], [[0.022, 0.026], [0.02, 0.027], [0.0165, 0.036], [0.0155, 0.04], [0.013, 0.037]], level === 0 ? 12 : 6), 'skin', skin, w);
  if (level === 2) return;
  // four fingers side by side along z, half curled toward the palm (inward), and the thumb in front
  const curl = -s;
  if (level === 1) {
    A.add(tube([at(0, -0.085, 0.008), at(curl * 0.012, -0.125, 0.01), at(curl * 0.034, -0.15, 0.01)], [[0.011, 0.034], [0.011, 0.032], [0.009, 0.028]], 6), 'skin', skin, w);
    A.add(tube([at(curl * 0.004, -0.03, 0.032), at(curl * 0.012, -0.07, 0.056)], [0.012, 0.009], 5), 'skin', skin, w);
    return;
  }
  [[0.036, 0.066, 0.0098], [0.0155, 0.074, 0.0102], [-0.005, 0.07, 0.0098], [-0.0245, 0.056, 0.0085]].forEach(([z, len, r], k) => {
    const bend = 0.3 + k * 0.06;
    const pts: [number, number, number][] = [at(0, -0.078, z)];
    let a = 0.06;
    let x = 0;
    let y = -0.086;
    for (const f of [0.46, 0.32, 0.24]) {
      a += bend;
      x += Math.sin(a) * len * f;
      y -= Math.cos(a) * len * f;
      pts.push(at(curl * x, y, z * 0.96));
    }
    A.add(tube(pts, [r * 1.05, r, r * 0.9, r * 0.74], 7), 'skin', skin, w);
  });
  A.add(tube([at(curl * 0.002, -0.018, 0.022), at(curl * 0.01, -0.045, 0.045), at(curl * 0.018, -0.072, 0.056), at(curl * 0.026, -0.094, 0.058)], [0.015, 0.0125, 0.011, 0.0085], 8), 'skin', skin, w);
}

function addFoot(A: Assembly, pal: Palette, left: boolean, level: number): void {
  const x = 0.1 * (left ? 1 : -1);
  const w = solid(left ? FOOT_L : FOOT_R);
  const boot = !pal.pointed && pal.feet !== '#7c5237';
  const dusty: Paint = (p, c) => c.set(pal.feet).lerp(DUST, clamp(0.55 - p.y * 5, 0, 0.5));
  const n = [12, 7, 5][level];
  const toe = pal.pointed ? 0.245 : 0.205;
  // heel to toe; the last rings turn a babouche up into its point
  const pts: [number, number, number][] = [[x, 0.048, -0.068], [x, 0.054, -0.035], [x, boot ? 0.066 : 0.052, 0.01], [x, 0.05, 0.07], [x, 0.04, 0.135], [x, pal.pointed ? 0.036 : 0.036, 0.182], [x, pal.pointed ? 0.045 : 0.034, toe]];
  const r: [number, number][] = [[0.026, 0.036], [0.036, 0.046], [0.04, boot ? 0.064 : 0.044], [0.046, 0.044], [0.05, 0.033], [0.04, 0.027], [pal.pointed ? 0.009 : 0.022, pal.pointed ? 0.008 : 0.018]];
  A.add(tube(pts, r, n, true, new THREE.Vector3(0, 1, 0)), 'leather', dusty, w);
  if (level === 2) return;
  // sole
  A.add(tube([[x, 0.01, -0.09], [x, 0.01, -0.05], [x, 0.01, 0.06], [x, 0.01, 0.14], [x, 0.012, 0.2]], [[0.02, 0.012], [0.041, 0.012], [0.044, 0.01], [0.052, 0.01], [0.026, 0.01]], 8, true, new THREE.Vector3(0, 1, 0)), 'leather', '#3a2a1c', w);
  // bare ankle in the slipper, laced shaft on the boot
  A.add(tube([[x, 0.17, -0.008], [x, 0.1, -0.012], [x, 0.06, -0.012]], [boot ? 0.05 : 0.036, boot ? 0.046 : 0.034, 0.038], n, false), boot ? 'leather' : 'skin', boot ? dusty : shade(pal.skin, 0.85), w);
  if (level === 0 && boot) for (let k = 0; k < 5; k += 1) A.add(tube([[x - 0.018, 0.1 - k * 0.006, 0.038 + k * 0.014], [x + 0.018, 0.1 - k * 0.006, 0.038 + k * 0.014]], [0.0025, 0.0025], 4), 'cotton', '#1a120c', w);
}

function addExtras(A: Assembly, pal: Palette, outfit: Outfit, near: boolean, has: (e: Extra) => boolean): void {
  const cut = pal.skirt && pal.skirt.length > 0.6 ? 0.016 : 0.009;
  /** a strap round the body, high at `side` shoulder and low at the opposite hip */
  const strap = (y0: number, y1: number, side: number, width: number, color: string) => {
    const n = near ? 28 : 12;
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      const y = (y0 + y1) / 2 + ((y0 - y1) / 2) * Math.sin(a * 1) * side;
      pts.push(onTorso(a, Math.min(y, 1.555), cut));
    }
    // strips lie flat on the body: thin outward, wide up the slant
    const g = tube(pts, pts.map(() => [0.004, width]), near ? 6 : 4, false, new THREE.Vector3(0, 1, 0));
    A.add(g, 'leather', worn(color, 0.3), spine);
  };
  const box = (sx: number, sy: number, sz: number, surface: Surface, color: string, angle: number, y: number, lift: number, bone?: number, tilt = 0) => {
    const [px, , pz] = onTorso(angle, y, lift);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(px, y, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, angle, tilt, 'YXZ')), new THREE.Vector3(1, 1, 1));
    // a soft-cornered pouch
    const g = near ? tube([[0, sy / 2, 0], [0, sy * 0.36, 0], [0, -sy * 0.36, 0], [0, -sy / 2, 0]], [[sx * 0.44, sz * 0.4], [sx * 0.53, sz * 0.55], [sx * 0.53, sz * 0.58], [sx * 0.4, sz * 0.4]], 8) : new THREE.BoxGeometry(sx, sy, sz);
    A.add(g, surface, surface === 'metal' ? color : worn(color, 0.4), bone === undefined ? spine : solid(bone), m);
  };
  if (has('bandolier')) {
    strap(1.55, 1.08, 1, 0.027, '#4a3020');
    for (let k = 0; k < (near ? 9 : 5); k += 1) {
      const a = -0.95 + k * (near ? 0.235 : 0.42);
      const y = Math.min(1.315 + 0.235 * Math.sin(a), 1.5);
      box(0.017, 0.058, 0.017, 'metal', '#c2a04c', a, y, cut + 0.012, undefined, 0.45);
    }
  }
  if (has('pouches')) {
    for (const a of [-0.75, 0.75]) box(0.085, 0.075, 0.045, 'leather', '#4a3523', a, 1.08, 0.026);
    if (near) for (const a of [-0.75, 0.75]) box(0.014, 0.014, 0.01, 'metal', '#b89a4a', a, 1.065, 0.056);
    strap(1.55, 1.1, -1, 0.02, '#4a3523');
  }
  if (has('samBrowne')) {
    strap(1.55, 1.12, -1, 0.017, '#3a2618');
    box(0.075, 0.14, 0.045, 'leather', '#2a1a10', -1.35, 1.03, 0.03); // holster
  }
  if (has('packstraps') && near) for (const s of [-1, 1]) A.add(tube([1.5, 1.42, 1.33, 1.22, 1.14].map((y, i) => onTorso(s * (0.62 - i * 0.03), y, 0.008)), [0, 0, 0, 0, 0].map(() => [0.013, 0.004]), 5, false), 'leather', '#4a3523', spine);
  if (has('satchel')) {
    // woven choukara on its cord, hanging at the left hip
    strap(1.55, 1.0, -1, 0.007, '#7a2a20');
    const g = tube([[0, 0.09, 0], [0, 0.07, 0], [0, -0.05, 0], [0, -0.085, 0]], [[0.06, 0.016], [0.078, 0.026], [0.084, 0.034], [0.06, 0.018]], near ? 12 : 6);
    A.add(g, 'leather', worn('#5a3d22', 0.6), solid(HIPS), new THREE.Matrix4().makeRotationY(1.25).setPosition(0.205, 0.97, 0.07));
    if (near) for (let k = 0; k < 7; k += 1) A.add(new THREE.ConeGeometry(0.004, 0.05, 4), 'cotton', '#9a2a1f', solid(HIPS), new THREE.Matrix4().setPosition(0.225 + (k - 3) * 0.004, 0.865, 0.07 - (k - 3) * 0.018));
  }
  if (has('buttons')) {
    for (let k = 0; k < 6; k += 1) A.add(new THREE.SphereGeometry(0.009, near ? 8 : 5, 5), 'metal', '#c9a24a', spine, new THREE.Matrix4().setPosition(...onTorso(0, 1.54 - k * 0.075, 0.007)));
    if (near) {
      for (const s of [-1, 1]) {
        // breast pockets and the placket's edge
        A.add(tube([0.35, 0.5, 0.65].map((a) => onTorso(s * a, 1.415, 0.007)), [[0.006, 0.012], [0.006, 0.02], [0.006, 0.012]], 6, true, new THREE.Vector3(0, 1, 0)), 'wool', shade(pal.torso, 0.85), spine);
        A.add(new THREE.SphereGeometry(0.006, 6, 4), 'metal', '#c9a24a', spine, new THREE.Matrix4().setPosition(...onTorso(s * 0.5, 1.4, 0.013)));
      }
      A.add(tube(Array.from({ length: 8 }, (_, k) => onTorso(0.12, 1.55 - k * 0.062, 0.005)), Array.from({ length: 8 }, () => [0.004, 0.003]), 4, false), 'wool', shade(pal.torso, 0.7), spine);
    }
  }
  if (has('epaulettes')) for (const s of [-1, 1]) A.add(tube([[s * 0.1, 1.575, -0.008], [s * 0.15, 1.585, -0.004], [s * 0.205, 1.572, 0]], [[0.03, 0.006], [0.034, 0.008], [0.03, 0.007]], 6), 'wool', '#1f2a4a', armWeights(s > 0));
  if (has('dagger')) {
    // koummiya: silvered sheath with a hooked tip, on a cord
    const pts: [number, number, number][] = [[0.045, 1.17, 0.158], [0.062, 1.12, 0.168], [0.085, 1.06, 0.17], [0.125, 1.015, 0.165], [0.165, 1.01, 0.15]];
    A.add(tube(pts, [[0.018, 0.012], [0.02, 0.012], [0.018, 0.011], [0.013, 0.009], [0.006, 0.006]], near ? 10 : 5), 'metal', '#c8b48a', solid(HIPS));
    A.add(tube([[0.03, 1.215, 0.152], [0.045, 1.17, 0.158]], [0.017, 0.011], near ? 8 : 5), 'wood', '#5a3420', solid(HIPS));
  }
  if (has('necklace') && near) {
    for (let k = 0; k < 13; k += 1) {
      const a = (k / 12 - 0.5) * 2.1;
      A.add(new THREE.SphereGeometry(k === 6 ? 0.014 : 0.0085, 8, 6), k % 3 === 0 ? 'metal' : 'horn', k % 3 === 0 ? '#d8d4c8' : k % 2 ? '#d9772b' : '#c23b2e', spine, new THREE.Matrix4().setPosition(...onTorso(a, 1.515 - 0.075 * Math.cos(a * 1.45), 0.024)));
    }
  }
  void outfit;
}

// ------------------------------------------------------------- head

/** Everything here is in the head bone's space: +z is the face, y = 0 the root of the jaw. */
function faceBlobs(f: Face): Blob[] {
  const jaw = f.jaw ?? 0;
  const nose = f.nose ?? 0;
  const cheek = f.cheek ?? 0;
  const w = f.female ? 0.94 : 1;
  return [
    { a: [0, 0.135, -0.014], ra: 0.079, s: [0.95 * w, 1.06, 1.18] },
    { a: [0, 0.105, 0.028], b: [0, 0.04, 0.036], ra: 0.061, rb: 0.044 + jaw * 0.004, k: 0.035, s: [0.98 * w, 1, 1] },
    ...both([{ a: [0.047 * w + jaw * 0.004, 0.052, 0.002], b: [0.016, 0.012, 0.056], ra: 0.02, rb: 0.018, k: 0.03 }]),
    { a: [0, 0.012, 0.066 + jaw * 0.004], ra: 0.0165 + jaw * 0.003, k: 0.018, s: [f.female ? 0.9 : 1.15, 0.95, 1] },
    { a: [0, -0.06, -0.012], b: [0, 0.04, -0.012], ra: 0.054, rb: 0.056, k: 0.02 },
    ...both([
      { a: [0.013, 0.131, 0.08], b: [0.047, 0.129, 0.064], ra: f.female ? 0.0085 : 0.0115, rb: 0.009, k: 0.014 },
      { a: [0.046 * w, 0.093, 0.058], ra: 0.02 + cheek * 0.0035, k: 0.03 },
      { a: [0.036, 0.055, 0.06], ra: 0.018 + cheek * 0.005, k: 0.03 },
      { a: [0.033, 0.114, 0.097], ra: 0.0165, k: 0.014, cut: true, s: [1.25, 0.85, 1] },
    ]),
    { a: [0, 0.122, 0.084], b: [0, 0.084, 0.106 + nose * 0.004], ra: 0.0075, rb: 0.0115 + nose * 0.0012, k: 0.01 },
    ...both([
      { a: [0.0105, 0.0795, 0.096], ra: 0.0078, k: 0.007 },
      { a: [0.006, 0.0725, 0.103], ra: 0.0035, k: 0.003, cut: true },
    ]),
    // lips, and the groove between them
    { a: [-0.017, 0.0515, 0.0815], b: [0, 0.0545, 0.0865], ra: 0.004, rb: 0.0062, k: 0.006 },
    { a: [0.017, 0.0515, 0.0815], b: [0, 0.0545, 0.0865], ra: 0.004, rb: 0.0062, k: 0.006 },
    { a: [-0.014, 0.0425, 0.081], b: [0.014, 0.0425, 0.081], ra: f.female ? 0.0074 : 0.0066, k: 0.006, s: [1, 1, 1.15] },
    { a: [-0.024, 0.0475, 0.0895], b: [0.024, 0.0475, 0.0895], ra: 0.0034, k: 0.004, cut: true },
    ...(f.old ? both([{ a: [0.022, 0.082, 0.095], b: [0.034, 0.052, 0.088], ra: 0.003, k: 0.008, cut: true }]) : []),
    ...both([
      { a: [0.079 * w, 0.112, -0.012], b: [0.078 * w, 0.088, -0.004], ra: 0.018, rb: 0.012, k: 0.006, s: [0.42, 1, 0.85] },
      { a: [0.09 * w, 0.106, -0.004], ra: 0.0095, k: 0.006, cut: true, s: [0.6, 1.1, 0.8] },
    ]),
  ];
}

const inHead = new THREE.Matrix4().setPosition(REST[HEAD]);
const jawWeights: Weigh = (p, i, w) => {
  const y = p.y - REST[HEAD].y;
  const z = p.z;
  const open = (1 - sstep(0.044, 0.05, y)) * sstep(-0.01, 0.045, z) * sstep(-0.04, -0.005, y);
  const neck = 1 - sstep(-0.05, 0.0, y);
  i[0] = HEAD; i[1] = JAW; i[2] = NECK;
  w[0] = (1 - open) * (1 - neck);
  w[1] = open * (1 - neck);
  w[2] = neck;
};

function addHead(A: Assembly, pal: Palette, outfit: Outfit, level: 0 | 1 | 2, drapes: Drape[]): void {
  const f = pal.face;
  const near = level === 0;
  const H = solid(HEAD);
  const covered = pal.head === 'haik' || pal.head === 'hood' || pal.head === 'scarf';
  const skin = new THREE.Color(pal.skin).multiplyScalar(0.9);
  const lip = new THREE.Color(pal.skin).multiply(C.set('#d08078')).multiplyScalar(1.15);
  const hair = new THREE.Color(pal.hair);
  const beard = f.beard ? new THREE.Color(f.beard.color) : null;
  const paint: Paint = (q, c) => {
    const x = Math.abs(q.x);
    const y = q.y - REST[HEAD].y;
    const z = q.z;
    c.copy(skin).multiplyScalar(1 + wobble(q.x * 3, q.y * 3, q.z * 3) * 0.04);
    const spot = (cx: number, cy: number, r: number) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
    if (z > 0.02) {
      const flush = spot(0.045, 0.08, 0.024) * 0.12 + spot(0, 0.084, 0.014) * 0.14;
      c.r *= 1 + flush;
      c.g *= 1 - flush * 0.35;
      // shade the sockets, the wings of the nose, under the lip
      c.multiplyScalar(1 - 0.34 * spot(0.031, 0.114, 0.017) - 0.2 * spot(0.017, 0.079, 0.006) - 0.18 * spot(0, 0.031, 0.01));
      const mouth = sstep(0.0265, 0.017, x) * sstep(0.0078, 0.0045, Math.abs(y - 0.048));
      c.lerp(lip, mouth * (f.female ? 0.95 : 0.65));
      c.multiplyScalar(1 - 0.72 * sstep(0.0026, 0.0008, Math.abs(y - 0.0475)) * sstep(0.026, 0.02, x));
      if (f.old) c.multiplyScalar(1 - 0.14 * Math.max(0, Math.sin(y * 700)) * sstep(0.135, 0.15, y) - 0.12 * spot(0.055, 0.115, 0.012));
    }
    // beard shadow under the beard's own strands, and hair on the scalp
    if (!f.female) {
      const chin = sstep(0.062, 0.04, y) * sstep(-0.022, 0.0, y) * sstep(-0.03, 0.03, z) * (f.beard && !f.beard.full ? sstep(0.036, 0.026, x) : 1) * (x < 0.021 && Math.abs(y - 0.047) < 0.009 ? 0 : 1);
      c.lerp(beard ?? hair, chin * (beard ? 0.8 : 0.16));
    }
    const line = 0.165 + 0.02 * Math.cos(q.x * 28) - z * 0.1 - (z < 0.01 ? sstep(0.01, -0.05, z) * 0.13 : 0);
    const scalp = sstep(line - 0.006, line + 0.006, y) * (x > 0.074 && y < 0.13 && z > -0.03 ? 0 : 1);
    c.lerp(hair, scalp * 0.95);
  };
  const cap = { hood: 0.19, scarf: 0.17, haik: 0.17, turban: 0.185, kepi: 1, kepiOfficer: 1, fez: 1, bare: 1, hoodDown: 0.18 }[pal.head];
  const g = wrapUv(sculpt(faceBlobs(f), [0.0088, 0.02, 0.036][level]), 'y');
  A.add(g, 'skin', paint, jawWeights, inHead, (p) => {
    const y = p.y - REST[HEAD].y;
    return y < cap && !(covered && p.z < -0.02 && y > 0.02) && y > -0.052;
  });

  // eyes: a wet ball with its iris and pupil, a lid to blink over it, a brow
  if (level < 2) {
    const iris = new THREE.Color(f.eyes ?? '#3a2415');
    for (const s of [1, -1]) {
      const eye = s > 0 ? EYE_L : EYE_R;
      const at = REST[eye];
      const R = 0.0135;
      const ball = new THREE.SphereGeometry(R, near ? 16 : 8, near ? 14 : 6).rotateX(Math.PI / 2);
      A.add(ball, 'wet', (p, c) => {
        const d = Math.hypot(p.x - at.x, p.y - at.y) / R;
        const front = p.z > at.z;
        c.set('#d9d0c3');
        if (front && d < 0.52) c.copy(iris).multiplyScalar(0.7 + d);
        if (front && d < 0.24) c.set('#050403');
        else if (front && d > 0.42 && d < 0.56) c.multiplyScalar(0.5);
        c.r *= 1 + 0.12 * sstep(0.6, 1, d);
      }, solid(eye), new THREE.Matrix4().setPosition(at));
      if (near) {
        // lids: skin over the ball, meeting when the lid bone turns
        const upper = new THREE.SphereGeometry(R * 1.13, 14, 6, 0, Math.PI * 2, 0, 0.92).scale(1.12, 1, 1).rotateX(0.5);
        A.add(upper, 'skin', (p, c) => c.copy(skin).multiplyScalar(p.y - at.y < 0.0095 && p.z > at.z ? 0.42 : 0.8), solid(s > 0 ? LID_L : LID_R), new THREE.Matrix4().setPosition(at));
        const lower = new THREE.SphereGeometry(R * 1.1, 14, 5, 0, Math.PI * 2, 2.15, 0.95).scale(1.12, 1, 1);
        A.add(lower, 'skin', (_p, c) => c.copy(skin).multiplyScalar(0.8), H, new THREE.Matrix4().setPosition(at));
        const lash: [number, number, number][] = [-1, -0.4, 0.3, 1].map((k) => [at.x + k * 0.0145, at.y + 0.0045 - k * k * 0.0055, at.z + 0.0125 - k * k * 0.008]);
        A.add(tube(lash, [0.0008, 0.0014, 0.0015, 0.0008], 4), 'hair', '#0c0806', solid(s > 0 ? LID_L : LID_R));
      }
      const by = REST[HEAD].y + 0.137;
      const brow: [number, number, number][] = [[0.014, by - 0.001, 0.0905], [0.026, by + 0.003, 0.0905], [0.04, by + 0.002, 0.0825], [0.052, by - 0.005, 0.069]].map(([x, y, z]) => [x * s, y, z]);
      const bw = f.female ? 0.0026 : f.old ? 0.005 : 0.0042;
      A.add(tube(brow, [[bw * 0.8, 0.003], [bw, 0.0035], [bw * 0.9, 0.003], [bw * 0.4, 0.002]].map(([a, b]) => [b, a] as [number, number]), near ? 7 : 4, true, new THREE.Vector3(0, 1, 0)), 'hair', f.brow, H);
    }
  }
  if (f.moustache && level < 2) {
    for (const s of [1, -1]) {
      const m: [number, number, number][] = [[0.0, 0.0625, 0.0935], [0.012, 0.0605, 0.0925], [0.024, 0.055, 0.084], [0.033, 0.047, 0.074]].map(([x, y, z]) => [x * s, y, z]);
      A.add(tube(m, [[0.0045, 0.0055], [0.006, 0.0068], [0.0055, 0.0058], [0.0015, 0.002]], near ? 8 : 5), 'hair', hairPaint(f.moustache), H, inHead.clone());
    }
  }
  if (f.beard && f.beard.length > 0.01) {
    const L = f.beard.length;
    const w = f.beard.full ? 1 : 0.45;
    const blobs: Blob[] = [
      { a: [-0.03 * w, 0.02, 0.062], b: [0.03 * w, 0.02, 0.062], ra: 0.0225, k: 0.01 },
      { a: [0, 0.012, 0.07], b: [0, 0.008 - L, 0.066 - L * 0.12], ra: 0.026 * (0.6 + 0.4 * w), rb: 0.011, k: 0.025 },
      ...(f.beard.full ? both([{ a: [0.036, 0.022, 0.05], b: [0.069, 0.078, 0.004], ra: 0.021, rb: 0.012, k: 0.02 } as Blob]) : []),
      { a: [-0.016, 0.0475, 0.1], b: [0.016, 0.0475, 0.1], ra: 0.0125, k: 0.006, cut: true },
    ];
    const bg = sculpt(blobs, [0.0098, 0.019, 0.03][level]);
    if (near) {
      // combed into locks
      const p = bg.getAttribute('position');
      const n = bg.getAttribute('normal');
      for (let i = 0; i < p.count; i += 1) {
        const a = Math.atan2(p.getX(i), p.getZ(i));
        const d = 0.0022 * Math.sin(a * 34 + p.getY(i) * 60) + 0.0012 * Math.sin(a * 71 - p.getY(i) * 90);
        p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
      }
      bg.computeVertexNormals();
    }
    A.add(wrapUv(bg, 'y'), 'hair', hairPaint(f.beard.color), jawWeights, inHead);
  }
  addHeadwear(A, pal, outfit, level, drapes);
}

const hairPaint = (hex: string): Paint => (p, c) => c.set(hex).multiplyScalar(0.85 + 0.4 * Math.abs(Math.sin(Math.atan2(p.x, p.z) * 23 + p.y * 40)));

function addHeadwear(A: Assembly, pal: Palette, outfit: Outfit, level: 0 | 1 | 2, drapes: Drape[]): void {
  const hc = pal.headColor;
  const near = level === 0;
  const seg = [28, 14, 9][level];
  const cell = [0.0165, 0.026, 0.045][level];
  const H = solid(HEAD);
  const hat = solid(HAT);
  const softly: Weigh = (p, i, w) => {
    // cowls rest on the shoulders and turn with the head
    const k = sstep(1.57, 1.7, p.y);
    i[0] = HEAD; i[1] = CHEST; w[0] = k; w[1] = 1 - k;
  };
  /** a cowl: a shell open at the face */
  const cowl = (blobs: Blob[], inner: Blob[], paint: Paint, surface: Surface) => {
    const g = turnUv(wrapUv(sculpt([...blobs, ...inner.map((b) => ({ ...b, cut: true }))], pal.head === 'haik' ? cell * 1.5 : cell), 'y'));
    if (near) {
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i += 1) {
        const d = pal.head === 'haik' ? 0.003 * Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 11 + p.getY(i) * 6) : 0.0022 * Math.sin(p.getZ(i) * 90 + p.getY(i) * 55) + 0.0016 * Math.sin(p.getZ(i) * 45 - p.getY(i) * 120 + p.getX(i) * 40);
        p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
      }
      g.computeVertexNormals();
    }
    A.add(g, surface, paint, softly, inHead.clone());
  };
  const tail = (color: string, width: number) => {
    const d = drapes[drapes.length - 1];
    const pts = d.points;
    const g = tube(near ? [0, 0.5, 1, 1.5, 2, 2.5, 3].map((k) => pts[Math.floor(k)].clone().lerp(pts[Math.min(3, Math.ceil(k))], k % 1).toArray() as [number, number, number]) : pts.map((p) => p.toArray() as [number, number, number]), Array.from({ length: near ? 7 : 4 }, (_, i) => [width * (0.7 + i * 0.09), 0.006] as [number, number]), near ? 10 : 5);
    A.add(g, 'cotton', worn(color, 0.3), near ? (p, i, w) => {
      const t = clamp((pts[0].y - p.y) / (pts[0].y - pts[3].y), 0, 1) * 3;
      const s0 = clamp(Math.floor(t - 0.5), 0, 2);
      const s1 = Math.min(2, s0 + 1);
      const k = s0 === s1 ? 0 : clamp(t - 0.5 - s0, 0, 1);
      i[0] = d.first + s0; i[1] = d.first + s1; w[0] = 1 - k; w[1] = k;
    } : H);
  };
  switch (pal.head) {
    case 'hood':
      // the qob of a djellaba: a cowl round the face, running back to its point
      cowl(
        [
          { a: [0, 0.13, -0.03], ra: 0.118, s: [0.92, 1.08, 1.05] },
          { a: [0, 0.04, -0.03], b: [0, -0.07, -0.03], ra: 0.1, rb: 0.12, k: 0.05, s: [1.1, 1, 0.95] },
          { a: [0, 0.17, -0.09], b: [0, 0.07, -0.27], ra: 0.07, rb: 0.016, k: 0.06 },
        ],
        [
          { a: [0, 0.12, -0.012], ra: 0.102, s: [0.92, 1.08, 1.08], k: 0.01 },
          { a: [0, 0.1, 0.05], b: [0, 0.085, 0.2], ra: 0.09, rb: 0.1, k: 0.012, s: [0.88, 1.16, 1] },
          { a: [0, -0.02, 0], b: [0, -0.14, 0], ra: 0.085, rb: 0.11, k: 0.02 },
        ],
        worn(hc, 0.6), 'striped',
      );
      break;
    case 'scarf':
      cowl(
        [
          { a: [0, 0.135, -0.018], ra: 0.098, s: [0.95, 1.05, 1.12] },
          { a: [0, 0.03, -0.01], b: [0, -0.08, -0.012], ra: 0.082, rb: 0.105, k: 0.05, s: [1.05, 1, 1] },
          { a: [0, 0.07, -0.1], ra: 0.05, k: 0.04 },
        ],
        [
          { a: [0, 0.13, -0.01], ra: 0.086, s: [0.95, 1.05, 1.15], k: 0.008 },
          { a: [0, 0.092, 0.055], b: [0, 0.09, 0.2], ra: 0.072, rb: 0.09, k: 0.012, s: [0.9, 1.05, 1] },
        ],
        (p, c) => {
          // printed border and flowers
          const y = p.y - REST[HEAD].y;
          c.set(hc).multiplyScalar(1 + 0.08 * wobble(p.x, p.y, p.z));
          if (Math.sin(p.x * 130) * Math.sin(y * 130) * Math.sin(p.z * 130 + 1) > 0.55) c.set(pal.trim!);
        }, 'cotton',
      );
      tail(hc, 0.055);
      if (level < 2) for (let k = -4; k <= 4; k += 1) A.add(new THREE.SphereGeometry(0.0065, near ? 8 : 5, 5).scale(1, 1, 0.5), 'metal', '#e0c270', H, new THREE.Matrix4().setPosition(k * 0.0145, REST[HEAD].y + 0.184 - k * k * 0.0011, 0.088 - k * k * 0.0022));
      break;
    case 'haik':
      cowl(
        [
          { a: [0, 0.135, -0.018], ra: 0.106, s: [0.97, 1.06, 1.1] },
          { a: [0, 0.03, -0.015], b: [0, -0.28, -0.02], ra: 0.092, rb: 0.24, k: 0.06, s: [1.05, 1, 0.78] },
        ],
        [
          // only the eyes show
          { a: [0, 0.122, 0.035], b: [0, 0.122, 0.2], ra: 0.052, rb: 0.07, k: 0.01, s: [1.35, 0.68, 1] },
        ],
        worn(hc, 0.4), 'cotton',
      );
      // the veil over nose and mouth
      if (level < 2) A.add(loft([{ y: 1.752, rx: 0.078, rz: 0.112 }, { y: 1.735, rx: 0.079, rz: 0.121 }, { y: 1.7, rx: 0.078, rz: 0.113 }, { y: 1.61, rx: 0.074, rz: 0.104 }], near ? 18 : 8, { arc: [-1.35, 1.35], fold: (a, t) => 0.003 * Math.sin(a * 13) * t }), 'cotton', shade(hc, 0.95), softly);
      break;
    case 'hoodDown':
      // hood lying on the back, and a knitted white taguia
      A.add(sculpt([{ a: [0, 1.56, -0.1], b: [0, 1.4, -0.185], ra: 0.075, rb: 0.02, k: 0.03, s: [1.25, 1, 0.7] }, ...both([{ a: [0.05, 1.575, -0.055], b: [0.085, 1.555, 0.015], ra: 0.032, rb: 0.018, k: 0.03 }])], cell * 1.3), 'wool', worn(pal.torso), solid(CHEST));
      A.add(loft([{ y: 0.235, rx: 0.003, rz: 0.003 }, { y: 0.232, rx: 0.035, rz: 0.04 }, { y: 0.219, rx: 0.065, rz: 0.074 }, { y: 0.195, rx: 0.08, rz: 0.094 }, { y: 0.166, rx: 0.083, rz: 0.1 }, { y: 0.158, rx: 0.085, rz: 0.102 }].map((r) => ({ ...r, z: -0.012 })), seg, { fold: (a) => (near ? 0.0014 * Math.sin(a * 24) : 0) }), 'cotton', hc, H, inHead.clone());
      break;
    case 'kepi':
    case 'kepiOfficer': {
      const officer = pal.head === 'kepiOfficer';
      const m = new THREE.Matrix4().makeRotationX(-0.1).setPosition(0, REST[HEAD].y + 0.165, -0.014);
      // stiff band, soft crown sagging to the front, sunken top
      A.add(loft([{ y: 0.094, rx: 0.002, rz: 0.002, z: 0.006 }, { y: 0.095, rx: 0.06, rz: 0.066, z: 0.006 }, { y: 0.104, rx: 0.073, rz: 0.082, z: 0.006 }, { y: 0.099, rx: 0.077, rz: 0.086, z: 0.006 }, { y: 0.06, rx: 0.08, rz: 0.092, z: 0.003 }, { y: 0.032, rx: 0.083, rz: 0.099 }, { y: 0, rx: 0.084, rz: 0.102 }], seg, { fold: (a, t) => (near ? 0.0016 * Math.sin(a * 7 + 1) * Math.sin(t * Math.PI) : 0) }), 'wool', officer ? (p, c) => c.set(p.y > REST[HEAD].y + 0.222 ? '#a3202a' : hc) : worn(hc, 0.6), hat, m);
      A.add(loft([{ y: 0.03, rx: 0.0855, rz: 0.101 }, { y: 0.0, rx: 0.0865, rz: 0.104 }], seg), officer ? 'metal' : 'wool', officer ? '#c9a24a' : shade(hc, 0.8), hat, m);
      if (officer && level < 2) for (const s of [0, 1, 2, 3]) A.add(tube([0.035, 0.06, 0.09].map((y) => [Math.sin((s * Math.PI) / 2) * 0.0835, y, Math.cos((s * Math.PI) / 2) * (0.099 - y * 0.1) + 0.003]), [0.0026, 0.0026, 0.0026], 5), 'metal', '#c9a24a', hat, m);
      // the peak: curved, dipping at the front
      const peak = loft([{ y: 0.008, rx: 0.084, rz: 0.1 }, { y: 0.0, rx: 0.086, rz: 0.124 }, { y: -0.013, rx: 0.084, rz: 0.146 }, { y: -0.016, rx: 0.083, rz: 0.145 }, { y: -0.004, rx: 0.084, rz: 0.12 }], near ? 18 : 9, { arc: [-1.25, 1.25] });
      A.add(peak, 'leather', '#15110e', hat, m);
      if (level < 2) {
        A.add(tube([-1.1, -0.7, 0, 0.7, 1.1].map((a) => [Math.sin(a) * 0.088, 0.012 - Math.abs(a) * 0.003, Math.cos(a) * 0.106]), [0.003, 0.004, 0.004, 0.004, 0.003], 5), 'leather', '#241812', hat, m);
        for (const s of [-1, 1]) A.add(new THREE.SphereGeometry(0.006, 6, 5), 'metal', '#c9a24a', hat, new THREE.Matrix4().setPosition(s * 0.08, 0.008, 0.045).premultiply(m));
      }
      // havelock against the sun
      if (!officer) A.add(loft([{ y: 0.012, rx: 0.086, rz: 0.104 }, { y: -0.05, rx: 0.09, rz: 0.112, z: -0.004 }, { y: -0.12, rx: 0.1, rz: 0.12, z: -0.012 }], near ? 18 : 8, { arc: [Math.PI - 1.45, Math.PI + 1.45], fold: (a, t) => 0.007 * t * Math.sin(a * 11) }), 'cotton', worn(shade(hc, 1.08), 0.4), hat, m);
      break;
    }
    case 'turban': {
      // rezza: a cap, and turn over turn of cloth wound at changing slants
      const turns = level === 2 ? 2 : near ? 6 : 3;
      A.add(loft([{ y: 0.236, rx: 0.003, rz: 0.003 }, { y: 0.232, rx: 0.045, rz: 0.05 }, { y: 0.21, rx: 0.074, rz: 0.085 }, { y: 0.175, rx: 0.08, rz: 0.096 }].map((r) => ({ ...r, z: -0.012 })), seg), 'cotton', shade(hc, 0.85), H, inHead.clone());
      for (let k = 0; k < turns; k += 1) {
        const t = k / Math.max(1, turns - 1);
        const slant = (k % 2 ? 1 : -1) * (0.17 - t * 0.05);
        const r = 0.09 - t * 0.017;
        const n = near ? 20 : level === 1 ? 10 : 7;
        const pts: [number, number, number][] = [];
        for (let i = 0; i <= n; i += 1) {
          const a = (i / n) * Math.PI * 2 + k;
          pts.push([Math.sin(a) * r, 0.176 + t * 0.05 + Math.sin(a) * slant * 0.1 + Math.cos(a) * (0.02 + 0.012 * (k % 3)), -0.012 + Math.cos(a) * r * 1.12]);
        }
        const thick = level === 2 ? 0.032 : near ? 0.017 : 0.022;
        const g = tube(pts, pts.map((_p, i) => [thick * (0.92 + 0.12 * Math.sin(i * 1.9 + k)), thick * 0.98]), near ? 7 : level === 1 ? 5 : 4, false, new THREE.Vector3(0, 1, 0));
        A.add(g, 'cotton', worn(shade(hc, 0.94 + (k % 3) * 0.04), 0.3), H, inHead.clone());
      }
      tail(hc, 0.026);
      break;
    }
    case 'fez': {
      const m = new THREE.Matrix4().makeRotationX(-0.06).setPosition(0, REST[HEAD].y + 0.165, -0.012);
      A.add(loft([{ y: 0.112, rx: 0.002, rz: 0.002 }, { y: 0.113, rx: 0.062, rz: 0.068 }, { y: 0.108, rx: 0.066, rz: 0.073 }, { y: 0.05, rx: 0.075, rz: 0.086 }, { y: 0.0, rx: 0.084, rz: 0.1 }], seg), 'wool', hc, hat, m);
      if (level < 2) {
        const cord: [number, number, number][] = [[0, 0.118, 0], [-0.03, 0.12, -0.03], [-0.052, 0.112, -0.058], [-0.062, 0.08, -0.074]];
        A.add(tube(cord, [0.004, 0.003, 0.003, 0.003], 5), 'cotton', '#141010', hat, m);
        A.add(tube([[-0.062, 0.082, -0.074], [-0.064, 0.06, -0.077], [-0.066, 0.02, -0.084]], [0.006, 0.009, 0.012], near ? 9 : 5), 'hair', '#141010', hat, m);
      }
      // white turban cloth wound at its foot
      for (let k = 0; k < (level === 0 ? 3 : 1); k += 1) {
        const pts = Array.from({ length: near ? 25 : 11 }, (_, i) => {
          const a = (i / (near ? 24 : 10)) * Math.PI * 2;
          return [Math.sin(a) * 0.088, 0.004 + k * 0.012 + Math.sin(a + k * 2) * 0.006, Math.cos(a) * 0.104] as [number, number, number];
        });
        A.add(tube(pts, pts.map(() => (near ? 0.011 : 0.018)), near ? 8 : 5, false, new THREE.Vector3(0, 1, 0)), 'cotton', '#efeadf', hat, m);
      }
      break;
    }
    case 'bare': {
      // cropped curls
      const g = sculpt([{ a: [0, 0.152, -0.018], ra: 0.08, s: [0.98, 1.05, 1.17] }, { a: [0, 0.12, 0.05], ra: 0.072, s: [1.1, 0.72, 1.2], k: 0.01, cut: true }, { a: [0, 0.05, 0.03], ra: 0.095, k: 0.01, cut: true }], [0.0115, 0.022, 0.04][level]);
      if (near) {
        const p = g.getAttribute('position');
        const n = g.getAttribute('normal');
        for (let i = 0; i < p.count; i += 1) {
          const d = 0.003 * Math.sin(p.getX(i) * 330) * Math.sin(p.getY(i) * 310) * Math.sin(p.getZ(i) * 320) + 0.002;
          p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
        }
        g.computeVertexNormals();
      }
      A.add(wrapUv(g, 'y'), 'hair', hairPaint(pal.hair), H, inHead.clone());
      break;
    }
  }
  void outfit;
}
