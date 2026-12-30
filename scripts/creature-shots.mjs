// Characters and animals in the studio (scripts/studio.ts), the same views every time.
// Usage: node scripts/creature-shots.mjs [outDir] [name,name…]   (dev server running)
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'artifacts/shots/creatures';
const only = process.argv[3] ? process.argv[3].split(',') : null;
mkdirSync(out, { recursive: true });
const V = {
  lineup: ['people', null, {}, { dist: 10.4, y: 0.95 }],
  back: ['people', null, { turn: Math.PI + 0.4 }, { dist: 10.4, y: 0.95 }],
  walk: ['people', null, { speed: 1.4, turn: 1.1, seconds: 1.35 }, { dist: 10.4, y: 0.95 }],
  aim: ['people', ['french', 'mokhazni', 'lieutenant'], { aim: 1, turn: 0.7 }, { dist: 5.2, y: 1.15 }],
  run: ['people', ['french', 'mokhazni', 'khalifa', 'villager'], { speed: 4.4, turn: 1.2, seconds: 1.5 }, { dist: 6, y: 1 }],
  dead: ['people', ['french', 'mokhazni', 'khalifa'], { dead: 1, seconds: 2.5 }, { dist: 7, y: 0.4, h: 2.4 }],
  faces1: ['people', ['french', 'lieutenant', 'mokhazni', 'khalifa'], { turn: 0.3 }, { dist: 2.2, y: 1.68 }],
  faces2: ['people', ['zahra', 'lahcen', 'villager', 'prisoner'], { turn: 0.3 }, { dist: 2.2, y: 1.68 }],
  faces3: ['people', ['fidai', 'villagerF'], { turn: -0.6 }, { dist: 1.6, y: 1.66 }],
  gazelle: ['beasts', 'gazelle', 0, { dist: 4, y: 0.75 }],
  gazelleRun: ['beasts', 'gazelle', 9, { dist: 4, y: 0.75 }],
  boar: ['beasts', 'boar', 1, { dist: 4, y: 0.55 }],
  hare: ['beasts', 'hare', 0, { dist: 1.8, y: 0.3 }],
  donkey: ['beasts', 'donkey', 0, { dist: 5.5, y: 0.9 }],
  mule: ['beasts', 'mule', 2, { dist: 5.8, y: 1 }],
  horse: ['beasts', 'horse', 0, { dist: 6.5, y: 1.2 }],
  horseRun: ['beasts', 'horse', 11, { dist: 6.5, y: 1.2 }],
  camel: ['beasts', 'camel', 1.6, { dist: 8, y: 1.45 }],
  guns1: ['arms', ['rifle', 'musket', 'shotgun'], { dist: 3.2, gap: 0.38 }],
  guns2: ['arms', ['smg', 'pistol', 'crossbow'], { dist: 2.2, gap: 0.27 }],
  gunsFar: ['arms', ['rifle', 'smg', 'pistol'], { dist: 2.6, gap: 0.3, near: false }],
  bow: ['arms', ['bow'], { dist: 2.8, gap: 0.3 }],
  tools: ['arms', ['axe', 'sledge', 'knife', 'khanjar'], { dist: 2, gap: 0.22 }],
  sling: ['arms', ['sling', 'arrow', 'crate'], { dist: 2.8, gap: 0.42 }],
  campBench: ['camp', 'bench', { dist: 2.6, y: 0.7, high: 1.7 }],
  campOven: ['camp', 'oven', { dist: 3.4, y: 0.6 }],
  campFire: ['camp', 'fire', { dist: 2.6, y: 0.5, high: 1.3 }],
  campTent: ['camp', 'tent', { dist: 5.6, y: 0.8, high: 1.7 }],
  chopUp: ['work', 'axe', 0.2],
  chopHit: ['work', 'axe', 0.27],
  sledgeUp: ['work', 'sledge', 0.13],
  jeep: ['machine', 'jeep', { dist: 8, y: 0.9, yaw: 0.7, turn: { steer: 0.35 } }],
  jeepBack: ['machine', 'jeep', { dist: 8, y: 0.9, yaw: 3.7, h: 2 }],
  jeepFar: ['machine', 'jeep', { dist: 8, y: 0.9, yaw: 0.7, far: true }],
  boat: ['machine', 'boat', { dist: 9, y: 0.6, yaw: 0.8, h: 2.6, turn: { sweepL: 0.4, sweepR: -0.4 } }],
  boatSide: ['machine', 'boat', { dist: 9, y: 0.6, yaw: 1.7, h: 0.8 }],
  loco: ['machine', 'loco', { dist: 15, y: 1.6, yaw: 0.85, turn: { wheels: 0.8 } }],
  flat: ['machine', 'flat', { dist: 15, y: 1.4, yaw: 0.9, h: 2 }],
  coach: ['machine', 'coach', { dist: 15, y: 1.7, yaw: 0.9 }],
  plane: ['machine', 'plane', { dist: 20, y: 1.6, yaw: 0.7, h: 2, turn: { flaps: -0.7, prop: 0.6 } }],
  planeTop: ['machine', 'plane', { dist: 20, y: 1.6, yaw: 2.5, h: 7, turn: { rudder: 0.4, aileron: 0.4 } }],
  locoFar: ['machine', 'loco', { dist: 15, y: 1.6, yaw: 0.85, far: true }],
  planeFar: ['machine', 'plane', { dist: 20, y: 1.6, yaw: 0.7, h: 2, far: true }],
};
const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 1600, height: 800 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/X4122|X3595|ReadPixels/.test(m.text()) && console.log(m.text().slice(0, 1200)));
await page.route('**/studio.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body><script type="module" src="/scripts/studio.ts"></script>' }));
await page.goto('http://127.0.0.1:5188/studio.html');
await page.waitForFunction(() => window.studio, null, { timeout: 60000 });
if (process.env.LEVEL) await page.evaluate((l) => window.studio.level(l), Number(process.env.LEVEL));
for (const [name, [kind, ...args]] of Object.entries(V)) {
  if (only && !only.includes(name)) continue;
  await page.evaluate(([k, a]) => window.studio[k](...a), [kind, args]);
  await page.screenshot({ path: `${out}/${name}.png` });
}
console.log(JSON.stringify(await page.evaluate(() => window.studio.triangles())));
await browser.close();
