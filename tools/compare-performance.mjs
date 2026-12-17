import { execFileSync } from 'node:child_process';
import { mkdir, cp, readFile, writeFile, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { cpus } from 'node:os';

// Freeze the current working tree, including new art, without changing branches.
// Both snapshots resolve the same dependencies from the repository root.
const dir = resolve(process.env.BENCH_DIR || 'shots/performance-v35');
const paths = [
  'src',
  'index.html',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'tools/text-catalog.ts',
  'tools/text-endpoint.ts',
  'public/models',
  'public/pbr',
  'public/studio',
  'public/particles',
];
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', ...opts });
const profiles = {
  portrait: [390, 844, 3, 4],
  landscape: [844, 390, 3, 4],
  desktop: [2560, 1440, 1.5, 1],
};
const modes = ['mobile', 'light', 'performance', 'balanced'];
const args = process.argv.slice(2);
if (args.includes('--snapshot')) {
  const base = run('git', ['rev-parse', '--verify', 'v3^{commit}']).trim();
  await mkdir(dir, { recursive: true });
  // Refuse to mix stale and new captures.
  await Promise.all(['v3', 'v35'].map((key) => mkdir(join(dir, key))));
  const tar = join(dir, 'base.tar');
  run('git', ['archive', '--format=tar', '--output=' + tar, base, '--', ...paths]);
  run('tar', ['-xf', tar, '-C', join(dir, 'v3')]);
  await Promise.all(paths.map((file) => cp(file, join(dir, 'v35', file), { recursive: true })));
  await writeFile(
    join(dir, 'source.json'),
    JSON.stringify(
      {
        base,
        branch: run('git', ['branch', '--show-current']).trim(),
        cpu: cpus()[0].model,
        date: new Date(),
      },
      null,
      2,
    ),
  );
}
const queue = args.filter((s) => !s.startsWith('--'));
// Vite serves fonts from inside its root. Copy only those static packages.
await Promise.all(
  ['v3', 'v35'].map((key) =>
    cp('node_modules/@fontsource', join(dir, key, 'node_modules/@fontsource'), { recursive: true }),
  ),
);
if (!queue.length)
  queue.push(
    ...modes.map((m) => 'portrait/' + m),
    'landscape/mobile',
    ...modes.map((m) => 'desktop/' + m),
    'portrait/mobile/2',
  );
for (const spec of queue) {
  const [profile, mode, round = '1'] = spec.split('/');
  if (!profiles[profile] || !modes.includes(mode) || !/^\d+$/.test(round))
    throw Error('Use profile/preset[/round]');
  const [w, h, dpr, cpu] = profiles[profile];
  const order = (modes.indexOf(mode) + Number(round)) % 2 ? ['v3', 'v35'] : ['v35', 'v3'];
  for (const key of order) {
    const tag = [profile, mode, round, key].join('-');
    const output = join(dir, tag + '.json');
    if (
      await access(output).then(
        () => true,
        () => false,
      )
    )
      continue;
    console.log(new Date().toISOString(), tag);
    const log = run(process.execPath, ['tools/performance.mjs'], {
      env: {
        ...process.env,
        BENCH_ROOT: join(dir, key),
        BENCH_REPORT: output,
        BENCH_MOBILE: cpu > 1 ? '1' : '0',
        BENCH_WIDTH: w,
        BENCH_HEIGHT: h,
        BENCH_DPR: dpr,
        BENCH_CPU: cpu,
        BENCH_MODE: mode,
        STRESS_ROOM9: '0',
        RELIC: 'overload',
        MS_PER_ROOM: process.env.MS_PER_ROOM || '3000',
      },
    });
    await writeFile(join(dir, tag + '.log'), log);
    const data = JSON.parse(await readFile(output, 'utf8'));
    console.log(data.graphics, data.overall, 'GPU timings:', data.samples.filter((s) => s.gpu > 0).length);
  }
}
