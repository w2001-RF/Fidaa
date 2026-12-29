// Graphics review captures: the same views every time, for before/after comparison.
// Usage: node scripts/gfx-shots.mjs [outDir] [name,name…] [quality]   (dev server running)
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const out = process.argv[2] ?? 'artifacts/shots/gfx';
const only = process.argv[3] ? process.argv[3].split(',') : null;
const quality = process.argv[4] ?? 'high';
mkdirSync(out, { recursive: true });

// name, stand at, look at, camera pitch, hour
const VIEWS = [
  ['douar', [-128, 98], [-150, 122], 0.05, 16.8],
  ['dawn', [-110, 92], [-40, 84], -0.12, 6.7],
  ['medina', [18, 10], [-10, 14], 0.05, 12],
  ['kasbah', [80, 100], [128, 112], -0.1, 18],
  ['post-night', [96, -80], [110, -122], 0.05, 22.5],
  ['lake', [-150, -40], [-185, -62], 0.08, 17.3],
  ['mountains', [30, -100], [180, -260], -0.1, 9],
  ['sky-noon', [48, -150], [60, -60], -0.5, 13],
  ['sunset', [48, -168], [-120, -150], -0.16, 17.9],
  ['slope', [165, 0], [230, 30], -0.05, 15],
  ['ground', [-100, 40], [-90, 30], 0.75, 10],
  ['night-sky', [48, -168], [-40, -200], -0.5, 0.5],
  ['walls', [104, 96], [128, 100], -0.15, 9.5],
  ['houses', [-118, 112], [-134, 126], -0.12, 9.5],
  ['shrine', [-30, 150], [-40, 140], -0.12, 10],
  ['barracks', [100, -100], [112, -124], -0.02, 10],
  ['medina-far', [-60, 40], [10, 0], -0.02, 10],
];

const browser = await chromium.launch({ channel: 'chromium' });
const errors = new Set();
const todo = VIEWS.filter(([name]) => !only || only.includes(name));
// three game instances share the views
await Promise.all([0, 1, 2].map(async (k) => {
  const mine = todo.filter((_v, i) => i % 3 === k);
  if (!mine.length) return;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.add(e.message));
  page.on('console', (m) => {
    // HLSL constant-folding notes from ANGLE are noise
    if ((m.type() === 'error' || m.type() === 'warning') && !/X4122|X3595/.test(m.text())) errors.add(m.text().split('\0').join('').slice(0, 900));
  });
  await page.addInitScript((q) => localStorage.setItem('fidai-quality', q), quality);
  await page.goto('http://127.0.0.1:5188/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90000 });
  await page.click('#btn-start');
  if (process.env.NOHUD) await page.addStyleTag({ content: '#hud{opacity:0!important}' });
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.ceasefire(true));
  for (const [name, at, to, pitch, hour] of mine) {
    await page.evaluate(([a, t, p, h]) => {
      const g = window.__THREE_GAME_TEST_HOOKS__;
      g.setHour(h);
      g.teleport(a[0], a[1]);
    }, [at, to, pitch, hour]);
    await page.waitForTimeout(250);
    await page.evaluate(([a, t, p]) => {
      const g = window.__THREE_GAME_TEST_HOOKS__;
      g.aimAt(t[0], g.ground(a[0], a[1]) + 1.6 - Math.tan(p) * Math.hypot(t[0] - a[0], t[1] - a[1]), t[1]);
    }, [at, to, pitch]);
    await page.waitForTimeout(Number(process.env.SETTLE ?? 1000));
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__.renderer)));
  }
}));
if (errors.size) console.log('ERRORS', [...errors].slice(0, 6).join('\n---\n'));
// contact sheet
const names = todo.map((v) => v[0]);
const sheet = await browser.newPage({ viewport: { width: 1600, height: 100 } });
await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:1fr 1fr">${names.map((n) => `<img style="width:100%;display:block" src="data:image/png;base64,${readFileSync(`${out}/${n}.png`).toString('base64')}">`).join('')}`);
await sheet.screenshot({ path: `${out}/_sheet.png`, fullPage: true });
console.log(names.join(' '));
await browser.close();
