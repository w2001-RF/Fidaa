import { expect, type Page } from '@playwright/test';
import { test, wait } from './helpers';

// Collision and vehicle handling, driven with real keys. Hooks only place the
// player and read state back.

type R = { kind: string; x: number; y: number; z: number; speed: number; flying: boolean; crashed: boolean };
const rides = (p: Page) => p.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__?.rides?.() ?? []) as R[]);
const ride = async (p: Page, kind: string) => (await rides(p)).find((r) => r.kind === kind) as R;
const riding = (p: Page) => p.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__?.game as { riding: string | null }).riding);
const tp = (p: Page, x: number, z: number) => p.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.teleport?.(a, b), [x, z]);
const pos = (p: Page) => p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.player.position);

async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await wait(page, ms);
  await page.keyboard.up(key);
  await wait(page, 100);
}

async function boot(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?test');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 90_000 });
  await page.click('#btn-start');
  await wait(page, 100);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setHour?.(12));
}

/** Walk straight at a point for `ms` and return how close the player got to it. */
async function walkInto(page: Page, x: number, z: number, from: number, ms: number): Promise<{ closest: number; walked: number }> {
  await tp(page, x - from, z);
  await wait(page, 200);
  await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.lookAt?.(a, b), [x, z]);
  const p0 = await pos(page);
  await hold(page, 'KeyW', ms);
  const p1 = await pos(page);
  return { closest: Math.hypot(p1.x - x, p1.z - z), walked: Math.hypot(p1.x - p0.x, p1.z - p0.z) };
}

test('solid world: tree trunks and a parked jeep stop the fidāʾī', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);

  // an olive trunk in the groves: walk into it, end up against the bark, not inside it
  const trees = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.harvestables?.('tree') ?? []);
  const tree = trees.find((t) => t.scale > 0.9) ?? trees[0];
  const trunk = (await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.colliders?.(a, b, 0.2) ?? [], [tree.x, tree.z])).find((c) => c.tag === 'tree');
  expect(trunk, 'every tree has a trunk collider').toBeTruthy();
  const t = await walkInto(page, tree.x, tree.z, 3, 1800);
  expect(t.walked, 'walked up to the tree').toBeGreaterThan(1);
  expect(t.closest, 'stopped at the trunk').toBeGreaterThan(trunk!.r + 0.25);

  // the parked jeep is a body, not a ghost
  const jeep = await ride(page, 'jeep');
  const j = await walkInto(page, jeep.x, jeep.z, 4, 2000);
  expect(j.walked).toBeGreaterThan(1.5);
  expect(j.closest, 'stopped against the jeep').toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

test('driving: the jeep accelerates, shows its speed and brakes to a stop', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);
  const jeep = await ride(page, 'jeep');
  await tp(page, jeep.x + 1.6, jeep.z + 0.4);
  await wait(page, 300);
  await hold(page, 'KeyE', 1000);
  expect(await riding(page)).toBe('jeep');
  await expect(page.locator('#ride-gauges')).toBeVisible();

  await page.keyboard.down('KeyW');
  await wait(page, 3000);
  const fast = await ride(page, 'jeep');
  await page.keyboard.up('KeyW');
  expect(fast.speed, 'the engine pulls').toBeGreaterThan(6);
  await expect(page.locator('#ride-gauges')).toContainText('km/h');

  // brakes: a few seconds to stop, not an instant halt
  await page.keyboard.down('KeyS');
  await wait(page, 250);
  const mid = await ride(page, 'jeep');
  await wait(page, 2500);
  await page.keyboard.up('KeyS');
  const stopped = await ride(page, 'jeep');
  expect(mid.speed, 'still rolling a moment after braking').toBeGreaterThan(1);
  expect(Math.abs(stopped.speed), 'braked to a stop').toBeLessThan(1);
  await page.keyboard.press('KeyE');
  await wait(page, 200);
  await expect(page.locator('#ride-gauges')).toBeHidden();
  expect(errors).toEqual([]);
});

test('flying: instruments, and the stall warning when the nose is held up too slow', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);
  const plane = await ride(page, 'plane');
  await tp(page, plane.x + 1.6, plane.z + 0.4);
  await wait(page, 300);
  await hold(page, 'KeyE', 1000);
  expect(await riding(page)).toBe('plane');
  // trimmed level flight high over the plain: she holds her height hands-off
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.pilot?.(0, 90, -40, 0, 30));
  await wait(page, 1500);
  const cruise = await ride(page, 'plane');
  expect(cruise.flying).toBe(true);
  await expect(page.locator('#ride-gauges')).toContainText('Airspeed');
  await expect(page.locator('#ride-gauges')).toContainText('Altitude');
  await expect(page.locator('#ride-gauges')).toContainText('RPM');
  // power off (S) and the stick held back (numpad 5): airspeed bleeds away into a stall
  await page.keyboard.down('KeyS');
  await page.keyboard.down('Numpad5');
  // in game time: without a GPU the wall clock runs far ahead of the flight
  let stall = false;
  for (let t = 0; t < 15_000 && !stall; t += 250) {
    await wait(page, 250);
    stall = ((await page.locator('#ride-gauges').textContent()) ?? '').includes('STALL');
  }
  expect(stall, 'the stall warning shows').toBe(true);
  await page.keyboard.up('Numpad5');
  await page.keyboard.up('KeyS');
  expect((await ride(page, 'plane')).crashed).toBe(false);
  expect(errors).toEqual([]);
});

type C = { tag: string; kind: string; x: number; z: number; hx: number; hz: number; angle: number; bottom: number; top: number };
const diag = (p: Page) => p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.player);
const ground = (p: Page, x: number, z: number) => p.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__!.ground!(a, b), [x, z]);
const health = (p: Page) => p.evaluate(() => (window.__THREE_GAME_DIAGNOSTICS__?.game as { health: number }).health);

/** A wall's face normal (its thin local axis in world space). */
const normal = (c: C): [number, number] => (c.hx < c.hz ? [Math.cos(c.angle), -Math.sin(c.angle)] : [Math.sin(c.angle), Math.cos(c.angle)]);

test('body physics: walls stop the body, slopes keep the feet down, crates take a jump, falls hurt', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.ceasefire?.(true));
  const all = (await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.colliders!(0, 0, 240))) as C[];

  // sprinting head-on into the douar's and the post's fences and walls: held on this side, and no running on the spot
  const walls = all.filter((c) => c.kind === 'box' && (c.tag === 'fence' || c.tag === 'wall') && Math.min(c.hx, c.hz) <= 0.3 && Math.max(c.hx, c.hz) >= 2);
  let tried = 0;
  for (const c of walls) {
    if (tried >= 4) break;
    const g = await ground(page, c.x, c.z);
    if (c.bottom > g + 0.3 || c.top < g + 1.5) continue;
    const [nx, nz] = normal(c);
    const sx = c.x - nx * 2.5;
    const sz = c.z - nz * 2.5;
    await tp(page, sx, sz);
    await wait(page, 150);
    const p0 = (await diag(page)).position;
    if (Math.hypot(p0.x - sx, p0.z - sz) > 0.4) continue;
    tried += 1;
    await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.lookAt?.(a, b), [c.x + nx * 5, c.z + nz * 5]);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await wait(page, 1200);
    // still pushing: over the next moment the body may slide along the wall (met at a slant, or near
    // its end) but not into it, and the speed it reports is the speed it really moves at
    const a = await diag(page);
    const t0 = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.elapsed);
    await wait(page, 300);
    const b = await diag(page);
    const t1 = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.elapsed);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await wait(page, 100);
    const where = `${c.tag} at ${c.x.toFixed(0)},${c.z.toFixed(0)}`;
    const p1 = b.position;
    expect((p1.x - c.x) * nx + (p1.z - c.z) * nz, `${where}: still this side`).toBeLessThan(0);
    const into = ((b.position.x - a.position.x) * nx + (b.position.z - a.position.z) * nz) / Math.max(0.05, t1 - t0);
    expect(Math.abs(into), `${where}: no motion into the wall`).toBeLessThan(0.3);
    const real = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z) / Math.max(0.05, t1 - t0);
    expect(Math.abs(b.speed - real), `${where}: no running on the spot (reported ${b.speed.toFixed(2)} m/s, moving ${real.toFixed(2)} m/s)`).toBeLessThan(0.8);
  }
  expect(tried, 'walls tried').toBeGreaterThanOrEqual(3);

  // a sprint down a hillside: the feet stay on the ground (the jump and footsteps depend on it)
  for (const [x, z] of [[60, 190], [-120, -170]] as const) {
    let dir: [number, number] = [1, 0];
    let best = 0;
    for (let a = 0; a < 8; a += 1) {
      const d: [number, number] = [Math.cos((a * Math.PI) / 4), Math.sin((a * Math.PI) / 4)];
      const drop = (await ground(page, x, z)) - (await ground(page, x + d[0] * 20, z + d[1] * 20));
      if (drop > best) {
        best = drop;
        dir = d;
      }
    }
    expect(best, 'a real slope').toBeGreaterThan(4);
    await tp(page, x, z);
    await wait(page, 200);
    await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.lookAt?.(a, b), [x + dir[0] * 50, z + dir[1] * 50]);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    let air = 0;
    for (let i = 0; i < 12; i += 1) {
      await wait(page, 100);
      if (!(await diag(page)).grounded) air += 1;
    }
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    expect(air, `running downhill at ${x},${z}: never skipping off the slope`).toBe(0);
  }

  // a crate chest-high: walk at it and it stops you; jump at it and you stand on top
  const crates = all.filter((c) => c.kind === 'box' && (c.tag === 'crate' || c.tag === 'sandbags' || c.tag === 'bench') && Math.min(c.hx, c.hz) >= 0.3);
  let stood = false;
  for (const c of crates) {
    const g = await ground(page, c.x, c.z);
    const rise = c.top - g;
    if (rise < 0.5 || rise > 1.2) continue;
    const [nx, nz] = normal(c);
    const back = Math.min(c.hx, c.hz) + 1.4;
    const sx = c.x - nx * back;
    const sz = c.z - nz * back;
    const near = (await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__!.colliders!(a, b, 1), [sx, sz])) as C[];
    if (near.some((n) => n !== c && n.top > g + 0.45 && Math.hypot(n.x - sx, n.z - sz) < n.hx + 0.5 && !(n.x === c.x && n.z === c.z))) continue;
    await tp(page, sx, sz);
    await wait(page, 200);
    const p0 = (await diag(page)).position;
    if (Math.hypot(p0.x - sx, p0.z - sz) > 0.4) continue;
    await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.lookAt?.(a, b), [c.x + nx * 5, c.z + nz * 5]);
    await page.keyboard.down('KeyW');
    await wait(page, 150);
    await page.keyboard.press('Space');
    await wait(page, 700);
    await page.keyboard.up('KeyW');
    await wait(page, 200);
    const s = await diag(page);
    if (Math.abs(s.position.y - c.top) < 0.15 && s.grounded) {
      stood = true;
      break;
    }
  }
  expect(stood, 'jumped up onto a crate and stood on it').toBe(true);

  // a fall: a short drop is nothing, a long one hurts
  await tp(page, -60, 118);
  await wait(page, 300);
  const h0 = await health(page);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.lift?.(2));
  await wait(page, 1200);
  expect(await health(page), 'a 2 m drop').toBe(h0);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.lift?.(9));
  await wait(page, 1600);
  const h1 = await health(page);
  expect(h1, 'a 9 m fall hurts').toBeLessThan(h0 - 15);
  expect(h1, 'but does not kill a healthy man').toBeGreaterThan(0);
  expect((await diag(page)).grounded).toBe(true);
  expect(errors).toEqual([]);
});

test('climbing: Space while walking into a fence vaults it, into a rampart climbs up and over', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.ceasefire?.(true));
  const all = (await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.colliders!(0, 0, 240))) as C[];
  /** Nothing body-high within `pad` of (x, z), besides the wall being climbed. */
  const free = async (x: number, z: number, skip: C, pad = 0.6) => {
    const g = await ground(page, x, z);
    const near = (await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__!.colliders!(a, b, 3), [x, z])) as C[];
    return !near.some((n) => {
      if ((n.x === skip.x && n.z === skip.z) || n.top < g + 0.45 || n.bottom > g + 1.8) return false;
      const dx = x - n.x;
      const dz = z - n.z;
      const lx = dx * Math.cos(n.angle) - dz * Math.sin(n.angle);
      const lz = dx * Math.sin(n.angle) + dz * Math.cos(n.angle);
      return n.kind === 'box' ? Math.abs(lx) < n.hx + pad && Math.abs(lz) < n.hz + pad : Math.hypot(dx, dz) < n.hx + pad;
    });
  };

  for (const [tag, minH, maxH, ms] of [['fence', 1, 3, 6000], ['wall', 3, 9, 30000]] as const) {
    let done = false;
    for (const c of all.filter((x) => x.kind === 'box' && x.tag === tag && Math.max(x.hx, x.hz) >= 1.5)) {
      const g = await ground(page, c.x, c.z);
      const h = c.top - g;
      if (h < minH || h > maxH || c.bottom > g + 0.3) continue;
      const [nx, nz] = normal(c);
      const half = Math.min(c.hx, c.hz);
      const sx = c.x - nx * (half + 1);
      const sz = c.z - nz * (half + 1);
      const ex = c.x + nx * (half + 0.6);
      const ez = c.z + nz * (half + 0.6);
      if (!(await free(sx, sz, c)) || !(await free(ex, ez, c))) continue;
      if (Math.abs((await ground(page, ex, ez)) - g) > 1) continue;
      await tp(page, sx, sz);
      await wait(page, 200);
      const p0 = (await diag(page)).position;
      if (Math.hypot(p0.x - sx, p0.z - sz) > 0.3) continue;
      const h0 = await health(page);
      await page.evaluate(([a, b]) => window.__THREE_GAME_TEST_HOOKS__?.lookAt?.(a, b), [c.x + nx * 6, c.z + nz * 6]);
      // walk up to the face (however long that takes at this frame rate), then Space
      const sideOf = (q: { x: number; z: number }) => (q.x - c.x) * nx + (q.z - c.z) * nz;
      await page.keyboard.down('KeyW');
      for (let t = 0; t < 40 && sideOf((await diag(page)).position) < -(half + 0.6); t += 1) await wait(page, 50);
      await page.keyboard.press('Space');
      await wait(page, 300);
      await page.keyboard.up('KeyW');
      // on the way up: above the ground, against the face
      const mid = (await diag(page)).position;
      expect(mid.y, `${tag}: climbing`).toBeGreaterThan(g + 0.3);
      // until it is down again, on the far side or not
      let s = await diag(page);
      for (let t = 0; t < ms / 200 && !(s.grounded && Math.abs(s.position.y - g) < 1.5 && sideOf(s.position) > 0); t += 1) {
        await wait(page, 200);
        s = await diag(page);
      }
      await wait(page, 300);
      s = await diag(page);
      const side = sideOf(s.position);
      expect(side, `${tag} at ${c.x.toFixed(0)},${c.z.toFixed(0)} (${h.toFixed(1)} m): over to the far side`).toBeGreaterThan(half);
      expect(s.grounded, `${tag}: down on the ground`).toBe(true);
      expect(Math.abs(s.position.y - (await ground(page, s.position.x, s.position.z))), `${tag}: on the ground, not on the wall`).toBeLessThan(0.3);
      expect(await health(page), `${tag}: climbed down, no fall`).toBe(h0);
      done = true;
      break;
    }
    expect(done, `a ${tag} climbed`).toBe(true);
  }

  expect(errors).toEqual([]);
});

type J = { kind: string; x: number; z: number; speed: number; yaw: number; slip: number; yawRate: number; air: boolean; crashed: boolean };
const jeepState = (p: Page) => p.evaluate(() => (window.__THREE_GAME_TEST_HOOKS__!.rides!() as J[]).find((r) => r.kind === 'jeep')!);
const placeJeep = (p: Page, x: number, z: number, yaw: number, speed = 0) =>
  p.evaluate(([a, b, c, d]) => window.__THREE_GAME_TEST_HOOKS__?.placeRide?.('jeep', a, b, c, d), [x, z, yaw, speed] as const);

test('jeep handling: tyres grip to their limit, it brakes straight, corners without spinning, and the handbrake swings the tail', async ({ page }) => {
  test.setTimeout(process.env.CI ? 300_000 : 120_000);
  const errors: string[] = [];
  await boot(page, errors);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.ceasefire?.(true));
  const j0 = await jeepState(page);
  await tp(page, j0.x + 1.6, j0.z + 0.4);
  await wait(page, 300);
  await hold(page, 'KeyE', 1000);
  expect(await riding(page)).toBe('jeep');

  // braking from 60 km/h on the douar's flat strip: straight, and stopped in a dirt-road distance
  await placeJeep(page, -104, 118, Math.PI / 2, 16.7);
  await wait(page, 60);
  const a = await jeepState(page);
  await hold(page, 'KeyS', 3000);
  const b = await jeepState(page);
  const stop = Math.hypot(b.x - a.x, b.z - a.z);
  expect(Math.abs(b.speed), 'stopped').toBeLessThan(0.5);
  expect(stop, 'braking distance from 60 km/h').toBeGreaterThan(12);
  expect(stop, 'braking distance from 60 km/h').toBeLessThan(26);
  expect(Math.abs(b.z - a.z), 'braked in a straight line').toBeLessThan(1);

  // full lock under power on open ground, from 30 and from 45 km/h: it turns, slides a little, never spins
  for (const v of [8, 12]) {
    await placeJeep(page, -200, -162, Math.PI / 2, v);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyA');
    let worstSlip = 0;
    let turning = 0;
    for (let i = 0; i < 4; i += 1) {
      await wait(page, 350);
      const s = await jeepState(page);
      worstSlip = Math.max(worstSlip, Math.abs(s.slip));
      turning = Math.max(turning, s.yawRate);
      // the sideways force the tyres make stays within what dirt holds (well under 1 g)
      expect(Math.abs(s.speed * s.yawRate) / 9.81, `lateral grip at ${v} m/s`).toBeLessThan(0.95);
    }
    await page.keyboard.up('KeyA');
    await page.keyboard.up('KeyW');
    expect(turning, `turning left from ${v} m/s`).toBeGreaterThan(0.15);
    expect(worstSlip, `no spin from ${v} m/s`).toBeLessThan(2.5);
  }

  // the handbrake at 50 km/h with the wheel turned: the rear lets go and she comes round
  await placeJeep(page, -200, -162, Math.PI / 2, 14);
  const y0 = (await jeepState(page)).yaw;
  await page.keyboard.down('KeyA');
  await page.keyboard.down('Space');
  await wait(page, 1600);
  const h = await jeepState(page);
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyA');
  expect(((h.yaw - y0) * 180) / Math.PI, 'swung round by the handbrake').toBeGreaterThan(40);
  expect(Math.abs(h.slip) + Math.abs(h.speed), 'sliding, not driving').toBeGreaterThan(1);
  expect(errors).toEqual([]);
});
