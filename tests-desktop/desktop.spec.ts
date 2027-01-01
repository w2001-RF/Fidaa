import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// FIDAI_EXE=release/win-unpacked/…exe checks the packaged game instead of the sources.
const exe = process.env.FIDAI_EXE;
let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'fidai-'));
});
test.afterEach(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (e) {
    // Windows can hold the profile a little after the game has closed: a leftover temp folder is not a failure
    console.warn(`left behind: ${dir} (${(e as Error).message})`);
  }
});

async function launch(errors: string[]): Promise<[ElectronApplication, Page]> {
  const args = ['--windowed', '--test', `--user-data-dir=${dir}`];
  const app = await _electron.launch(exe ? { executablePath: path.resolve(exe), args } : { args: ['.', ...args] });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(e.message));
  // optional recorded sounds and generated models may be absent: the game then keeps its own
  const optional = /\/(audio|models|characters)\//;
  page.on('console', (m) => m.type() === 'error' && !(m.text().includes('404') && optional.test(m.location().url)) && errors.push(`${m.text()} ${m.location().url}`));
  page.on('request', (r) => /^(https?|file):/.test(r.url()) && errors.push(`outside request: ${r.url()}`));
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  return [app, page];
}
type G = { state: string; inventory: Record<string, number>; software: boolean };
const game = (p: Page) => p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.game as unknown as G);

test('the desktop game starts offline, toggles fullscreen, saves on closing and resumes', async () => {
  const errors: string[] = [];
  let [app, page] = await launch(errors);
  expect(await page.evaluate(() => typeof (window as unknown as { require?: unknown }).require), 'no Node in the page').toBe('undefined');
  expect(await page.evaluate(async () => (await document.fonts.load('700 20px "El Messiri"')).length), 'bundled fonts').toBeGreaterThan(0);
  expect((await game(page)).software, 'on the graphics card').toBe(false);

  await page.keyboard.press('F11');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(true);
  await expect(page.locator('#title-screen .btn-fullscreen')).toHaveText('Exit fullscreen');
  await page.keyboard.press('F11');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(false);

  await page.click('#btn-start');
  await page.waitForTimeout(600);
  expect((await game(page)).state).toBe('playing');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.give?.({ bread: 9 }));
  await page.waitForTimeout(200);
  const bread = (await game(page)).inventory.bread;
  // closed from the title bar in the middle of play
  let gone = app.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await gone;

  [app, page] = await launch(errors);
  await page.click('#btn-continue-save');
  await page.waitForTimeout(400);
  expect((await game(page)).inventory.bread, 'the save came back').toBe(bread);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-screen .btn-quit')).toBeVisible();
  gone = app.waitForEvent('close');
  await page.click('#pause-screen .btn-quit');
  await gone;
  expect(errors).toEqual([]);
});
