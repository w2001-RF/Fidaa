// Plants and stones in the game, from a few steps away and across the hand-over to their distant version.
// Usage: node scripts/flora-shots.mjs [outDir] [name,name…] [quality]   (dev server running)
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const out = process.argv[2] ?? 'artifacts/shots/flora';
const only = process.argv[3] ? process.argv[3].split(',') : null;
const quality = process.argv[4] ?? 'high';
mkdirSync(out, { recursive: true });
// name: species, distance to stand at, camera pitch
const VIEWS = {
  palm: ['palm', 7, -0.35], palmTop: ['palm', 4, -0.9], olive: ['olive', 4.5, -0.1], oliveNear: ['olive', 2, -0.35], argan: ['argan', 5, -0.1],
  cactus: ['cactus', 2.4, 0.15], rock: ['rock', 3, 0.15], grass: ['scrub', 1.8, 0.4], groveFar: ['olive', 13, 0], palmFar: ['palm', 24, -0.1],
};
const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = new Set();
page.on('pageerror', (e) => errors.add(e.message));
page.on('console', (m) => { if (/error/i.test(m.type()) && !/X4122|X3595|X4000/.test(m.text())) errors.add(m.text().split('\0').join('').slice(0, 1500)); });
await page.addInitScript((q) => localStorage.setItem('fidai-quality', q), quality);
await page.goto('http://127.0.0.1:5188/?test');
await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90000 });
await page.click('#btn-start');
await page.addStyleTag({ content: '#hud{opacity:0!important}' });
const names = Object.keys(VIEWS).filter((n) => !only || only.includes(n));
for (const name of names) {
  const [sp, dist, pitch] = VIEWS[name];
  await page.evaluate(([sp, dist]) => {
    const g = window.__THREE_GAME_TEST_HOOKS__;
    g.ceasefire(true);
    g.setHour(10);
    let best = null;
    window.__GAME_SCENE__.traverse((o) => {
      if (!o.isInstancedMesh || !o.name.startsWith(`veg-${sp}`)) return;
      for (let i = 0; i < o.count; i += 1) {
        const m = o.instanceMatrix.array.slice(i * 16, i * 16 + 16);
        const s = Math.hypot(m[0], m[1], m[2]);
        const d = Math.hypot(m[12] + 100, m[14] - 60);
        if ((sp !== 'rock' || (s > 0.9 && s < 1.6)) && d < 260 && (!best || d < best.d)) best = { d, x: m[12], y: m[13], z: m[14] };
      }
    });
    window.__at = best;
    g.teleport(best.x + dist, best.z + dist * 0.2);
  }, [sp, dist]);
  await page.waitForTimeout(400);
  await page.evaluate(([dist, pitch]) => {
    const g = window.__THREE_GAME_TEST_HOOKS__;
    const b = window.__at;
    g.aimAt(b.x, g.ground(b.x + dist, b.z + dist * 0.2) + 1.6 - Math.tan(pitch) * dist, b.z);
  }, [dist, pitch]);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(await page.evaluate(() => ({ ...window.__THREE_GAME_TEST_HOOKS__.flora(), ...window.__THREE_GAME_DIAGNOSTICS__.renderer }))));
}
if (errors.size) console.log('ERRORS', [...errors].slice(0, 4).join('\n---\n'));
const sheet = await browser.newPage({ viewport: { width: 1600, height: 100 } });
await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:1fr 1fr">${names.map((n) => `<img style="width:100%;display:block" src="data:image/png;base64,${readFileSync(`${out}/${n}.png`).toString('base64')}">`).join('')}`);
await sheet.screenshot({ path: `${out}/_sheet.png`, fullPage: true });
await browser.close();
