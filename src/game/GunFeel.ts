import type { WeaponId } from './Items';

/** What sets one gun apart when it goes off: what the bullet can do, how the gun jumps, what comes out of it. */
export type Feel = {
  /** punch of one bullet or pellet, a rifle cartridge being 1: spent in going through things */
  energy: number;
  /** jump of the view (radians up, and to a side at random) and how long it takes to come back (s) */
  kick: number;
  side: number;
  settle: number;
  /** the gun in the hands: metres back into the shoulder, radians of muzzle rise */
  back: number;
  rise: number;
  /** spread added by each shot, lost again in about half a second */
  bloom: number;
  flash: number;
  smoke: number;
  /** an empty case thrown out this long after the shot (s), and its size */
  eject?: [delay: number, length: number];
  /** the bolt, slide or handle: metres back, radians turned, from when, for how long (s) */
  cycle?: [back: number, turn: number, from: number, time: number];
};

export const FEEL: Partial<Record<WeaponId, Feel>> = {
  rifle: { energy: 1, kick: 0.05, side: 0.01, settle: 0.24, back: 0.06, rise: 0.17, bloom: 0.012, flash: 1, smoke: 6, eject: [0.5, 0.054], cycle: [0.075, 1.05, 0.2, 0.75] },
  pistol: { energy: 0.3, kick: 0.028, side: 0.01, settle: 0.14, back: 0.03, rise: 0.34, bloom: 0.016, flash: 0.6, smoke: 3, eject: [0.03, 0.017], cycle: [0.032, 0, 0, 0.11] },
  musket: { energy: 0.45, kick: 0.085, side: 0.022, settle: 0.4, back: 0.1, rise: 0.3, bloom: 0, flash: 1.5, smoke: 26 },
  smg: { energy: 0.34, kick: 0.011, side: 0.009, settle: 0.12, back: 0.016, rise: 0.045, bloom: 0.0045, flash: 0.7, smoke: 2, eject: [0.02, 0.02], cycle: [0.05, 0, 0, 0.09] },
  shotgun: { energy: 0.24, kick: 0.07, side: 0.016, settle: 0.3, back: 0.085, rise: 0.24, bloom: 0.01, flash: 1.3, smoke: 12 },
  sling: { energy: 0.12, kick: 0.006, side: 0.002, settle: 0.2, back: 0, rise: 0, bloom: 0, flash: 0, smoke: 0 },
  crossbow: { energy: 0.5, kick: 0.016, side: 0.002, settle: 0.16, back: 0.02, rise: 0.05, bloom: 0, flash: 0, smoke: 0 },
  bow: { energy: 0.4, kick: 0.01, side: 0.003, settle: 0.2, back: 0, rise: 0, bloom: 0, flash: 0, smoke: 0 },
};

/** The jolt of a shot over time: there at once, gone in a few hundredths (1 at its peak). */
export const jolt = (t: number, settle: number): number => (t < 0 ? 0 : t < 0.025 ? t / 0.025 : Math.exp(-(t - 0.025) / (settle * 0.45)));

type Key = [t: number, back: number, turn: number];
type Reach = [t: number, space: 'gun' | 'body', x: number, y: number, z: number];
/** A reload acted out: where the gun is held, what its moving part does, where each hand goes. */
export type Reload = { at: [number, number, number]; pitch: number; roll: number; lean: number; part: Key[]; right: Reach[]; left: Reach[] };

const BELT_R: [number, number, number] = [-0.2, 0.98, 0.12];
const BELT_L: [number, number, number] = [0.2, 0.98, 0.12];
export const RELOADS: Record<string, Reload> = {
  // bolt up and back, a charger of five pressed down in two pushes, bolt home
  rifle: {
    at: [-0.1, 1.2, 0.3], pitch: 0.35, roll: -0.25, lean: 0.06,
    part: [[0.08, 0, 0], [0.14, 0, 1.05], [0.22, 0.075, 1.05], [0.78, 0.075, 1.05], [0.87, 0, 1.05], [0.92, 0, 0]],
    right: [[0, 'gun', 0, 0, 0.01], [0.08, 'gun', 0.047, 0, 0.003], [0.14, 'gun', 0.03, 0, -0.055], [0.22, 'gun', 0.03, 0.075, -0.055], [0.34, 'body', ...BELT_R], [0.46, 'gun', 0, -0.05, -0.11], [0.54, 'gun', 0, -0.05, -0.05], [0.59, 'gun', 0, -0.05, -0.1], [0.66, 'gun', 0, -0.05, -0.045], [0.77, 'gun', 0.03, 0.075, -0.055], [0.87, 'gun', 0.03, 0, -0.055], [0.92, 'gun', 0.047, 0, 0.003], [1, 'gun', 0, 0, 0.01]],
    left: [[0, 'gun', 0, -0.3, 0.03]],
  },
  // empty magazine out, a full one from the belt, slide let go
  pistol: {
    at: [-0.06, 1.25, 0.34], pitch: 0.45, roll: 0.25, lean: 0.03,
    part: [[0, 0.03, 0], [0.86, 0.03, 0], [0.9, 0, 0]],
    right: [[0, 'gun', 0, 0.01, 0.05]],
    left: [[0, 'gun', 0, 0.02, 0.06], [0.16, 'gun', 0, 0.02, 0.12], [0.26, 'gun', 0, 0.04, 0.2], [0.44, 'body', ...BELT_L], [0.6, 'gun', 0, 0.04, 0.2], [0.7, 'gun', 0, 0.02, 0.1], [0.8, 'gun', 0, 0, -0.035], [0.88, 'gun', 0, 0.035, -0.035], [1, 'gun', 0, 0.02, 0.06]],
  },
  // powder and ball down the muzzle, rammed three times, then the cock drawn back
  musket: {
    at: [-0.02, 0.46, 0.36], pitch: 1.47, roll: 0, lean: 0.05,
    part: [[0, 0, 0], [0.88, 0, 0], [0.93, 0, 0.85]],
    right: [[0, 'gun', 0, -0.7, 0], [0.1, 'body', ...BELT_R], [0.22, 'gun', 0, -1.29, -0.02], [0.32, 'gun', 0, -1.28, -0.02], [0.4, 'gun', 0, -1.2, 0.05], [0.46, 'gun', 0, -1.43, 0], [0.53, 'gun', 0, -1.25, 0], [0.59, 'gun', 0, -1.43, 0], [0.66, 'gun', 0, -1.24, 0], [0.72, 'gun', 0, -1.43, 0], [0.8, 'gun', 0, -1.1, 0.04], [0.88, 'gun', 0.03, -0.5, -0.04], [1, 'gun', 0, 0, 0.01]],
    left: [[0, 'gun', 0, -0.72, 0.02]],
  },
  // a fresh magazine rocked in, the handle pulled
  smg: {
    at: [-0.1, 1.18, 0.3], pitch: 0.28, roll: 0.45, lean: 0.05,
    part: [[0.78, 0, 0], [0.87, 0.05, 0], [0.91, 0, 0]],
    right: [[0, 'gun', 0, 0.02, 0.05], [0.68, 'gun', 0, 0.02, 0.05], [0.78, 'gun', 0.04, -0.1, -0.02], [0.87, 'gun', 0.04, -0.05, -0.02], [1, 'gun', 0, 0.02, 0.05]],
    left: [[0, 'gun', 0, -0.24, 0.02], [0.1, 'gun', 0, -0.17, 0.14], [0.2, 'gun', 0, -0.16, 0.26], [0.36, 'body', ...BELT_L], [0.5, 'gun', 0, -0.16, 0.26], [0.6, 'gun', 0, -0.17, 0.13], [0.72, 'gun', 0, -0.24, 0.02]],
  },
  // broken open, a shell into each barrel, snapped shut
  shotgun: {
    at: [-0.1, 1.14, 0.28], pitch: 0.12, roll: 0, lean: 0.08,
    part: [[0.08, 0, 0], [0.2, 0, -0.62], [0.8, 0, -0.62], [0.88, 0, 0]],
    right: [[0, 'gun', 0, 0, 0.01], [0.1, 'gun', 0, 0.05, -0.035], [0.3, 'body', ...BELT_R], [0.44, 'gun', -0.012, -0.02, -0.08], [0.5, 'gun', -0.012, -0.05, -0.05], [0.6, 'body', ...BELT_R], [0.7, 'gun', 0.012, -0.02, -0.08], [0.76, 'gun', 0.012, -0.05, -0.05], [0.88, 'gun', 0, 0, 0.01]],
    left: [[0, 'gun', 0, -0.24, 0.03], [0.2, 'gun', 0, -0.22, 0.15], [0.8, 'gun', 0, -0.22, 0.15], [0.88, 'gun', 0, -0.24, 0.03]],
  },
  // butt against the belly, the string hauled back with both hands, a bolt laid in the groove
  crossbow: {
    at: [-0.02, 1.2, 0.33], pitch: 0.08, roll: 0, lean: 0.14,
    part: [],
    right: [[0, 'gun', 0, 0, 0.01], [0.12, 'gun', 0.05, -0.28, -0.01], [0.45, 'gun', 0.05, -0.08, -0.01], [0.62, 'body', ...BELT_R], [0.8, 'gun', 0, -0.26, -0.03], [0.88, 'gun', 0, -0.2, -0.02], [1, 'gun', 0, 0, 0.01]],
    left: [[0, 'gun', 0, -0.24, 0.03], [0.12, 'gun', -0.05, -0.28, -0.01], [0.45, 'gun', -0.05, -0.08, -0.01], [0.58, 'gun', 0, -0.24, 0.03]],
  },
};

/** The right hand at the rifle's bolt after a shot, over the cycle. */
export const BOLT_HAND: Reach[] = [[0, 'gun', 0, 0, 0.01], [0.18, 'gun', 0.047, 0, 0.003], [0.34, 'gun', 0.03, 0, -0.055], [0.52, 'gun', 0.03, 0.075, -0.055], [0.7, 'gun', 0.03, 0, -0.055], [0.82, 'gun', 0.047, 0, 0.003], [1, 'gun', 0, 0, 0.01]];

/** Blows of the blade: [time, upper arm x, upper arm z, forearm x, chest y, spine x, hand x]. They all land at about 0.45. */
type Cut = [number, number, number, number, number, number, number][];
const REST: [number, number, number, number, number, number] = [0, -0.08, -0.3, 0, 0, 0];
export const CUTS: Cut[] = [
  // falling, from over the shoulder across the body
  [[0, ...REST], [0.33, -2.4, -0.6, -1.2, -0.45, -0.05, 0], [0.5, -1.3, 0.4, -0.35, 0.35, 0.22, 0], [0.68, -0.7, 0.75, -0.3, 0.5, 0.25, 0], [1, ...REST]],
  // backhand, rising out of the last one
  [[0, ...REST], [0.33, -0.9, 0.85, -1.5, 0.55, 0.05, -0.2], [0.5, -1.45, -0.1, -0.25, -0.1, 0.15, 0], [0.68, -1.75, -0.95, -0.2, -0.5, 0.1, 0.2], [1, ...REST]],
  // thrust from the hip
  [[0, ...REST], [0.33, 0.55, -0.2, -1.9, -0.5, -0.05, 0.3], [0.45, -1.45, 0.05, -0.08, 0.45, 0.3, 0.1], [0.62, -1.4, 0.05, -0.1, 0.4, 0.28, 0.1], [1, ...REST]],
  // overhead stab
  [[0, ...REST], [0.35, -2.75, -0.15, -1, -0.1, -0.15, 0.5], [0.5, -1.2, 0.05, -0.25, 0.15, 0.4, 0.7], [0.66, -0.75, 0.05, -0.2, 0.15, 0.45, 0.7], [1, ...REST]],
  // (guards) the butt of the rifle
  [[0, ...REST], [0.35, -0.7, -0.6, -1.9, -0.6, -0.05, 0], [0.5, -1.45, 0.3, -0.7, 0.55, 0.28, 0], [0.66, -1.35, 0.4, -0.7, 0.5, 0.25, 0], [1, ...REST]],
];

const ease = (t: number) => t * t * (3 - 2 * t);
/** Value of keyed numbers at `t`, easing between keys; the first number of a key is its time. */
export function keyed<K extends readonly unknown[]>(keys: readonly K[], t: number): { a: K; b: K; k: number } {
  let i = 0;
  while (i < keys.length - 1 && (keys[i + 1][0] as number) <= t) i += 1;
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const span = (b[0] as number) - (a[0] as number);
  return { a, b, k: span > 0 ? ease(Math.min(1, Math.max(0, (t - (a[0] as number)) / span))) : 0 };
}
