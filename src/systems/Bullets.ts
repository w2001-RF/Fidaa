import * as THREE from 'three';
import type { Collider, CollisionWorld } from '../world/Collision';
import { GLANCES, surfaceOf, toll, type Surface } from '../world/Surfaces';
import type { Terrain } from '../world/Terrain';

/** Something alive met by a bullet: how far along, and who. */
export type Flesh<T> = { t: number; who: T } | null;

export type Strike<T> = {
  at: THREE.Vector3;
  normal: THREE.Vector3;
  dir: THREE.Vector3;
  /** share of its punch the bullet still has */
  power: number;
  /** metres flown so far */
  flown: number;
  surface: Surface | 'flesh';
  collider: Collider | null;
  who: T | null;
  /** in: it goes in; out: it comes out the far side; glance: it skips off */
  way: 'in' | 'out' | 'glance';
};

const SKIN = 0.02;
/** What a body takes out of a bullet. */
const FLESH = 0.55;

/**
 * A bullet's straight flight through the world, all in the instant of the shot
 * (at 600 m/s it crosses the valley in a few frames): into flesh, through thin
 * wood and cloth, off stone and iron at a shallow angle, until it is spent.
 * Everything it meets comes back in order; `legs` are the pieces of its path.
 */
export function shoot<T>(
  world: { collision: CollisionWorld; terrain: Terrain; ground: (x: number, z: number) => Surface },
  origin: THREE.Vector3,
  aim: THREE.Vector3,
  range: number,
  energy: number,
  rng: () => number,
  living: (from: THREE.Vector3, dir: THREE.Vector3, max: number, skip: ReadonlySet<T>) => Flesh<T>,
): { strikes: Strike<T>[]; legs: [THREE.Vector3, THREE.Vector3][] } {
  const strikes: Strike<T>[] = [];
  const legs: [THREE.Vector3, THREE.Vector3][] = [];
  const from = origin.clone();
  const dir = aim.clone();
  const end = new THREE.Vector3();
  const hitOnce = new Set<T>();
  let left = energy;
  let flown = 0;
  let skipped = false;
  for (let n = 0; n < 8 && left > 0.04 * energy && flown < range; n += 1) {
    const max = range - flown;
    end.copy(from).addScaledVector(dir, max);
    let t = max;
    let what: 'none' | 'flesh' | 'thing' | 'ground' = 'none';
    const body = living(from, dir, max, hitOnce);
    if (body) {
      t = body.t;
      what = 'flesh';
    }
    const w = world.collision.raycast(from, end, false);
    const thing = world.collision.lastHit;
    if (w >= 0 && w * max < t) {
      t = w * max;
      what = 'thing';
    }
    const g = world.terrain.raycastSegment(from, end, 1);
    if (g >= 0 && g * max < t) {
      t = g * max;
      what = 'ground';
    }
    const at = from.clone().addScaledVector(dir, t);
    legs.push([from.clone(), at]);
    flown += t;
    if (what === 'none') break;
    const power = left / energy;
    if (what === 'flesh' && body) {
      hitOnce.add(body.who);
      strikes.push({ at, normal: dir.clone().negate(), dir: dir.clone(), power, flown, surface: 'flesh', collider: null, who: body.who, way: 'in' });
      left -= FLESH;
      from.copy(at).addScaledVector(dir, SKIN);
      continue;
    }
    const solid = what === 'thing' ? thing : null;
    const normal = solid ? world.collision.normalAt(solid, at, new THREE.Vector3()) : world.terrain.normalAt(at.x, at.z, new THREE.Vector3());
    if (normal.dot(dir) > 0) normal.negate();
    const surface = solid ? surfaceOf(solid) : world.ground(at.x, at.z);
    const into = -normal.dot(dir);
    // a flat hit on something hard: it skips off, with half its punch gone
    if (!skipped && into < 0.34 && GLANCES.has(surface) && left > 0.15 && rng() < 0.75) {
      strikes.push({ at, normal, dir: dir.clone(), power, flown, surface, collider: solid, who: null, way: 'glance' });
      dir.addScaledVector(normal, into * (1.2 + rng() * 0.8));
      dir.x += (rng() - 0.5) * 0.12;
      dir.y += (rng() - 0.5) * 0.12;
      dir.z += (rng() - 0.5) * 0.12;
      dir.normalize();
      left *= 0.45;
      skipped = true;
      from.copy(at).addScaledVector(normal, SKIN);
      continue;
    }
    strikes.push({ at, normal, dir: dir.clone(), power, flown, surface, collider: solid, who: null, way: 'in' });
    if (!solid) break;
    const depth = world.collision.depth(solid, at, dir);
    left -= toll(solid, depth);
    if (left <= 0.04 * energy) break;
    from.copy(at).addScaledVector(dir, depth + SKIN);
    flown += depth;
    const back = world.collision.normalAt(solid, from, new THREE.Vector3());
    if (back.dot(dir) < 0) back.negate();
    strikes.push({ at: from.clone(), normal: back, dir: dir.clone(), power: left / energy, flown, surface, collider: solid, who: null, way: 'out' });
  }
  return { strikes, legs };
}
