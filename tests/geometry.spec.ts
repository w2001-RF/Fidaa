import { expect } from '@playwright/test';
import { test, wait } from './helpers';

// Generated buildings: a full version up close, a plain one with the same outline
// from afar; and the lands beyond the valley give back what they allocate.

test('settlements swap to a plainer version with the same outline', async ({ page }) => {
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  const at = async (x: number, z: number) => {
    await page.evaluate(([px, pz]) => {
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      h.ceasefire!(true);
      h.teleport!(px, pz);
    }, [x, z]);
    await wait(page, 300);
    return page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.settlements!().find((s) => s.name === 'medina-plaster')!);
  };
  const near = await at(18, 10);
  const far = await at(110, -160);
  expect(far.triangles).toBeLessThan(near.triangles * 0.6);
  // no jump in the skyline when it swaps
  expect(Math.abs(far.top - near.top)).toBeLessThan(0.3);
  expect(Math.abs(far.width - near.width)).toBeLessThan(0.3);
  expect((await at(18, 10)).triangles).toBe(near.triangles);
});

test('every corner of the settlements has a normal', async ({ page }) => {
  // one without gives an invalid pixel, which bloom turned into a black screen from some viewpoints
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  const bare = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.bareNormals!());
  expect(bare).toEqual({});
});

test('walking the outlands does not leak GPU geometry', async ({ page }) => {
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.ceasefire!(true));
  const trip = async () => {
    for (const [x, z] of [[0, -620], [620, 0], [0, 620], [-70, 118]]) {
      await page.evaluate(([px, pz]) => window.__THREE_GAME_TEST_HOOKS__!.teleport!(px, pz), [x, z]);
      await wait(page, 2500);
    }
    await page.waitForTimeout(500);
    await wait(page, 100); // the counters are published by the next update
    return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.renderer.geometries);
  };
  await trip();
  const first = await trip();
  await trip();
  const later = await trip();
  expect(later).toBeLessThanOrEqual(first + 12);
});
