import { play } from './harness.mjs';
import assert from 'node:assert/strict';

// Only the browser's Gamepad API is emulated. The production frame loop polls
// the buttons, moves focus, activates the controls and advances the game.
function init() {
  const pad = (index) => ({
    index,
    connected: true,
    id: 'Test standard pad ' + index,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  });
  const primary = pad(1),
    idle = pad(0);
  window.pad = primary;
  primary.buttons[0].pressed = true; // Skip the studio intro and hold through loading.
  idle.axes[2] = 1;
  Object.defineProperty(navigator, 'getGamepads', {
    value: () => {
      // A tap lasts exactly one poll. Waiting a fixed number of frames can
      // turn it into a hold when resizing the scene under GPU load.
      if (window.releaseTap) {
        queueMicrotask(window.releaseTap);
        window.releaseTap = null;
      }
      return [idle, primary.connected ? primary : null];
    },
  });
  window.framesForTest = async (count = 3) => {
    while (count-- > 0) await new Promise((resolve) => requestAnimationFrame(resolve));
  };
}
await play(
  { width: 1280, height: 720 },
  false,
  async (p) => {
    const check = async (selector) => {
      const focus = await p.evaluate((selector) => {
        const el = document.activeElement,
          r = el?.getBoundingClientRect();
        if (
          el?.matches(selector) &&
          r.top >= -1 &&
          r.bottom <= innerHeight + 1 &&
          getComputedStyle(el).outlineStyle !== 'none'
        )
          return 'ok';
        return [
          el?.tagName,
          el?.id,
          el?.dataset.id,
          el?.dataset.mode,
          el?.className,
          r?.y,
          window.__alterro.mode,
        ];
      }, selector);
      assert.equal(focus, 'ok', 'Expected ' + selector + ' got ' + JSON.stringify(focus));
    };
    const b = { A: 0, B: 1, RT: 7, start: 9, up: 12, down: 13, left: 14, right: 15 };
    const action = async (buttons = [], x = 0, y = 0) =>
      p.evaluate(
        async ({ buttons, x, y }) => {
          const gp = window.pad;
          gp.axes[0] = x;
          gp.axes[1] = y;
          gp.buttons.forEach((v, i) => {
            v.pressed = buttons.includes(i);
            v.value = Number(v.pressed);
          });
          await window.framesForTest();
        },
        { buttons, x, y },
      );
    const press = async (name, expected) => {
      await p.evaluate(async (index) => {
        const button = window.pad.buttons[index];
        button.pressed = true;
        button.value = 1;
        window.releaseTap = () => {
          button.pressed = false;
          button.value = 0;
        };
        await window.framesForTest();
        if (window.releaseTap) throw Error('Gamepad was not polled');
      }, b[name]);
      if (expected) await check(expected);
    };
    const mode = async (m) => assert.equal(await p.evaluate(() => window.__alterro.mode), m);
    const capture = async (name) => {
      if (process.env.PAD_SHOTS) await p.screenshot({ path: 'shots/pad-' + name + '.jpg', quality: 90 });
    };
    await action();
    await check('[data-id=overload]');
    assert.equal(await p.locator('.selected,#cheat-ult').count(), 0);
    await press('A');
    await press('up', '#language-btn');
    await press('A', '#language-btn');
    assert.equal(await p.getAttribute('html', 'lang'), 'en');
    await press('right', '#settings-btn');
    await press('A', '#graphics-btn');
    assert.equal(await p.locator('.edit-texts').count(), 0);
    await capture('settings');
    await p.evaluate(async () => {
      window.pad.connected = false;
      await window.framesForTest();
      window.pad.connected = true;
    });
    assert.equal(await p.evaluate(() => window.__alterro.input.padId), 'Test standard pad 0');
    await press('A');
    assert.equal(await p.evaluate(() => window.__alterro.input.padId), 'Test standard pad 1');
    assert.equal(await p.evaluate(() => localStorage.getItem('alterro-v3-graphics')), 'light');
    await press('down', '#aa-btn');
    await press('A');
    assert.equal(await p.getAttribute('#aa-btn', 'aria-pressed'), 'true');
    await press('left', '#aa-btn');
    assert.equal(await p.getAttribute('#aa-btn', 'aria-pressed'), 'false');
    await press('right', '#aa-btn');
    assert.equal(await p.evaluate(() => window.__alterro.stage.aaMode), 'fxaa');
    await press('down', '#perf-btn');
    await press('right', '#lighting-btn');
    await press('A', '#look-b');
    await press('left', '#look-a');
    await press('A');
    assert.equal(await p.getAttribute('#look-a', 'aria-pressed'), 'true');
    await press('right', '#look-b');
    await press('A');
    for (const id of ['tab-0', 'tab-1', 'tab-2', 'azimuth']) await press('down', '#look-' + id);
    const angle = Number(await p.inputValue('#look-azimuth'));
    await press('left');
    assert.equal(Number(await p.inputValue('#look-azimuth')), angle - 1);
    await press('B', '#lighting-btn');
    await press('left', '#perf-btn');
    await press('A');
    await p.waitForFunction(() => /TRIS [\d,]+ +DRAWS \d+/.test(document.querySelector('#perf').textContent));
    await press('down', '#music-btn');
    await press('down', '#effects-btn');
    await press('left');
    assert.equal(await p.inputValue('#effects-level'), '70');
    await press('A');
    assert.equal(await p.inputValue('#effects-level'), '0');
    await press('A');
    await action([b.left]);
    await p.waitForFunction(() => +document.querySelector('#effects-level').value <= 60);
    await action();
    await press('down', '#ambience-btn');
    await press('down', '#eq-btn');
    await press('A', '#eq-toggle');
    await press('A');
    assert.equal(await p.getAttribute('#eq-toggle', 'aria-pressed'), 'false');
    await press('down', '.eq-band button');
    await press('left');
    assert.equal(await p.inputValue('#eq-125'), '-0.5');
    assert.equal(await p.getAttribute('#eq-toggle', 'aria-pressed'), 'true');
    await press('right');
    assert.equal(await p.inputValue('#eq-125'), '0');
    await press('B', '#eq-btn');
    await press('down', '#settings-back');
    await press('A', '#settings-btn');
    await press('A', '#graphics-btn');
    await press('B', '#settings-btn');
    await press('left', '#language-btn');
    await press('A', '#language-btn');
    assert.equal(await p.getAttribute('html', 'lang'), 'ru');
    await action([], 0.02, 0.88);
    await action();
    await check('[data-id=overload][aria-pressed=true]');
    await press('down', '[data-id=deadhand]');
    await press('down', '[data-id=runandgun]');
    await press('down', '[data-id=twinbarrel]');
    await press('A');
    await press('down', '[data-mode=normal]');
    await press('right', '[data-mode=hard]');
    await press('right', '[data-mode=nightmare]');
    await press('A');
    await press('down', '#begin-btn:enabled');
    await capture('loadout');
    await press('A');
    await mode('active');
    await action([], 0, -1);
    assert.equal(await p.evaluate(() => window.__alterro.input.move().z), -1);
    await action();
    await p.waitForFunction(() => document.querySelector('#perf').textContent.includes('SIM'));
    await capture('combat');
    await press('start', '#resume-btn');
    await mode('pause');
    await press('up', '#language-btn');
    await press('A', '#language-btn');
    await press('down', '#resume-btn');
    await capture('pause');
    await press('B');
    await mode('active');
    await p.evaluate(() => {
      const g = window.__alterro.game;
      g.ultCharge = g.ultChargeNeed;
      g.recovered = 1;
    });
    await press('RT');
    assert(await p.evaluate(() => window.__alterro.game.overloadShield));
    await press('start', '#resume-btn');
    await press('up', '#language-btn');
    await press('up', '#quit-btn');
    await press('up', '#restart-btn');
    await press('A');
    await mode('active');
    await p.evaluate(() => {
      const g = window.__alterro.game;
      g.ultCharge = g.ultChargeNeed;
      g.recovered = 1;
      g.events.onLevelUp(2);
    });
    await action();
    await check('.wheel-card:first-child');
    await press('right', '.wheel-card:nth-child(2)');
    await action([b.A]);
    await mode('upgrade');
    await action();
    await p.setViewportSize({ width: 390, height: 844 });
    await press('down', '.wheel-card:nth-child(2)');
    await press('A');
    await mode('active');
    assert(
      await p.evaluate(() => window.__alterro.game.ultReady && !window.__alterro.game.overloadShield),
      'Card confirmation consumed the ultimate',
    );
    await p.setViewportSize({ width: 1280, height: 720 });
    await press('A');
    assert(await p.evaluate(() => window.__alterro.game.overloadShield));
    const result = async (end) => {
      await p.evaluate((end) => {
        const a = window.__alterro;
        a.game.finish(end);
        a.step(100);
      }, end);
      await action();
      await mode('results');
    };
    // The pair of card picks above can include an extra revive.
    const revives = await p.evaluate(() => window.__alterro.game.revivesLeft);
    assert(revives === 1 || revives === 2);
    for (let i = 0; i < revives; i++) {
      await result('death');
      await check('#res-btn');
      await press('A');
      await mode('active');
    }
    await result('death');
    await check('#retry-btn');
    await press('A');
    await mode('active');
    await result('victory');
    await check('#restart-btn');
    await press('A');
    await mode('active');
    await result('victory');
    await press('B', '[data-id=overload]');
    console.log(
      'Gamepad intro, loadout, RU/EN, video/audio, F3, movement, RT/A, pause, upgrades, revive, retry, victory and replay passed',
    );
    await p.goto(new URL('?cheats', p.url()).href, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#begin-btn', { timeout: 90000 });
    await action();
    await press('up', '#language-btn');
    await press('right', '#settings-btn');
    await press('A', '#graphics-btn');
    assert.equal(await p.locator('.edit-texts').count(), 1);
    assert.equal(await p.evaluate(() => window.__alterro.stage.aaMode), 'fxaa');
    await press('B', '#settings-btn');
    await press('up', '#cheat-ult input');
    await press('A');
    assert(await p.isChecked('#cheat-ult input'));
    console.log('Cheats-only editor link and optional full-charge toggle passed');
  },
  { init },
);
