import { expect, test, type Page } from '@playwright/test';
import { wait, waitForGame } from './helpers';

// Mission 4, The Caïd's Prison, step by step and both ways Zahra allows ("by
// stealth or by force"): the cell is shut until the key is taken from the
// Khalifa, the key opens it, the prisoners walk free, Zahra pays, the next
// mission opens, and a reload remembers it all. Missions 1–3 are played
// quickly first, as in the campaign test. Hooks only teleport, aim and read state.

type G = { state: string; mission: string; step: number; inventory: Record<string, number>; dead: boolean; alert: string };
type T = { x: number; z: number; yaw?: number; alive?: number };
type C = { tag: string; x: number; z: number };
const game = (p: Page) => p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.game as unknown as G);
const targets = (p: Page) => p.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__?.targets?.() ?? {}) as Record<string, T>);
const target = async (p: Page, id: string) => (await targets(p))[id];
const tp = (p: Page, x: number, z: number) => p.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.teleport?.(a, b), [x, z]);
const doorShut = (p: Page, x: number, z: number) =>
  p.evaluate(([a, b]) => (window.__THREE_GAME_TEST_HOOKS__?.colliders?.(a, b, 3) ?? []).some((c: C) => c.tag === 'prison-door'), [x, z]);

async function holdE(p: Page, ms: number) {
  await p.keyboard.down('KeyE');
  await wait(p, ms);
  await p.keyboard.up('KeyE');
  await wait(p, 200);
}
async function talk(p: Page, npc: string) {
  const t = await target(p, `npc:${npc}`);
  if (!t) throw new Error(npc);
  await tp(p, t.x + 1.2, t.z + 0.6);
  await wait(p, 250);
  await p.keyboard.press('KeyE');
  for (let i = 0; i < 6; i += 1) {
    await wait(p, 220);
    if ((await game(p)).state !== 'dialogue') break;
    await p.keyboard.press('KeyE');
  }
}
async function doAt(p: Page, id: string, ms: number) {
  const t = await target(p, id);
  if (!t) throw new Error(id);
  await tp(p, t.x, t.z);
  await wait(p, 250);
  // a guard strolling past a poster comes first: the prompt offers a takedown until he has passed
  if (id.startsWith('leaflet')) await waitForGame(p, `window.__THREE_GAME_DIAGNOSTICS__.game.interact === '${id}'`, 6000);
  await holdE(p, ms);
}

/** New game, missions 1–3 done, standing in front of Zahra with mission 4 open. */
async function toPrisonMission(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  await wait(page, 100);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setHour?.(23));
  await page.keyboard.press('KeyC');
  await talk(page, 'zahra');
  await doAt(page, 'douar-well', 1100);
  await doAt(page, 'douar-oven', 900);
  await talk(page, 'zahra');
  await talk(page, 'lahcen');
  for (const id of ['leaflet-plaza', 'leaflet-souk', 'leaflet-north']) await doAt(page, id, 1900);
  await talk(page, 'lahcen');
  await talk(page, 'lahcen');
  for (const id of ['pole-1', 'pole-2', 'pole-3', 'pole-4']) await doAt(page, id, 2500);
  await talk(page, 'lahcen');
  expect((await game(page)).mission, 'missions 1–3 done').toBe('prison');
}

/** The cell before the key: shut, the prisoners inside, and (when `tryLock`) the lock refusing E. */
async function cellIsShut(page: Page, tryLock: boolean): Promise<{ door: T; inside: T[] }> {
  const all = await targets(page);
  const door = all['prison-door'];
  expect(door, 'the prison door').toBeTruthy();
  expect(await doorShut(page, door.x, door.z), 'the cell door is shut').toBe(true);
  const inside = ['p1', 'p2', 'p3'].map((id) => all[`npc:${id}`]);
  for (const p of inside) expect(Math.hypot(p.x - door.x, p.z - door.z), 'a prisoner in the cell').toBeLessThan(6);
  if (!tryLock) return { door, inside };
  // holding E at the door without the key does nothing (standing there in the guarded kasbah gets you seen)
  await doAt(page, 'prison-door', 1500);
  const g = await game(page);
  expect(g.step, 'still looking for the key').toBe(1);
  expect(await doorShut(page, door.x, door.z)).toBe(true);
  return { door, inside };
}

/** Search the Khalifa's body for the key. */
async function takeKey(page: Page): Promise<void> {
  const before = await game(page);
  await doAt(page, 'body-k-khalifa', 1100);
  const g = await game(page);
  expect(g.inventory.key, 'the prison key').toBe((before.inventory.key ?? 0) + 1);
  expect(g.step, 'the key objective is done').toBe(2);
  await expect(page.locator('#toasts')).toContainText('prison key');
}

/** Unlock the cell, see the prisoners go, collect from Zahra. */
async function freeThem(page: Page, door: T, inside: T[]): Promise<void> {
  await doAt(page, 'prison-door', 1500);
  let g = await game(page);
  expect(g.step, 'cell unlocked').toBe(3);
  expect(g.inventory.key, 'the key stays in the lock').toBe(0);
  expect(await doorShut(page, door.x, door.z), 'the door swings open').toBe(false);
  // the prisoners walk out through the doorway and on through the kasbah
  await wait(page, 4000);
  const all = await targets(page);
  const moved = ['p1', 'p2', 'p3'].filter((id, i) => {
    const n = all[`npc:${id}`];
    return Math.hypot(n.x - inside[i].x, n.z - inside[i].z) > 3;
  });
  expect(moved.length, 'the prisoners walk out').toBe(3);
  // Zahra's thanks and the reward
  const before = await game(page);
  await talk(page, 'zahra');
  g = await game(page);
  expect(g.mission, 'mission 5 opens').toBe('cache');
  expect(g.inventory.ammo).toBe(before.inventory.ammo + 4);
  expect(g.inventory.herbs).toBe(before.inventory.herbs + 2);
  expect(g.inventory.cloth).toBe(before.inventory.cloth + 2);
}

test("the Caïd's Prison by stealth: takedown on the Khalifa, key, cell, prisoners freed, and the save remembers", async ({ page }) => {
  test.setTimeout(process.env.CI ? 600_000 : 240_000);
  const errors: string[] = [];
  await toPrisonMission(page, errors);
  await talk(page, 'zahra');
  expect((await game(page)).step, 'Zahra has told the story').toBe(1);
  const { door, inside } = await cellIsShut(page, false);

  // at night, crouched, from behind: E takes him down without a sound
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setHour?.(23));
  const k = await target(page, 'enemy:k-khalifa');
  if (!k || k.yaw === undefined) throw new Error('khalifa');
  await tp(page, k.x - Math.sin(k.yaw) * 1.3, k.z - Math.cos(k.yaw) * 1.3);
  await wait(page, 120);
  await page.keyboard.press('KeyE');
  await wait(page, 500);
  expect((await target(page, 'enemy:k-khalifa'))?.alive, 'the Khalifa is down').toBe(0);
  expect((await game(page)).alert, 'nobody heard').not.toBe('hunted');
  await takeKey(page);
  await freeThem(page, door, inside);

  // saved and reloaded: the cell stays open, the prisoners gone, mission 5 still the one
  expect(await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.save?.())).toBeTruthy();
  await page.reload();
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-continue-save');
  await wait(page, 300);
  const g = await game(page);
  expect(g.mission, 'after a reload').toBe('cache');
  expect(await doorShut(page, door.x, door.z), 'the cell is still open').toBe(false);
  expect(g.inventory.key ?? 0, 'no second key').toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test("the Caïd's Prison by force: shoot the Khalifa, search him, open the cell", async ({ page }) => {
  test.setTimeout(process.env.CI ? 600_000 : 240_000);
  const errors: string[] = [];
  await toPrisonMission(page, errors);
  await talk(page, 'zahra');
  // by force the whole kasbah comes after you: the mokhaznis hold their fire for the test
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.ceasefire?.(true));
  const { door, inside } = await cellIsShut(page, true);

  // in daylight, rifle in hand, a few steps from him, from whichever side has a clear line past the kasbah's walls
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setHour?.(12));
  await page.keyboard.press('KeyC'); // stand up
  await page.keyboard.press('Digit2');
  await wait(page, 300);
  for (let shot = 0; shot < 6; shot += 1) {
    const k = await target(page, 'enemy:k-khalifa');
    if (!k || !k.alive) break;
    const a = (shot * Math.PI) / 3;
    await tp(page, k.x + Math.cos(a) * 4, k.z + Math.sin(a) * 4);
    await wait(page, 150);
    const k2 = (await target(page, 'enemy:k-khalifa'))!;
    const gy = await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__!.ground!(a, b), [k2.x, k2.z]);
    await page.evaluate(([x, y, z]) => window.__THREE_GAME_TEST_HOOKS__?.aimAt?.(x, y, z), [k2.x, gy + 1.3, k2.z]);
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.input?.('aim', true));
    await wait(page, 300);
    await page.evaluate(([x, y, z]) => window.__THREE_GAME_TEST_HOOKS__?.aimAt?.(x, y, z), [k2.x, gy + 1.3, k2.z]);
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.input?.('attack', true));
    await wait(page, 80);
    await page.evaluate(() => {
      window.__THREE_GAME_TEST_HOOKS__?.input?.('attack', false);
      window.__THREE_GAME_TEST_HOOKS__?.input?.('aim', false);
    });
    await wait(page, 1500);
  }
  expect((await target(page, 'enemy:k-khalifa'))?.alive, 'the Khalifa is shot down').toBe(0);
  await takeKey(page);
  await freeThem(page, door, inside);
  expect(errors, errors.join('\n')).toEqual([]);
});
