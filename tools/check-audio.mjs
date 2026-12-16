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
      const { Equalizer } = await import('/src/core/equalizer.ts');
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
      const click = (id) => document.getElementById(id).click();
      const frequencies = new Float32Array([120, 2000, 4000, 12000]);
      async function response() {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const gain = new Float32Array(frequencies.length);
        const phase = new Float32Array(frequencies.length);
        const db = Array.from(frequencies, () => 20 * Math.log10(s.eq.trim.gain.value));
        for (const filter of s.eq.filters) {
          filter.getFrequencyResponse(frequencies, gain, phase);
          gain.forEach((v, i) => (db[i] += 20 * Math.log10(v)));
        }
        return db.map((v) => +v.toFixed(2));
      }
      click('eq-btn');
      const soft = await response();
      click('eq-toggle');
      const bypass = await response();
      const savedOff = !new Equalizer().enabled;
      const adjust = (hz, db) => {
        const slider = document.getElementById('eq-' + hz);
        slider.valueAsNumber = db;
        slider.dispatchEvent(new Event('input'));
      };
      adjust(2000, 5);
      adjust(4000, 6);
      const boost = await response();
      const headroom = s.eq.trim.gain.value;
      const reloaded = new Equalizer();
      click('eq-back');
      click('eq-btn');
      const saved = document.getElementById('eq-2000').valueAsNumber;
      click('eq-reset');
      const restored = await response();
      click('eq-back');
      const eq = { soft, bypass, boost, headroom, saved, restored, savedOff, reloaded: reloaded.gain(2) };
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
      click('eq-btn');
      adjust(6500, -6);
      click('eq-test');
      const mutedPreview = await level();
      click('eq-back');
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
        eq,
        mutedPreview,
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
    const { soft, bypass, boost, headroom, saved, restored } = result.eq;
    assert(Math.abs(soft[0]) < 0.2 && soft[1] < -2 && soft[2] < -2 && soft[3] < -3.5);
    assert(bypass.every((v) => Math.abs(v) < 0.01));
    assert(boost.every((v) => v <= 0.02) && headroom < 0.6 && saved === 5);
    assert(result.eq.savedOff && result.eq.reloaded === saved);
    assert.deepEqual(restored, soft);
    assert.equal(result.mutedPreview, 0);
    assert.equal(result.mixerSilent, 0);
    assert(result.audible > 0 && result.menuBack > 0 && result.menuAway === 0 && result.silent === 0);
    console.log('Soundtrack routing, focus, pause and output levels passed', result);
  },
  { audio: true },
);
