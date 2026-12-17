import assert from 'node:assert/strict';
import { play } from './harness.mjs';

// Compare the same combat frame. Measure the final image after tone mapping.
await play(
  { width: 1280, height: 720 },
  true,
  async (page) => {
    const results = await page.evaluate(async () => {
      const [{ availableAA }, { enemyLook }] = await Promise.all([
        import('/src/render/pipeline.ts'),
        import('/src/render/enemy-visibility.ts'),
      ]);
      const a = window.__alterro;
      a.step(160);
      a.beginRun('overload', 'runandgun', 65318, 'hard');
      const { game, stage } = a;
      game.invulnT = 90;
      game.playerPos.set(0, 0, 5);
      stage.snapCamera(5, game.obstacles);
      a.step(321);
      const gl = stage.renderer.getContext();
      const pixels = gl.drawingBufferWidth * gl.drawingBufferHeight;
      const slider = document.getElementById('enemy-opacity');
      function adjust(control) {
        if (typeof control === 'number') {
          slider.valueAsNumber = control;
          slider.dispatchEvent(new Event('input'));
          slider.dispatchEvent(new Event('change'));
        } else {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: control }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code: control }));
        }
      }
      function capture(control) {
        adjust(control);
        a.step(0);
        const data = new Uint8Array(4 * pixels);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
        return data;
      }
      return availableAA(gl).map((aa) => {
        stage.setPreset(aa === 'fxaa' ? 'light' : 'performance', aa);
        // Settle the new render targets and bake Lite shadows before sampling.
        adjust('Digit0');
        a.step(0);
        a.step(0);
        const original = capture('Digit0');
        const before = window.compiles;
        const measure = (control) => {
          const frame = capture(control);
          let delta = 0;
          let redMinusGreen = 0;
          for (let i = 0; i < frame.length; i += 4) {
            const r = frame[i] - original[i];
            const g = frame[i + 1] - original[i + 1];
            delta += Math.abs(r) + Math.abs(g) + Math.abs(frame[i + 2] - original[i + 2]);
            redMinusGreen += r - g;
          }
          return { contrast: delta / (3 * pixels), redMinusGreen, mode: enemyLook.value };
        };
        const solid = measure(100).contrast;
        const full = measure(25).contrast;
        const bottom = measure('KeyV');
        const red = measure('KeyC');
        const settings = Object.fromEntries(new URLSearchParams(location.search));
        const zero = measure(0);
        adjust('KeyC');
        adjust('Digit1');
        adjust(25);
        const restored = measure('Digit0');
        return { aa, solid, full, bottom, red, settings, zero, restored, compiles: window.compiles - before };
      });
    });
    console.table(
      results.map(({ aa, solid, full, bottom, red, zero, restored, compiles }) => ({
        aa,
        solid,
        full,
        bottom: bottom.contrast,
        red: red.contrast,
        zero: zero.contrast,
        restored: restored.contrast,
        compiles,
      })),
    );
    for (const { aa, solid, full, bottom, red, settings, zero, restored, compiles } of results) {
      assert(solid > full && solid < 3, 'Slider should adjust a narrow outline with ' + aa);
      assert(full > bottom.contrast && bottom.contrast > 0, 'Expected a partial outline in B with ' + aa);
      assert(bottom.redMinusGreen < 0 && red.redMinusGreen > 0, 'Expected green then red with ' + aa);
      assert.deepEqual(settings, { enemies: 'b', opacity: '25', color: 'red' });
      for (const disabled of [zero, restored]) {
        assert.equal(disabled.mode, 0);
        // Allow subpixel variation between GPU resolves on the 0–255 scale.
        assert(disabled.contrast < 0.005, 'Expected the original image with ' + aa);
      }
      assert.equal(compiles, 0);
    }
  },
  { entry: '?enemies=a&color=green' },
);
