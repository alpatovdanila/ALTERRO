import assert from 'node:assert/strict';
import { play } from './harness.mjs';

// Chrome is muted externally. Measure the actual Web Audio output before
// the browser destination, including ambience and delayed sound effects.
await play(
  { width: 1024, height: 576 },
  true,
  async (page) => {
    await page.mouse.click(10, 10);
    const result = await page.evaluate(async () => {
      const a = window.__alterro;
      const s = a.sfx;
      const meter = s.ctx.createAnalyser();
      s.output.connect(meter);
      const samples = new Float32Array(meter.fftSize);
      const level = async () => {
        await new Promise((resolve) => setTimeout(resolve, 180));
        meter.getFloatTimeDomainData(samples);
        return Math.max(...samples.map(Math.abs));
      };
      const music = ['main_menu.ogg', 'main_battle_theme.ogg', 'boss_fight.ogg'];
      const track = () => s.playingLoops.filter((file) => music.includes(file));
      function hidden(value) {
        if (value) Object.defineProperty(document, 'hidden', { configurable: true, value });
        else delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      }
      const menu = track();
      const audible = await level();
      hidden(true);
      const menuAway = await level();
      hidden(false);
      const menuBack = await level();
      document.querySelector('#settings-btn').click();
      const toggleAll = () => {
        for (const key of ['effects', 'music', 'ambience'])
          document.querySelector('#' + key + '-btn').click();
      };
      toggleAll();
      const mixerSilent = await level();
      toggleAll();
      document.querySelector('#settings-back').click();
      a.beginRun('deadhand', 'runandgun', 724);
      const battle = track();
      const first = [...s.activeLoops.keys()].find((src) => s.activeLoops.get(src) === music[1]);
      a.game.loadRoom(14);
      const continuous = s.activeLoops.has(first);
      a.game.loadRoom(15);
      a.step(3);
      const boss = track();
      const time = a.game.worldTime;
      window.dispatchEvent(new Event('blur'));
      hidden(true);
      s.explosion();
      a.step(40);
      const silent = await level();
      hidden(false);
      window.dispatchEvent(new Event('focus'));
      a.step(20);
      const paused = a.mode === 'pause' && time === a.game.worldTime && (await level()) === 0;
      document.querySelector('#music-btn').click();
      document.querySelector('#resume-btn').click();
      a.step(1);
      const resumed = a.mode === 'active' && !s.musicEnabled && (await level()) > 0;
      window.dispatchEvent(new Event('blur'));
      const blurred = a.mode === 'pause' && (await level()) === 0;
      window.dispatchEvent(new Event('focus'));
      document.querySelector('#quit-btn').click();
      return {
        menu,
        battle,
        boss,
        returned: track(),
        continuous,
        paused,
        resumed,
        blurred,
        audible,
        menuAway,
        menuBack,
        mixerSilent,
        silent,
        durations: music.map((id) => s.buffers.get(id).duration),
      };
    });
    assert.deepEqual(result.menu, ['main_menu.ogg']);
    assert.deepEqual(result.battle, ['main_battle_theme.ogg']);
    assert.deepEqual(result.boss, ['boss_fight.ogg']);
    assert.deepEqual(result.returned, result.menu);
    assert(result.continuous && result.paused && result.resumed && result.blurred);
    assert.equal(result.mixerSilent, 0);
    assert(result.audible > 0 && result.menuBack > 0 && result.menuAway === 0 && result.silent === 0);
    console.log('Soundtrack routing, focus, pause and output levels passed', result);
  },
  { audio: true },
);
