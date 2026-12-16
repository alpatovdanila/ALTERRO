import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { strict as assert } from 'node:assert';

// Use the same game entry point as the player. A private Vite port prevents
// a running editor session or hot reload from invalidating the measurements.
export async function play(viewport, manual, inspect, viteOptions = {}) {
  const { audio = false, entry = '', init, deviceScaleFactor = 1, mobile = false, ...serverOptions } = viteOptions;
  const vite = await createServer({
    ...serverOptions,
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
    logLevel: 'error',
  });
  let browser;
  try {
    await vite.listen();
    const options = process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: 'chrome' };
    browser = await chromium.launch({ ...options, args: ['--enable-gpu', '--mute-audio'] });
    const page = await browser.newPage({ locale: 'ru-RU', viewport, deviceScaleFactor, isMobile: mobile, hasTouch: mobile });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(-800));
    });
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.status(), r.url()].join(' '));
    });
    await page.addInitScript(
      ({ manual, audio }) => {
        if (!audio) window.AudioContext = undefined;
        if (manual) window.requestAnimationFrame = () => 0;
        window.compiles = 0;
        const gl = WebGL2RenderingContext.prototype,
          compile = gl.compileShader;
        gl.compileShader = function (shader) {
          window.compiles++;
          return compile.call(this, shader);
        };
      },
      { manual, audio },
    );
    if (init) await page.addInitScript(init);
    await page.goto(vite.resolvedUrls.local[0] + entry, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#begin-btn', { timeout: 90000, state: 'attached' }).catch((error) => {
      throw Error(errors.join('\n') || error.message);
    });
    await inspect(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await vite.close();
  }
}
