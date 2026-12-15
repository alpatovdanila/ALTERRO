import { chromium } from 'playwright-core';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Keep the source PNGs byte-identical and sortable in Explorer. The second
// folder pairs them at native resolution, with the original on the left.
const root = resolve('shots/v1-v3');
const out = resolve('shots/comparison');
const paired = resolve(out, 'side_by_side');
const versions = ['v1', 'v3'];
const names = { phase: 'boss_phase2', deadhand: 'orbital_strike' };
await mkdir(paired, { recursive: true });
const entries = (await readdir(resolve(root, 'v1')))
  .filter((name) => name.endsWith('.png'))
  .map((name) => {
    const id = name.slice(0, -4),
      level = /^(\d+)(-plan)?$/.exec(id);
    const title = level ? 'lvl' + Number(level[1]) + (level[2] ? '_plan' : '') : (names[id] ?? id);
    return { name, title, size: level?.[2] ? 1080 : 1920 };
  });
if (entries.length !== 40) throw Error('Missing comparison captures');
await Promise.all(
  entries.flatMap(({ name, title }) =>
    versions.map((version) =>
      copyFile(resolve(root, version, name), resolve(out, title + '_' + version + '.png')),
    ),
  ),
);
console.log(entries.length * 2, 'PNGs in', out);
const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' };
const browser = await chromium.launch({ ...launch, args: ['--force-color-profile=srgb'] });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(resolve(root, 'index.html')).href);
  await page.setContent(
    '<!doctype html><body style="display:flex;margin:0;overflow:hidden"><img><img></body>',
  );
  let width = 0;
  for (const { title, size } of entries.sort((a, b) => a.size - b.size)) {
    if (width !== size * 2) {
      width = size * 2;
      await page.setViewportSize({ width, height: 1080 });
    }
    const urls = versions.map((v) => pathToFileURL(resolve(out, title + '_' + v + '.png')).href);
    await page.evaluate(async (urls) => {
      await Promise.all(
        [...document.images].map(async (image, i) => {
          image.src = urls[i];
          await image.decode();
          const box = image.getBoundingClientRect();
          if (
            image.naturalWidth !== innerWidth / 2 ||
            image.naturalHeight !== 1080 ||
            box.width !== image.naturalWidth ||
            box.height !== 1080 ||
            box.x !== i * image.naturalWidth
          )
            throw Error('Incorrect capture size ' + image.src);
        }),
      );
    }, urls);
    await page.screenshot({ path: resolve(paired, title + '.png') });
  }
  console.log(entries.length, 'pairs in', paired);
} finally {
  await browser.close();
}
