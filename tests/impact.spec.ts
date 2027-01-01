import { expect, type Page } from '@playwright/test';
import * as THREE from 'three';
import { shoot } from '../src/systems/Bullets';
import { CollisionWorld } from '../src/world/Collision';
import type { Terrain } from '../src/world/Terrain';
import { press, test, wait } from './helpers';

// What a bullet does to what it meets, and getting on and off the animals.

// ---- the flight alone, no browser: flat ground, one or two things in the way
const flat = {
  raycastSegment: (a: THREE.Vector3, b: THREE.Vector3) => (b.y < 0 && a.y > 0 ? a.y / (a.y - b.y) : -1),
  normalAt: (_x: number, _z: number, out: THREE.Vector3) => out.set(0, 1, 0),
} as unknown as Terrain;

function fire(fill: (c: CollisionWorld) => void, energy: number, dir = new THREE.Vector3(0, 0, 1), man?: number) {
  const collision = new CollisionWorld();
  fill(collision);
  return shoot<string>({ collision, terrain: flat, ground: () => 'sand' }, new THREE.Vector3(0, 1.4, 0), dir.normalize(), 100, energy, () => 0.5, (from, d, max, skip) => {
    if (man === undefined || skip.has('man')) return null;
    const t = (man - from.z) / d.z;
    return t > 0 && t < max ? { t, who: 'man' } : null;
  });
}

test('a bullet goes through planks, stops in earth walls and skips off iron', () => {
  const crate = (c: CollisionWorld) => c.addBox(0, 10, 0.5, 0.5, 0, 0, 2, true, 'crate');
  // a rifle bullet comes out of a crate and hits the man behind it, weakened
  const rifle = fire(crate, 1, undefined, 20).strikes;
  expect(rifle.map((s) => `${s.surface} ${s.way}`)).toEqual(['wood in', 'wood out', 'flesh in']);
  expect(rifle[0].at.z).toBeCloseTo(9.5, 2);
  expect(rifle[1].at.z).toBeCloseTo(10.5, 1);
  expect(rifle[2].power).toBeLessThan(0.8);
  // half a metre of rammed earth stops it
  const wall = fire((c) => c.addBox(0, 10, 4, 0.25, 0, 0, 3, true, 'wall'), 1, undefined, 20).strikes;
  expect(wall.map((s) => s.way)).toEqual(['in']);
  expect(wall[0].normal.z).toBeCloseTo(-1, 3);
  // along an iron plate it glances, away from the plate; square on, it does not
  const plate = (c: CollisionWorld) => c.addBox(3, 20, 0.5, 30, 0, 0, 3, true, 'tower-leg');
  const flatHit = fire(plate, 1, new THREE.Vector3(0.2, 0, 1));
  expect(flatHit.strikes[0].way).toBe('glance');
  expect(flatHit.legs[1][1].x).toBeLessThan(flatHit.legs[1][0].x);
  expect(fire(plate, 1, new THREE.Vector3(1, 0, 0.1)).strikes[0].way).toBe('in');
});

// ---- in the game
async function boot(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.ceasefire!(true);
    h.setHour!(12);
    h.heroMode!('procedural');
  });
  await wait(page, 200);
}

test('a rifle shot marks the wall and throws its case', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.grantWeapon!('rifle');
    h.give!({ ammo: 20 });
  });
  await press(page, 'Digit2');
  await wait(page, 300);
  const out = await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    const houses = h.landmarks!().flatMap((l) => h.colliders!(l.x, l.z, 70).filter((c) => c.tag === 'house'));
    for (const c of houses) {
      for (const side of [-1, 1]) {
        // off one long face, looking square at it
        const away = c.hz + 3.2;
        const x = c.x + Math.sin(c.angle) * away * side;
        const z = c.z + Math.cos(c.angle) * away * side;
        h.teleport!(x, z);
        h.step!(0.1);
        h.aimAt!(c.x, h.ground!(x, z) + 1.5, c.z);
        h.input!('attack', true);
        h.step!(0.05);
        h.input!('attack', false);
        h.step!(0.1);
        if (h.physics!().holes > 0) {
          h.step!(2);
          return { holes: h.physics!().holes, cases: h.physics!().cases };
        }
        h.step!(1.6);
      }
    }
    return { holes: 0, cases: 0 };
  });
  expect(out.holes).toBeGreaterThan(0);
  expect(out.cases).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('getting on and off: a camel kneels for it, and wounds stay as they were', async ({ page }) => {
  test.setTimeout(process.env.CI ? 400_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);
  for (const kind of ['donkey', 'mule', 'horse', 'camel']) {
    const trace = await page.evaluate((k) => {
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      const r = h.rides!().find((q) => q.kind === k)!;
      h.teleport!(r.x + 1.6, r.z + 0.4);
      h.step!(0.3);
      h.input!('interact', true);
      const on: { state: string; progress: number; down: number }[] = [];
      for (let i = 0; i < 160; i += 1) {
        h.step!(0.05);
        const s = h.rider!();
        if (s.state !== 'off') {
          h.input!('interact', false);
          on.push(s);
        }
        if (s.state === 'riding' && s.down < 0.01) break;
      }
      const up = h.rider!().seat[1] - h.rides!().find((q) => q.kind === k)!.y;
      h.hurt!(20);
      h.step!(0.05);
      return { on, up };
    }, kind);
    await page.waitForTimeout(100);
    expect(trace.on[0].state, kind).toBe('mounting');
    expect(trace.on[trace.on.length - 1].state, kind).toBe('riding');
    // one continuous movement: no jump between two steps
    for (let i = 1; i < trace.on.length; i += 1) expect(Math.abs(trace.on[i].progress - trace.on[i - 1].progress)).toBeLessThan(0.12);
    const knelt = Math.max(...trace.on.map((s) => s.down));
    if (kind === 'camel') expect(knelt).toBeGreaterThan(0.8);
    else expect(knelt).toBe(0);
    expect(trace.up, `${kind}: pelvis over the saddle`).toBeGreaterThan(0.9);
    const before = await page.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__!.game as { health: number }).health);
    expect(before).toBeLessThan(90);
    // `step` has taken over the clock: the key is seen at the next step
    await page.keyboard.press('KeyE');
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.step!(4.5));
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => ({ s: window.__THREE_GAME_TEST_HOOKS__!.rider!().state, h: (window.__THREE_GAME_DIAGNOSTICS__!.game as { health: number }).health }));
    expect(after.s, `off the ${kind}`).toBe('off');
    expect(after.h, 'getting off heals nothing').toBeLessThan(before + 8);
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.hurt!(-20));
  }
  expect(errors).toEqual([]);
});
