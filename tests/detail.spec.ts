import { expect, test, type Page } from '@playwright/test';
import { SIM, wait } from './helpers';

// The close-up versions of people, mounts, plants and tools: shown near, dropped far, and physically sound.

async function boot(page: Page, errors: string[], quality = 'high'): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript((q) => window.localStorage.setItem('fidai-quality', q), quality);
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.ceasefire!(true);
    h.setHour!(12);
    h.heroMode!('procedural');
  });
  await wait(page, 300);
}
const flora = (page: Page) => page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.flora!());
const tp = (page: Page, x: number, z: number) => page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__!.teleport!(a, b), [x, z]);

test('people: fine bodies near, light ones far, clothes stay whole', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const people = () => page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.people!());
  // beside a villager of the douar
  const first = (await people()).slice(1).sort((a, b) => Math.hypot(a.x + 132, a.z - 118) - Math.hypot(b.x + 132, b.z - 118))[0];
  await tp(page, first.x + 1.6, first.z);
  await wait(page, 900);
  const all = await people();
  const me = all[0];
  const byDistance = all.slice(1).map((p) => ({ ...p, d: Math.hypot(p.x - me.x, p.z - me.z) })).sort((a, b) => a.d - b.d);
  expect(byDistance[0].level).toBe(0);
  const far = byDistance.filter((p) => p.d > 60);
  expect(far.length).toBeGreaterThan(0);
  for (const p of far) expect(p.level, `${p.outfit} at ${p.d.toFixed(0)} m`).toBeGreaterThan(0);
  expect(byDistance[0].triangles).toBeGreaterThan(Math.max(...far.map((p) => p.triangles)));

  // run: the djellaba flies, but no point of it is lost or thrown away from its wearer
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 6; i += 1) {
    await wait(page, 250);
    const [p] = await people();
    expect(p.clothes.length).toBeGreaterThan(0);
    for (let k = 0; k < p.clothes.length; k += 3) {
      const [x, y, z] = p.clothes.slice(k, k + 3);
      expect(Number.isFinite(x + y + z)).toBe(true);
      expect(Math.hypot(x - p.x, z - p.z)).toBeLessThan(2);
      expect(y - p.y).toBeGreaterThan(-0.6);
      expect(y - p.y).toBeLessThan(2.4);
    }
  }
  await page.keyboard.up('KeyW');
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('mounts stand with their hooves on the ground', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const mounts = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.hooves!());
  expect(mounts.map((m) => m.kind)).toEqual(expect.arrayContaining(['donkey', 'horse', 'camel']));
  for (const m of mounts) {
    expect(m.heights.length).toBe(4);
    for (const h of m.heights) expect(Math.abs(h), `${m.kind} hoof ${h.toFixed(2)} m off`).toBeLessThan(0.15);
  }
});

test('plants: detailed close by, dropped when left behind', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const trees = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.harvestables!('tree'));
  const t = trees[0];
  await tp(page, t.x + 1.3, t.z);
  await page.evaluate(([x, z]) => window.__THREE_GAME_TEST_HOOKS__!.lookAt!(x, z), [t.x, t.z]);
  await wait(page, 600);
  const sum = (f: Record<string, number>) => f.palm + f.olive + f.argan;
  expect(sum(await flora(page))).toBeGreaterThan(0);

  await tp(page, 48, -168); // the bare airstrip
  await wait(page, 600);
  expect(sum(await flora(page))).toBe(0);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('low quality draws no close-up plants', async ({ page }) => {
  test.skip(SIM, 'software rendering is always low; covered by every other test there');
  const errors: string[] = [];
  await boot(page, errors, 'low');
  const [t] = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.harvestables!('tree'));
  await tp(page, t.x + 3, t.z);
  await wait(page, 500);
  expect(Object.values(await flora(page)).every((n) => n === 0)).toBe(true);
});
