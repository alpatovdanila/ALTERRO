import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { play } from './harness.mjs';

// The last release before the rewrite. Export its entry point and visual
// resources without switching branches or replacing the user's working tree.
const previous = '3c43ab4';
const root = resolve('shots/v1-v3');
const seed = 65318;
const views = [
  [5, 321],
  [3.3, 146],
  [2.52, 98],
  [3, 116],
  [-2.1, 129],
  [4.49, 88],
  [2.17, 109],
  [5.92, 96],
  [1.42, 119],
  [6.82, 129],
  [2.9, 76],
  [-2.1, 117],
  [0.42, 116],
  [2, 96],
  [1, 159],
];

async function shoot(legacy, config) {
  const name = legacy ? 'v1' : 'v3';
  const output = resolve(root, name);
  await mkdir(output, { recursive: true });
  const focus = legacy ? [] : JSON.parse(await readFile(resolve(root, 'focus.json'), 'utf8'));
  await play(
    { width: 1920, height: 1080 },
    true,
    async (p) => {
      const shot = async (id, overhead = false) => {
        await p.screenshot({
          path: resolve(output, id + '.png'),
          ...(overhead && { clip: { x: 420, y: 0, width: 1080, height: 1080 } }),
        });
        console.log(name, id);
      };
      const settle = async () => {
        await p.evaluate(async () => {
          await document.fonts.ready;
        });
        await p.waitForTimeout(460);
      };
      await p.evaluate(() => window.__alterro.step(160));
      await settle();
      console.log(
        'fonts',
        await p.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family)),
      );
      await shot('menu');
      await p.evaluate(() => {
        document.querySelectorAll('.ult-card')[1].click();
        document.querySelectorAll('.trait-card')[1].click();
        document.querySelector('[data-mode="normal"]')?.click();
        window.__alterro.step(80);
      });
      await settle();
      await shot('loadout');
      // Match the marine's world-space location, tick and equipment. Keep
      // both renderers' own gameplay cameras and enemy compositions.
      const playRoom = async (n, z, ticks, relic = 'overload', mode = 'normal', event = '') =>
        p.evaluate(
          ({ n, z, ticks, relic, seed, mode, event }) => {
            const a = window.__alterro;
            a.beginRun(relic, 'runandgun', seed, mode);
            const g = a.game;
            document.getElementById('announce').style.display = 'none';
            if (n !== 1) g.loadRoom(n, false);
            g.invulnT = 90;
            const safe = (t) =>
              Math.abs(t) < 13 && g.obstacles.every((o) => Math.hypot(o.x, o.z - t) > o.r + 0.57);
            const where = [0, 0.45, -0.45, 0.95, -0.95, 1.8, -1.8, 3, -3, 4, -4].map((d) => z + d).find(safe);
            if (where === undefined) throw Error('No safe inspection position in room ' + n);
            g.playerPos.set(0, 0, where);
            a.stage.snapCamera(where);
            a.step(ticks);
            if (event === 'relic') {
              g.ultCharge = g.ultChargeNeed;
              a.input.ultimatePressed = true;
              a.step(relic === 'deadhand' ? 44 : 62);
            }
            if (event === 'phase') {
              const b = g.enemies.find((e) => e.boss);
              g.damageEnemy(b, b.maxHp * 0.55, 'ult');
              a.step(129);
            }
            return where;
          },
          { n, z, ticks, relic, seed, mode, event },
        );
      for (const [i, [z, ticks]] of views.entries()) {
        const n = i + 1,
          id = String(n).padStart(2, '0');
        const where = await playRoom(n, legacy ? z : focus[i], ticks);
        if (legacy) focus.push(where);
        else if (where !== focus[i]) console.log('Adjusted for cover', n, focus[i], where);
        await shot(id);
        await p.evaluate(() => {
          const { stage } = window.__alterro,
            c = stage.camera;
          const h = 17.8 / Math.tan((c.fov * Math.PI) / 360);
          c.position.set(0, h, h * 0.31);
          c.lookAt(0, 0, 0);
          document.getElementById('hud').style.visibility = 'hidden';
          stage.render();
        });
        await shot(id + '-plan', true);
        await p.evaluate(() => (document.getElementById('hud').style.visibility = ''));
      }
      if (legacy) await writeFile(resolve(root, 'focus.json'), JSON.stringify(focus));
      await playRoom(15, 1, 86, 'overload', 'normal', 'phase');
      await shot('phase');
      for (const id of ['overload', 'deadhand']) {
        await playRoom(4, 3, 111, id, 'normal', 'relic');
        if (id === 'deadhand') {
          await shot('orbital_ring');
          await p.evaluate(() => window.__alterro.step(37));
          // Real-time CSS transitions continue between manual simulation ticks.
          await p.waitForTimeout(320);
        }
        await shot(id);
      }
      await playRoom(3, 3, 85);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#resume-btn', { state: 'attached' });
      await settle();
      await shot('pause');
      await p.keyboard.press('Escape');
      await p.evaluate(() => {
        const a = window.__alterro,
          g = a.game;
        g.level = 2;
        g.events.onLevelUp();
      });
      await settle();
      await shot('upgrade');
      await playRoom(3, 3, 100);
      await p.evaluate(() => {
        const a = window.__alterro,
          g = a.game;
        g.invulnT = 0;
        g.damagePlayer(999);
        a.step(86);
      });
      await p.waitForSelector('#res-btn', { state: 'attached', timeout: 5000 });
      await settle();
      await shot('death');
      await playRoom(15, 1, 76);
      await p.evaluate(() => {
        const a = window.__alterro,
          g = a.game;
        const b = g.enemies.find((e) => e.boss);
        g.damageEnemy(b, b.maxHp * 2, 'ult');
        a.step(101);
      });
      await p.waitForSelector('#relic-btn', { state: 'attached', timeout: 5000 });
      await settle();
      await shot('victory');
    },
    config,
  );
}

await mkdir(root, { recursive: true });
if (process.argv[2] !== 'v3') {
  const dir = await mkdtemp(resolve('shots', 'legacy-'));
  try {
    const archive = execFileSync(
      'git',
      ['archive', '--format=tar', previous, 'src', 'index.html', 'public/pbr', 'public/particles'],
      { maxBuffer: 160 * 1024 * 1024 },
    );
    execFileSync('tar', ['-xf', '-', '-C', dir], { input: archive });
    await shoot(true, {
      root: dir,
      configFile: false,
      plugins: [
        {
          name: 'repeatable-v1-seed',
          enforce: 'pre',
          transformIndexHtml(html) {
            return html.replace('<head>', '<head><link rel="icon" href="data:,">');
          },
          transform(code, id) {
            if (!id.endsWith('/src/main.ts')) return;
            const changed = code.replace(/const seed = \(Date\.now\(\).*?;/, 'const seed = ' + seed + ';');
            if (changed === code) throw Error('Unexpected legacy seed logic');
            return changed;
          },
        },
      ],
    });
  } finally {
    if (dir.startsWith(resolve('shots') + sep + 'legacy-')) await rm(dir, { recursive: true, force: true });
  }
}
if (process.argv[2] !== 'v1') await shoot(false, {});
if (process.argv[2] !== 'v1') await copyFile('tools/comparison.html', resolve(root, 'index.html'));
if (process.argv[2] !== 'v1') await import('./export-comparison.mjs');
