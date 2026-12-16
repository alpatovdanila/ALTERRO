import { play } from './harness.mjs';
import assert from 'node:assert/strict';

await play(
  { width: 390, height: 844 },
  true,
  async (p) => {
    const shot = async (label) => {
      if (process.env.MOBILE_SHOTS) await p.screenshot({ path: 'shots/v3-touch-' + label + '.png' });
    };
    const screen = await p.context().newCDPSession(p);
    const event = (type, ...touchPoints) => screen.send('Input.dispatchTouchEvent', { type, touchPoints });
    const point = (x, y, id = 1) => ({ x, y, id });
    const stick = () => p.evaluate(() => window.__alterro.input.move());
    const step = (n) => p.evaluate((ticks) => window.__alterro.step(ticks), n);
    // Wait for a stable, hittable control after orientation / focus changes.
    // Raw coordinate taps can be swallowed by the preceding drag in Chrome.
    const tap = (selector) => p.locator(selector).tap({ timeout: 5000 });
    assert(await p.evaluate(() => matchMedia('(pointer:coarse)').matches));
    await shot('menu');
    await tap('#settings-btn');
    await shot('settings');
    await tap('#settings-back');
    await tap('[data-id="overload"]');
    await tap('[data-id="runandgun"]');
    await tap('#begin-btn');
    await step(12);
    assert(await p.evaluate(() => window.__alterro.stage.camera.position.y > 17));
    await event('touchStart', point(160, 205));
    await event('touchMove', point(190, 310));
    assert.deepEqual(await stick(), { x: 0, z: 0 });
    await event('touchEnd');
    await event('touchStart', point(64, 670));
    await event('touchMove', point(64, 667));
    assert.deepEqual(await stick(), { x: 0, z: 0 });
    const up = point(64, 600);
    await event('touchMove', up);
    await step(20);
    assert((await stick()).z < -0.99);
    assert(await p.evaluate(() => window.__alterro.game.playerPos.z < 12));
    await p.evaluate(() => {
      const g = window.__alterro.game;
      g.ultCharge = g.ultChargeNeed;
    });
    await step(1);
    await shot('stick');
    const btn = await p.locator('#dread-wrap').boundingBox();
    const second = point(btn.x + btn.width / 2, btn.y + btn.height / 2, 2);
    await event('touchStart', up, second);
    await event('touchEnd', second);
    await step(1);
    assert(
      await p.evaluate(() => window.__alterro.game.overloadShield),
      'Second contact could not activate shield',
    );
    assert((await stick()).z < -0.99, 'Second contact displaced stick');
    await event('touchEnd');
    assert.deepEqual(await stick(), { x: 0, z: 0 });
    await event('touchStart', point(310, 460));
    await event('touchMove', point(340, 405));
    const diagonal = await stick();
    assert(diagonal.x > 0 && diagonal.z < 0 && Math.hypot(diagonal.x, diagonal.z) <= 1.001);
    await event('touchCancel');
    assert.deepEqual(await stick(), { x: 0, z: 0 });
    await tap('#touch-pause');
    assert.equal(await p.evaluate(() => window.__alterro.mode), 'pause');
    await shot('pause');
    await tap('#resume-btn');
    await p.setViewportSize({ width: 844, height: 390 });
    await step(60);
    await event('touchStart', point(625, 300));
    await event('touchMove', point(590, 300));
    assert((await stick()).x < -0.5);
    await step(12);
    await shot('landscape');
    await p.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.deepEqual(await stick(), { x: 0, z: 0 });
    assert.equal(await p.locator('#joystick').isVisible(), false);
    await event('touchEnd');
    await p.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shot('landscape-pause');
    await tap('#quit-btn');
    assert.equal(await p.evaluate(() => window.__alterro.mode), 'menu');
    await step(2);
    await shot('landscape-menu');
    await tap('#settings-btn');
    await shot('landscape-settings');
    console.log('Touch movement, multitouch ability, cancel, rotation, pause and focus loss passed');
  },
  { mobile: true },
);
