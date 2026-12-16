import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Exercise a real write, a conflicting writer and a reload without touching
// the author's catalog or drafts, even with the local game already running.
const shots = resolve('shots');
await mkdir(shots, { recursive: true });
const root = await mkdtemp(join(shots, 'texts-test-'));
let browser, server;
try {
  const catalog = 'src/i18n/texts.json';
  await Promise.all(
    [
      'texts.html',
      'tools/editor.css',
      'tools/text-editor.ts',
      'tools/text-catalog.ts',
      'src/ui/insignia.ts',
      catalog,
    ].map(async (name) => {
      const dest = join(root, name);
      await mkdir(dirname(dest), { recursive: true });
      await copyFile(name, dest);
    }),
  );
  server = await createServer({
    root,
    cacheDir: join(root, '.vite'),
    configFile: resolve('vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
    logLevel: 'error',
  });
  await server.listen();
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  );
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (error) => errors.push(error.message));
  const url = server.resolvedUrls.local[0];
  const snapshot = await (await p.request.get(url + '__texts')).json();
  await p.goto(url + 'texts.html');
  await p.waitForSelector('article');
  const keys = Object.keys(snapshot.texts);
  assert.equal(await p.locator('article').count(), keys.length);
  assert.equal(await p.locator('article.invalid').count(), 0);
  await p.fill('#search', 'hud.sector');
  assert.equal(await p.locator('article:visible').count(), 1);
  const input = p.locator('[aria-label="hud.sector en"]');
  await input.fill('Corrupt {value}');
  assert(await p.isDisabled('#save'));
  assert.equal(await p.locator('#errors').textContent(), '1');
  const value = snapshot.texts['hud.sector'].en + ' & <test>';
  await input.fill(value);
  assert(await p.isEnabled('#save'));
  await p.reload();
  await input.waitFor({ state: 'attached' });
  assert.equal(await input.inputValue(), value);
  const written = p.waitForResponse((r) => r.request().method() === 'PUT' && r.url() === url + '__texts');
  await p.keyboard.press('Control+s');
  assert.equal((await written).status(), 200);
  const saved = JSON.parse(await readFile(join(root, catalog), 'utf8'));
  assert.equal(saved['hud.sector'].en, value);
  assert.equal(saved['hud.sector'].ru, snapshot.texts['hud.sector'].ru);
  const put = (body) =>
    p.request.put(url + '__texts', { headers: { Origin: new URL(url).origin }, data: body });
  assert.equal((await put(snapshot)).status(), 409);
  const next = await (await p.request.get(url + '__texts')).json();
  next.texts['hud.sector'].ru = '';
  assert.equal((await put(next)).status(), 400);
  assert.deepEqual(JSON.parse(await readFile(join(root, catalog), 'utf8')), saved);
  assert.deepEqual(errors, []);
  console.log(
    keys.length + ' pairs, search, validation, draft, Ctrl+S, stale version and disk contents verified',
  );
} finally {
  await browser?.close();
  await server?.close();
  if (dirname(root) === shots && root.startsWith(shots + sep + 'texts-test-')) {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
