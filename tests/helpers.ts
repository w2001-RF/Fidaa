import { test as base, type Page } from '@playwright/test';

/** The tests must not depend on Google Fonts answering: the page gets an empty stylesheet instead. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
    await use(page);
  },
});

/**
 * CI runners have no GPU: WebGL falls back to a CPU rasteriser at a few frames
 * per second, and with the 50 ms frame clamp game time would crawl. There the
 * tests advance game time with the fixed-step `step()` hook instead of waiting
 * on the wall clock. Input is still real key presses either way.
 */
export const SIM = Boolean(process.env.CI || process.env.SOFTWARE_GL);

/** Let `ms` of game time pass. */
export async function wait(page: Page, ms: number): Promise<void> {
  if (SIM) await page.evaluate((s) => window.__THREE_GAME_TEST_HOOKS__?.step?.(s), ms / 1000);
  else await page.waitForTimeout(ms);
}

/** Wait (in game time) until the diagnostics predicate holds. */
export async function waitForGame(page: Page, predicate: string, timeoutMs: number): Promise<void> {
  if (!SIM) {
    await page.waitForFunction(predicate, null, { timeout: timeoutMs });
    return;
  }
  for (let t = 0; t < timeoutMs; t += 500) {
    if (await page.evaluate(predicate)) return;
    await wait(page, 500);
  }
  throw new Error(`timed out waiting for ${predicate}`);
}

/**
 * Wait until the prompt offers `id`. A guard within reach comes first in the
 * game (E takes him down): let him stroll past, and if he stays, take him down.
 */
export async function awaitPrompt(page: Page, id: string): Promise<void> {
  const offered = `window.__THREE_GAME_DIAGNOSTICS__.game.interact === '${id}'`;
  try {
    await waitForGame(page, offered, 6000);
  } catch {
    await page.keyboard.press('KeyE');
    await wait(page, 800);
    await waitForGame(page, offered, 3000);
  }
}

/** A key press followed by enough game time for the frame loop to act on it. */
export async function press(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await wait(page, 100);
}

/** A DOM click, then one simulated frame so diagnostics reflect it. */
export async function click(page: Page, selector: string | import('@playwright/test').Locator): Promise<void> {
  if (typeof selector === 'string') await page.click(selector);
  else await selector.click();
  await wait(page, 60);
}
