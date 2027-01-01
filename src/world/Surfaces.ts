import type { Collider } from './Collision';

/** What a thing is made of, as far as a bullet, a foot or an ear can tell. */
export type Surface = 'plaster' | 'stone' | 'wood' | 'metal' | 'cloth' | 'clay' | 'straw' | 'leaf' | 'sand' | 'earth' | 'grass' | 'water';

/** Energy a bullet spends per metre of each (a rifle bullet carries 1), and whether a flat hit glances off it. */
export const RESIST: Record<Surface, number> = { plaster: 4, stone: 30, wood: 6, metal: 110, cloth: 3, clay: 9, straw: 1.1, leaf: 2.2, sand: 9, earth: 12, grass: 12, water: 5 };
export const GLANCES: ReadonlySet<Surface> = new Set(['stone', 'metal', 'water']);

/** Collider tags: the material, and for hollow things how much of it there is to go through (m, both sides together). */
const TAGS: Record<string, [Surface, number?]> = {
  house: ['plaster'], wall: ['plaster'], tower: ['plaster'], gate: ['plaster'], 'gate-top': ['plaster'], koubba: ['plaster'], prison: ['plaster'], barracks: ['plaster'], oven: ['clay'],
  fountain: ['stone'], basin: ['stone'], well: ['stone'], rock: ['stone'], cave: ['stone'], column: ['stone'], drum: ['stone'], arch: ['stone'], cairn: ['stone'], minaret: ['stone'], platform: ['stone'], press: ['stone'],
  crate: ['wood', 0.06], barrel: ['wood', 0.06], stall: ['wood', 0.07], bench: ['wood', 0.08], fence: ['wood', 0.03], notice: ['wood', 0.04], rack: ['wood', 0.06], cart: ['wood', 0.09], 'prison-door': ['wood', 0.09], 'mine-portal': ['wood'],
  tree: ['wood'], pole: ['wood'], post: ['wood'], 'stall-post': ['wood'], 'barrier-post': ['wood'],
  truck: ['metal', 0.005], hangar: ['metal', 0.003], 'tower-leg': ['metal'],
  tent: ['cloth', 0.01], rug: ['cloth', 0.02],
  jar: ['clay', 0.03], pot: ['clay', 0.03],
  hay: ['straw'], cactus: ['leaf'], sandbags: ['sand'], donkey: ['cloth'],
};

export const surfaceOf = (c: Collider | null): Surface => (c ? (TAGS[c.tag ?? '']?.[0] ?? 'stone') : 'earth');

/** What going `depth` metres through this costs a bullet. */
export function toll(c: Collider, depth: number): number {
  const t = TAGS[c.tag ?? ''];
  return RESIST[t?.[0] ?? 'stone'] * Math.min(depth, t?.[1] ?? depth);
}
