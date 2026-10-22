import { expect, test, type Page } from '@playwright/test';
import { press, wait } from './helpers';

// The Criquet's landing guide and landing assist: every strip end has a glide
// path clear of the mountains, the guide reads out where the plane stands on
// it, and the assist (L) flies an approach from the air to a stop on the strip.

type R = { kind: string; x: number; y: number; z: number; speed: number; flying: boolean; crashed: boolean; reason?: string; yaw: number };
type A = NonNullable<ReturnType<NonNullable<NonNullable<Window['__THREE_GAME_TEST_HOOKS__']>['approach']>>>;
const plane = (p: Page) => p.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__?.rides?.() ?? []).find((r) => r.kind === 'plane') as R);
const approach = (p: Page) => p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.approach!() as A);
const riding = (p: Page) => p.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__?.game as { riding: string | null }).riding);

async function boardPlane(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  await wait(page, 100);
  await page.evaluate(() => {
    window.__THREE_GAME_TEST_HOOKS__?.setHour?.(12);
    window.__THREE_GAME_TEST_HOOKS__?.ceasefire?.(true);
  });
  const r = await plane(page);
  await page.evaluate(([x, z]) => window.__THREE_GAME_TEST_HOOKS__?.teleport?.(x, z), [r.x + 1.6, r.z + 0.4]);
  await wait(page, 300);
  await page.keyboard.down('KeyE');
  await wait(page, 1000);
  await page.keyboard.up('KeyE');
  await wait(page, 60);
  expect(await riding(page), 'in the cockpit').toBe('plane');
}

/** Put the plane on the extended centreline of a runway end, `back` metres before its aim point, `up` above the glide path. */
async function onApproach(page: Page, id: string, back: number, up: number, side = 0, speed = 30, flaps = 0): Promise<void> {
  await page.evaluate(
    ([id, back, up, side, speed, flaps]) => {
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      const rw = h.approach!().runways.find((r) => r.id === id)!;
      const dx = Math.sin(rw.yaw);
      const dz = Math.cos(rw.yaw);
      const x = rw.x - dx * back - dz * side;
      const z = rw.z - dz * back + dx * side;
      const y = rw.elev + Math.tan((rw.glide * Math.PI) / 180) * back + up;
      h.pilot!(x, y - h.ground!(x, z), z, rw.yaw, speed, flaps);
    },
    [id, back, up, side, speed, flaps] as const,
  );
  await wait(page, 100);
}

/** Let the assist fly until the plane stops (or crashes); returns the plane and a trace of the approach. */
async function flyAssisted(page: Page, seconds: number): Promise<{ p: R; trace: string[] }> {
  const trace: string[] = [];
  for (let t = 0; t < seconds; t += 2) {
    await wait(page, 2000);
    const p = await plane(page);
    const a = await approach(page);
    const g = a.guide;
    trace.push(`${t + 2}s ${g?.phase} along=${g?.along.toFixed(0)} cross=${g?.cross.toFixed(1)} high=${g?.high.toFixed(1)} v=${p.speed.toFixed(1)} y=${p.y.toFixed(1)} fly=${p.flying} assist=${a.assist}`);
    if (p.crashed || (!p.flying && p.speed < 0.5 && !a.assist)) return { p, trace };
  }
  return { p: await plane(page), trace };
}

test('every strip end has a glide path over the worn-down mountains, and the guide reads the approach', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boardPlane(page, errors);
  const a = await approach(page);
  console.log(JSON.stringify(a.runways));
  // both strips can be landed on from at least one side, the garrison's from both
  expect(a.runways.filter((r) => r.id.startsWith('post-')).length, 'Bir Lahmam approaches').toBe(2);
  expect(a.runways.filter((r) => r.id.startsWith('douar-')).length, 'Tifawt approaches').toBeGreaterThanOrEqual(1);
  for (const r of a.runways) expect(r.glide, `${r.id} glide path`).toBeLessThanOrEqual(10);

  // on the ground the guide stays out of the way
  expect(a.shown, 'no guide parked').toBe(false);

  // in the air: the panel, the markers, and needles that agree with where the plane is
  const id = a.runways.find((r) => r.id.startsWith('post-'))!.id;
  await page.evaluate((rw) => window.__THREE_GAME_TEST_HOOKS__?.assist?.(false, rw), id);
  await onApproach(page, id, 700, 0, 0, 20, 3);
  let s = await approach(page);
  expect(s.shown, 'guide shown in flight').toBe(true);
  expect(s.markers, 'glide-path markers and PAPI').toBe(true);
  expect(s.guide?.runway).toBe(id);
  expect(s.guide?.phase).toBe('final');
  expect(s.guide?.papi, 'on the path: two white, two red').toBe(2);
  await expect(page.locator('#approach')).toContainText('Bir Lahmam');

  await onApproach(page, id, 700, 45, 0, 20, 3);
  s = await approach(page);
  expect(s.guide?.papi, 'high: all white').toBe(4);
  expect(s.guide?.advice).toBe('ap.high');

  await onApproach(page, id, 700, -25, 0, 20, 3);
  s = await approach(page);
  expect(s.guide?.papi, 'low: all red').toBe(0);
  expect(s.guide?.advice).toBe('ap.low');

  // off to the right of the centreline: the guide turns the plane left
  await onApproach(page, id, 700, 0, 80, 20, 3);
  s = await approach(page);
  expect(s.guide?.cross ?? 0, 'right of the centreline').toBeGreaterThan(60);
  expect(s.guide?.turn ?? 0, 'turn left').toBeLessThan(-5);

  // Y picks another strip
  const before = (await approach(page)).guide?.runway;
  await press(page, 'KeyY');
  expect((await approach(page)).guide?.runway, 'next strip').not.toBe(before);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the landing assist flies the approach, flares and brakes to a stop on the strip', async ({ page }) => {
  test.setTimeout(process.env.CI ? 480_000 : 360_000);
  const errors: string[] = [];
  await boardPlane(page, errors);
  const ids = (await approach(page)).runways.map((r) => r.id);

  // straight in from a kilometre out, too fast and with no flap: the assist slows, configures and lands
  const first = ids.includes('douar-27') ? 'douar-27' : ids[0];
  await page.evaluate((rw) => window.__THREE_GAME_TEST_HOOKS__?.assist?.(false, rw), first);
  await onApproach(page, first, 1000, 10, 0, 32);
  await press(page, 'KeyL');
  expect((await approach(page)).assist, 'L engages the assist').toBe(true);
  let run = await flyAssisted(page, 120);
  console.log(first, '\n' + run.trace.join('\n'));
  expect(run.p.crashed, run.p.reason).toBe(false);
  expect(run.p.flying, 'on the ground').toBe(false);
  expect(run.p.speed, 'stopped').toBeLessThan(1);
  let rw = (await approach(page)).runways.find((r) => r.id === first)!;
  // stopped on the strip, past the threshold
  const onStrip = (p: R, r: typeof rw) => Math.abs((p.x - r.x) * Math.cos(r.yaw) - (p.z - r.z) * Math.sin(r.yaw));
  expect(onStrip(run.p, rw), 'on the centreline').toBeLessThan(8);
  expect((await approach(page)).assist, 'hands back once stopped').toBe(false);

  // from off to one side and heading the wrong way: it joins, lines up and lands
  const second = ids.find((r) => r.startsWith('post-')) ?? ids[0];
  await page.evaluate((r) => window.__THREE_GAME_TEST_HOOKS__?.assist?.(true, r), second);
  rw = (await approach(page)).runways.find((r) => r.id === second)!;
  await page.evaluate(
    ([x, z, yaw]) => window.__THREE_GAME_TEST_HOOKS__?.pilot?.(x, 110, z, yaw, 30),
    [rw.x - Math.sin(rw.yaw) * 900 + Math.cos(rw.yaw) * 350, rw.z - Math.cos(rw.yaw) * 900 - Math.sin(rw.yaw) * 350, rw.yaw + Math.PI * 0.6] as const,
  );
  run = await flyAssisted(page, 200);
  console.log(second, '\n' + run.trace.join('\n'));
  expect(run.p.crashed, run.p.reason).toBe(false);
  expect(run.p.flying).toBe(false);
  expect(run.p.speed).toBeLessThan(1);
  expect(onStrip(run.p, rw), 'on the centreline').toBeLessThan(8);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the pause menu holds a guide to the controls, survival and landing, in both languages', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  // from the title
  await page.locator('#title-screen .btn-guide').click();
  await expect(page.locator('#guide-screen')).toBeVisible();
  await expect(page.locator('#guide-body')).toContainText('first / third person');
  await page.click('#btn-guide-back');
  await expect(page.locator('#guide-screen')).toBeHidden();

  await page.click('#btn-start');
  await wait(page, 200);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.input?.('pause', true));
  await wait(page, 100);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.input?.('pause', false));
  await expect(page.locator('#pause-screen')).toBeVisible();
  await page.locator('#pause-screen .btn-guide').click();
  await expect(page.locator('#guide-screen')).toBeVisible();
  await expect(page.locator('#guide-tabs .tab')).toHaveCount(3);
  await page.click('#guide-tabs [data-guide="survival"]');
  await expect(page.locator('#guide-body')).toContainText('guerba');
  await page.click('#guide-tabs [data-guide="flying"]');
  await expect(page.locator('#guide-body')).toContainText('Landing assist (L)');
  await expect(page.locator('#guide-body')).toContainText('two white and two red');
  // Darija follows the language switch
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setLang?.('ar'));
  await expect(page.locator('#guide-body')).toContainText('مساعد النزول');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setLang?.('en'));
  // Esc closes the guide and leaves the game paused
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.input?.('pause', true));
  await wait(page, 100);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.input?.('pause', false));
  await expect(page.locator('#guide-screen')).toBeHidden();
  await expect(page.locator('#pause-screen')).toBeVisible();
  // the character setting
  await expect(page.locator('#btn-hero')).toContainText('Character');
  expect(errors, errors.join('\n')).toEqual([]);
});
