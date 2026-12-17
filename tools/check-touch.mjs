import { play } from './harness.mjs';
import assert from 'node:assert/strict';

await play(
  { width: 390, height: 844 },
  true,
  async (p) => {
    // Measure before locator.tap() can scroll a clipped control into view.
    const checkPanel = async (label) => {
      const failures = await p.evaluate(async () => {
        await document.fonts.ready;
        const panel = document.querySelector('#screen');
        const problems = [];
        if (panel.scrollWidth > panel.clientWidth || panel.scrollHeight > panel.clientHeight)
          problems.push(`scrolls to ${panel.scrollWidth}×${panel.scrollHeight}`);
        for (const control of panel.querySelectorAll('button, input[type=range]')) {
          const box = control.getBoundingClientRect();
          if (
            box.width < 44 ||
            box.height < 44 ||
            box.left < 0 ||
            box.top < 0 ||
            box.right > innerWidth ||
            box.bottom > innerHeight
          )
            problems.push(`${control.id || control.className} ${box.width}×${box.height}`);
        }
        return problems;
      });
      assert.deepEqual(failures, [], label + ' at ' + JSON.stringify(p.viewportSize()));
    };
    const shot = async (label) => {
      if (label !== 'stick' && label !== 'landscape') await checkPanel(label);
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
    const defaults = await p.evaluate(() => {
      const { stage } = window.__alterro;
      const { width, height } = stage.worldSize;
      return [
        stage.preset,
        stage.aaMode,
        stage.gtao.enabled,
        width,
        height,
        stage.surface.masks.size,
        stage.surface.paint.value.image.width,
      ];
    });
    assert.deepEqual(defaults, ['mobile', 'off', false, 652, 1412, 21, 576]);
    await shot('settings');
    await tap('#settings-back');
    await tap('[data-id="overload"]');
    await tap('[data-id="runandgun"]');
    await tap('#begin-btn');
    await step(12);
    const checkCamera = async (height) => {
      const actual = await p.evaluate(() => window.__alterro.stage.camera.position.y);
      assert(Math.abs(actual - height) < 1e-6, `Expected camera height ${height}, got ${actual}`);
      const visible = await p.evaluate(() => {
        const { stage: s, game: g } = window.__alterro;
        for (const x of [-11.4, 11.4]) {
          for (const z of [-14.4, 14.4]) {
            s.snapCamera(z);
            s.update(0, x, z);
            s.camera.updateMatrixWorld();
            const point = s.toScreen(x, 0.9, z);
            if (Math.abs(point.x / innerWidth - 0.5) > 0.31 || Math.abs(point.y / innerHeight - 0.5) > 0.31)
              return false;
          }
        }
        s.snapCamera(g.playerPos.z);
        s.update(0, g.playerPos.x, g.playerPos.z);
        return true;
      });
      assert(visible, 'Mobile camera lost the player near a corner');
    };
    await checkCamera(28.08);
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

    // Verify shadow submissions, including the first draw after a quality
    // switch. A cached shadow must never contain a player or breakable.
    const checks = await p.evaluate(() => {
      const a = window.__alterro,
        s = a.stage;
      a.beginRun('deadhand', 'runandgun', 562, 'hard');
      const g = a.game;
      g.loadRoom(14);
      const moving = new Set();
      for (const root of [s.doorSlab, g.actors.playerMesh.root, ...g.destructibles.map((d) => d.mesh)]) {
        root.traverse((o) => moving.add(o));
      }
      let total, dynamic;
      s.scene.traverse((o) => {
        if (!o.castShadow || !o.isMesh) return;
        o.onBeforeShadow = () => {
          total++;
          if (moving.has(o)) dynamic++;
        };
      });
      function draw() {
        total = dynamic = 0;
        a.step(1);
        return [total > 0, dynamic > 0, s.surface.paint.value.image.width];
      }
      const frames = [draw(), draw()];
      s.setPreset('performance');
      frames.push(draw(), draw());
      s.setPreset('light');
      frames.push(draw(), draw());
      const floor = s.surface.paint.value;
      g.restartRoom();
      frames.push(draw(), draw());
      return { frames, retained: s.surface.paint.value === floor };
    });
    const baked = [true, false, 576],
      reused = [false, false, 576],
      live = [true, true, 1152];
    assert.deepEqual(checks.frames, [baked, reused, live, live, baked, reused, baked, reused]);
    assert(checks.retained);
    await checkCamera(17.55);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForFunction(() => window.__alterro.stage.camera.aspect < 1, null, { polling: 20 });
    await step(1);
    await checkCamera(28.08);
    assert.equal(await p.evaluate(() => window.__alterro.stage.preset), 'light');

    // Check both locales on short screens, including the longest upgrade
    // descriptions and a results screen with all three actions.
    await p.emulateMedia({ reducedMotion: 'reduce' });
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ]) {
      await p.setViewportSize({ width, height });
      await tap('#touch-pause');
      for (let i = 0; i < 2; i++) {
        await checkPanel('pause');
        await tap('#eq-btn');
        await checkPanel('pause equalizer');
        await tap('#eq-back');
        await tap('#language-btn');
      }
      await tap('#quit-btn');
      for (let i = 0; i < 2; i++) {
        await tap('[data-mode="hard"]');
        await checkPanel('loadout');
        await tap('#settings-btn');
        await checkPanel('settings');
        await tap('#eq-btn');
        await checkPanel('equalizer');
        await tap('#eq-back');
        await tap('#settings-back');
        await tap('#language-btn');
      }
      await p.evaluate(async () => {
        const { showWheel } = await import('/src/ui/screens.ts');
        const { CARDS } = await import('/src/data/cards.ts');
        const cards = [...CARDS].sort((a, b) => b.desc.length - a.desc.length).slice(0, 3);
        showWheel(cards, () => {}, {}, 1, 2);
      });
      await checkPanel('upgrade');
      await p.evaluate(async () => {
        const { showDeath } = await import('/src/ui/screens.ts');
        const noop = () => {};
        showDeath(
          { timeSec: 1656, room: 14, kills: 1467, damageDealt: 123456, ultUses: 21 },
          2,
          noop,
          noop,
          noop,
        );
      });
      await checkPanel('results');
      await p.evaluate(() => {
        window.__alterro.beginRun('overload', 'runandgun', 562, 'hard');
        window.__alterro.step(1);
      });
    }
    console.log(
      'Touch controls, rotation, camera, mobile defaults, shadow cache, pause and focus loss passed',
    );
  },
  { mobile: true, deviceScaleFactor: 3 },
);
