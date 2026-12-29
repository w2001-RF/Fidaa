import { expect, test, type Page } from '@playwright/test';
import { press, wait } from './helpers';

// The simulated systems: projectile flight, breakage, cloth, hair, foot IK, slow motion.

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

test('arrows fly in an arc, and jars and crates shatter', async ({ page }) => {
  const errors: string[] = [];
  // a slow start: frame timestamps run behind the clock the loop starts from. Time must not run
  // backwards, or the camera shakes itself under the ground and the arrow starts there.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => cb(t - 10_000));
  });
  await boot(page, errors);
  await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.teleport!(-70, 118);
    h.grantWeapon!('bow');
    h.give!({ arrow: 6 });
  });
  await press(page, 'Digit9');
  await wait(page, 300);
  // loosed upward: climbs, slows, and comes down again
  const arc = await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    const p = window.__THREE_GAME_DIAGNOSTICS__!.player.position;
    h.aimAt!(p.x + 40, p.y + 22, p.z);
    h.input!('attack', true);
    h.step!(0.05);
    h.input!('attack', false);
    const out: { y: number; vy: number; speed: number }[] = [];
    for (let k = 0; k < 160; k += 1) {
      const a = h.physics!().flying[0];
      if (!a) break;
      out.push(a);
      h.step!(0.05);
    }
    return out;
  });
  expect(arc.length).toBeGreaterThan(20);
  expect(arc[0].vy).toBeGreaterThan(5);
  expect(arc[arc.length - 1].vy).toBeLessThan(-5);
  const top = Math.max(...arc.map((a) => a.y));
  expect(top - arc[0].y).toBeGreaterThan(8);
  expect(Math.min(...arc.map((a) => a.speed))).toBeLessThan(arc[0].speed * 0.95);

  // shoot a jar: its collider goes and shards fly, then clear away
  const broke = await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    const d = h.targets!();
    const jar = h.colliders!(d['douar-jar'].x, d['douar-jar'].z, 30).filter((c) => c.tag === 'jar' && c.top - h.ground!(c.x, c.z) > 0.7 && c.top - h.ground!(c.x, c.z) < 1.5 && c.r > 0.25)[0];
    const before = h.colliders!(jar.x, jar.z, 0.1).filter((c) => c.tag === 'jar').length;
    // the clearest side to shoot it from
    let best = { x: jar.x + 6, z: jar.z, n: 99 };
    for (let a = 0; a < 6.28; a += 0.4) {
      const x = jar.x + Math.cos(a) * 6;
      const z = jar.z + Math.sin(a) * 6;
      const n = h.colliders!((x + jar.x) / 2, (z + jar.z) / 2, 2.6).length + h.colliders!(x, z, 1.5).length;
      if (n < best.n) best = { x, z, n };
    }
    h.teleport!(best.x, best.z);
    h.step!(0.2);
    h.input!('reload', true);
    h.step!(0.05);
    h.input!('reload', false);
    h.step!(1.5);
    // the shoulder camera swings as it aims: close targets take a few passes
    for (let k = 0; k < 8; k += 1) h.aimAt!(jar.x, h.ground!(jar.x, jar.z) + 0.45, jar.z);
    h.input!('attack', true);
    h.step!(0.05);
    h.input!('attack', false);
    h.step!(0.4);
    const s = h.physics!();
    const after = h.colliders!(jar.x, jar.z, 0.1).filter((c) => c.tag === 'jar').length;
    h.step!(16);
    return { before, after, broken: s.broken, shards: s.shards, particles: s.particles, later: h.physics!().shards };
  });
  expect(broke.broken).toBeGreaterThan(0);
  expect(broke.shards).toBeGreaterThan(5);
  expect(broke.particles).toBeGreaterThan(5);
  expect(broke.after).toBe(broke.before - 1);
  expect(broke.later).toBe(0);
  expect(errors).toEqual([]);
});

test('cloth and horsehair move and stay in one piece; feet stand on the slope', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const sims = await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    const horse = h.rides!().find((r) => r.kind === 'horse')!;
    h.teleport!(horse.x + 4, horse.z);
    h.step!(0.5);
    const a = h.physics!();
    h.step!(1);
    const b = h.physics!();
    return { a, b };
  });
  const moved = (p: number[], q: number[]) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
  const { a, b } = sims;
  expect(b.cloth.length).toBeGreaterThanOrEqual(3);
  for (const c of b.cloth) expect(c.every(Number.isFinite)).toBe(true);
  expect(Math.max(...a.cloth.map((c, i) => moved(c, b.cloth[i])))).toBeGreaterThan(0.005);
  expect(moved(a.hair, b.hair)).toBeGreaterThan(0.0005);
  expect(b.hair.every(Number.isFinite)).toBe(true);

  // on a hillside both ankles sit at the same height over their own ground
  const feet = await page.evaluate(() => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    let best = { x: 0, z: 0, d: 0 };
    for (let x = -200; x < 200; x += 9) {
      for (let z = -200; z < 200; z += 9) {
        const d = Math.abs(h.ground!(x + 0.5, z) - h.ground!(x - 0.5, z)) + Math.abs(h.ground!(x, z + 0.5) - h.ground!(x, z - 0.5));
        if (d > best.d && d < 0.7 && h.colliders!(x, z, 2).length === 0) best = { x, z, d };
      }
    }
    h.teleport!(best.x, best.z);
    h.step!(1.5);
    return { slope: best.d, feet: h.feet!() };
  });
  expect(feet.slope).toBeGreaterThan(0.25);
  expect(Math.abs(feet.feet[0] - feet.feet[1])).toBeLessThan(0.03);
  expect(errors).toEqual([]);
});

test('a killing blow slows time, unless reduced motion is on', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const takedown = (reduced: boolean) =>
    page.evaluate((r) => {
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      h.setReducedMotion!(r);
      const [, e] = Object.entries(h.targets!()).find(([k, v]) => k.startsWith('enemy:p-') && (v as unknown as { alive: number }).alive)! as unknown as [string, { x: number; z: number; yaw: number }];
      h.teleport!(e.x - Math.sin(e.yaw) * 1.1, e.z - Math.cos(e.yaw) * 1.1);
      h.step!(0.05);
      h.input!('interact', true);
      h.step!(0.05);
      h.input!('interact', false);
      const pace = h.physics!().pace;
      h.step!(1.5);
      return { pace, after: h.physics!().pace };
    }, reduced);
  const slow = await takedown(false);
  expect(slow.pace).toBeLessThan(0.6);
  expect(slow.after).toBe(1);
  expect((await takedown(true)).pace).toBe(1);
  expect(errors).toEqual([]);
});
