/**
 * Browser playtest for the actual 60 Hz simulation. Run from the repo root
 * with Chrome installed or set CHROME_PATH to a Chromium executable.
 * node tools/balance.mjs --runs 3 --difficulty normal,hard,nightmare
 * node tools/balance.mjs --bots expert --trait twinbarrel --seed 41 --runs 2 --json
 * node tools/balance.mjs --rooms 1,2,3 --url http://127.0.0.1:5183
 * node tools/balance.mjs --difficulty nightmare --bots expert --retries 2
 *
 * node tools/balance.mjs --builds assault,defense,balanced,chaos,chain --bots expert --runs 3
 * --finale --builds balanced,assault,defense tests 13 picks and a full gauge against both bosses.
 * --mid --rooms 5,6 compares both rooms with the same six upgrades and empty gauge.
 * --late simulates a very lucky draft entering room 12 with a full gauge.
 * Campaigns keep all earned cards, HP, charge and any remaining resurrections.
 * --rooms instead measures isolated, unupgraded starts with no revive. Avoid
 * comparing those late rooms directly with progression in a campaign.
 * --retries allows extra attempts per Nightmare room, offsetting the reaction
 * tick on every retry. By default a terminal death ends the run on every mode.
 * --json prints one JSON record per run with all room attempts and net HP loss
 * on damage frames. Simulated combat seconds exclude exit walks.
 * Bots use state unavailable to human players. Results compare mechanics and
 * should not be read as player win rates.
 */
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '1' },
    retries: { type: 'string', default: '0' },
    seed: { type: 'string', default: '41' },
    difficulty: { type: 'string', default: 'normal' },
    bots: { type: 'string', default: 'still,reactive,expert' },
    builds: { type: 'string', default: 'balanced' },
    trait: { type: 'string', default: 'runandgun' },
    relic: { type: 'string', default: 'overload' },
    rooms: { type: 'string' },
    finale: { type: 'boolean' },
    mid: { type: 'boolean' },
    late: { type: 'boolean' },
    limit: { type: 'string', default: '150' },
    url: { type: 'string' },
    json: { type: 'boolean' },
    'no-revive': { type: 'boolean' },
  },
});

function list(name, allowed) {
  const options = values[name].split(',');
  for (const opt of options) if (!allowed.includes(opt)) throw Error('Unsupported ' + name + ' value ' + opt);
  return options;
}
function integer(name, value, min = 1, max = 0xffffffff) {
  if (!Number.isInteger(+value) || +value < min || +value > max) throw Error('Invalid ' + name + ' ' + value);
  return +value;
}

const modes = list('difficulty', ['normal', 'hard', 'nightmare']);
const bots = list('bots', ['still', 'reactive', 'expert']);
const builds = list('builds', ['assault', 'defense', 'balanced', 'chaos', 'chain']);
const traits = list('trait', ['runandgun', 'twinbarrel']);
const relics = list('relic', ['overload', 'deadhand']);
const starts = values.finale
  ? [15]
  : values.rooms
    ? values.rooms.split(',').map((r) => integer('room', r, 1, 15))
    : [null];
const runs = integer('runs', values.runs);
const seed = integer('seed', values.seed, 0);
const limit = integer('limit', values.limit);
const retries = integer('retries', values.retries, 0);

async function installBots() {
  const api = window.__alterro;
  api.stage.render = () => {}; // Crossing still uses the normal game loop, without a GPU draw.
  const { RAM, BOSS_RUSH, SHOCK } = await import('/src/data/enemies.ts');
  const { CARDS, LEVEL_DAMAGE } = await import('/src/data/cards.ts');
  const { FlowField } = await import('/src/game/flowfield.ts');
  const dirs = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  const keys = new Map([
    ['KeyW', [1, -1]],
    ['KeyS', [1, 1]],
    ['KeyA', [0, -1]],
    ['KeyD', [0, 1]],
  ]);
  const held = new Set();

  function steer(direction) {
    for (const [code, [axis, sign]] of keys) {
      const down = Math.sign(direction[axis]) === sign;
      if (down !== held.has(code)) {
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
        if (down) held.add(code);
        else held.delete(code);
      }
    }
  }

  function upgrade(g, bot, build = 'balanced') {
    const buttons = Array.from(document.querySelectorAll('.wheel-card'));
    const priority = {
      balanced: [
        'rebirth',
        'split',
        'leech',
        'ricochet',
        'sharpened',
        'litany',
        'pierce',
        'burn',
        'plate',
        'crit',
        'whetted',
        'guard',
        'adrenal',
        'sabatons',
        'opening',
        'finisher',
      ],
      assault: [
        'split',
        'litany',
        'sharpened',
        'crit',
        'ricochet',
        'pierce',
        'finisher',
        'opening',
        'burn',
        'whetted',
      ],
      defense: [
        'rebirth',
        'plate',
        'guard',
        'adrenal',
        'sabatons',
        'leech',
        'whetted',
        'burn',
        'opening',
        'finisher',
        'pierce',
        'ricochet',
        'crit',
        'sharpened',
        'litany',
        'split',
      ],
      chain: ['ricochet', 'pierce', 'burn', 'split', 'whetted', 'litany', 'crit', 'finisher', 'sharpened'],
      chaos: [],
    }[build];
    if (build === 'balanced' && g.playerHp < g.stats.maxHp * 0.52) priority.unshift('plate');
    const picks = buttons.map((button) => {
      const card = CARDS.find((c) => c.id === button.dataset.card);
      if (!card) throw Error('Unknown wheel card');
      const index = priority.indexOf(card.id);
      return { button, id: card.id, score: index === -1 ? 100 : index };
    });
    if (bot === 'expert' || build !== 'balanced') picks.sort((a, b) => a.score - b.score);
    else if (bot === 'reactive' && g.playerHp < 50)
      picks.sort((a, b) => Number(b.id === 'plate') - Number(a.id === 'plate'));
    picks[0].button.click();
    return picks[0].id;
  }

  const distance = (x, z, pos) => Math.hypot(x - pos.x, z - pos.z);
  function path(g, field, target) {
    // Use a separate planning grid, never touching the monsters' pathfinding.
    const { x, z } = g.playerPos;
    if (
      field.lastGoal !== target ||
      field.lastCount !== g.obstacles.length ||
      distance(field.x, field.z, target) > 0.4
    ) {
      field.setObstacles(g.obstacles, 0.57);
      field.compute(target.x, target.z);
      field.lastGoal = target;
      field.x = target.x;
      field.z = target.z;
      field.lastCount = g.obstacles.length;
    }
    const d = field.dirAt(x, z);
    if (d) return [d.x, d.z];
    // A boot wedged against cover can round into a blocked cell.
    if (distance(x, z, target) > 1) {
      for (const r of [0.4, 0.8, 1.2])
        for (const dir of dirs) {
          if (field.dirAt(x + r * dir[0], z + r * dir[1])) return dir;
        }
    }
    return [target.x - x, target.z - z];
  }

  // Score each direction by where it leads after acceleration. Ordinary
  // play reacts to proximity. Expert play checks telegraphs and predicts
  // relative motion, including incoming shots and locked charge directions.
  const exit = { x: 0, z: -14.4 };
  function move(g, bot, field, previous, clearedAt, idle) {
    const { x, z } = g.playerPos;
    const expert = bot === 'expert';
    const target = g.nearestVisibleEnemy(g.playerPos);
    // When two emplacements are behind different bulkheads, taking a detour
    // towards one makes the other appear nearer. Commit to one route until
    // contact instead of turning back at the midpoint on every decision.
    if (idle < 5 || !g.enemies.includes(field.pursuit)) field.pursuit = null;
    // Shielded posts remain navigation objectives before they can be targeted.
    const hunt = field.pursuit ?? g.nearestEnemy(g.playerPos) ?? g.enemies.find((e) => e.post?.shielded);
    if (hunt && !target && idle >= 5) field.pursuit = hunt;
    const orbs = g.rewards.orbs.map((o) => o.pos).sort((a, b) => distance(x, z, a) - distance(x, z, b));
    const seekHealth = expert && g.playerHp < g.stats.maxHp - 10 && orbs[0] && distance(x, z, orbs[0]) < 6;
    if (g.roomCleared) {
      const collecting = g.rewards.xpMotes.length || g.rewards.pendingLevelUps || g.rewards.ceremonyT > 0;
      if (expert && g.stats2.timeSec - clearedAt < 5 && g.playerHp < g.stats.maxHp - 10 && orbs[0])
        return path(g, field, orbs[0]);
      return collecting ? [0, 0] : path(g, field, exit);
    }
    if (bot === 'still' || (!hunt && !g.hazards.strikes.length)) return dirs[0];
    // If an offset pair keeps missing at long range, shorten the sightline.
    const regroup =
      (idle > 3 && (!target || distance(x, z, target.pos) > 5)) ||
      (g.stats.multishot % 2 === 0 && target && distance(x, z, target.pos) > 8);
    if (hunt && regroup && idle > 5 && !g.hazards.strikes.length) return path(g, field, hunt.pos);
    let goal;
    if (hunt) {
      if (seekHealth && !regroup) goal = path(g, field, orbs[0]);
      else if (regroup || !target) goal = path(g, field, hunt.pos);
    }
    const marks = g.hazards.strikes.filter((m) => expert || m.time < m.warning - 0.24);
    const incoming = g.shots.projectiles.filter(
      (p) => !p.fromPlayer && !p.targetEnemies && distance(x, z, p.pos) < 8,
    );
    const horizon = expert ? 0.54 : 0.49;
    const mobile = g.trait === 'runandgun' || g.overloadT > 0;
    let selected = dirs[0],
      best = -Infinity;
    for (const d of dirs) {
      const speed = g.stats.moveSpeed / (Math.hypot(...d) || 1);
      const moving = d !== dirs[0];
      const k = (1 - Math.exp(-(moving ? 9 : 13) * horizon)) / (moving ? 9 : 13);
      const dx = (horizon - k) * speed * d[0] + k * g.playerVel.x;
      const dz = (horizon - k) * speed * d[1] + k * g.playerVel.z;
      const tx = x + dx,
        tz = z + dz;
      let score = 0;
      if (goal) score += 5 * (goal[0] * dx + goal[1] * dz);
      if (previous === d) score += 0.7;
      if (!moving && target && !mobile && !regroup) score += 13;
      score -= Math.max(0, Math.abs(tx) - 10, Math.abs(tz) - 13) * 3;
      score -= Math.max(0, Math.abs(tx) - 11.4, Math.abs(tz) - 14.4) * 12;
      for (const o of g.obstacles) {
        const clearance = Math.min(distance(tx, tz, o), distance(x + dx * 0.5, z + dz * 0.5, o)) - o.r;
        if (clearance < 0.58) score -= 14 * (0.58 - clearance) + 3;
      }
      if (target) score -= Math.abs(distance(tx, tz, target.pos) - (mobile ? 5 : 6)) * 0.82;
      for (const e of g.enemies) {
        if (e.state === 'spawn') continue;
        const dist = distance(tx, tz, e.pos);
        const b = e.def.behavior;
        const radius = e.radius + (e.boss ? 4.5 : b === 'shocker' ? 5.8 : b === 'ranged' ? 3 : 2.4);
        score -= Math.max(0, radius - dist) * (b === 'turret' ? 1.5 : 5);
        if (!expert) continue;
        if (b === 'shocker' && e.state === 'windup' && dist < SHOCK.radius + 0.15)
          score -= 16 + 12 * (SHOCK.radius + 0.15 - dist);
        if (e.boss?.attack === 'slam-warn' && dist < 5) score -= 35;
        const charge = e.boss?.attack === 'charging' || e.boss?.attack === 'charge-warn';
        if (e.state === 'lunge' || e.state === 'windup' || charge) {
          const vector = charge ? e.boss.chargeDir : e.lungeDir;
          const vx = tx - e.pos.x,
            vz = tz - e.pos.z;
          const along = vx * vector.x + vz * vector.z;
          const across = Math.abs(vx * vector.z - vz * vector.x);
          const reach = charge
            ? BOSS_RUSH.speed * BOSS_RUSH.duration
            : b === 'charger'
              ? RAM.speed * RAM.duration
              : 2.7;
          if (along > 0 && along < reach && across < e.radius + 0.85) score -= 21;
        }
      }
      for (const m of marks) {
        const lookAhead = Math.min(1, m.time / horizon);
        const gap = distance(x + lookAhead * dx, z + lookAhead * dz, m.pos) - m.radius;
        score -= Math.max(0, (expert ? 0.52 : 0.18) - gap) * (expert ? 90 : 36);
      }
      for (const p of incoming) {
        const vx = p.vel.x * horizon - dx,
          vz = p.vel.z * horizon - dz;
        const rx = p.pos.x - x,
          rz = p.pos.z - z;
        const t = expert ? Math.min(1, Math.max(0, -(vx * rx + vz * rz) / (vx * vx + vz * vz || 1))) : 1;
        const clearance = Math.hypot(rx + t * vx, rz + t * vz) - p.hitRadius;
        score -= Math.max(0, (expert ? 0.65 : 0.9) - clearance) * (expert ? 72 : 8);
      }
      if (expert) {
        // Overlapping trail samples constitute one hazard, even at crossings.
        for (const f of g.burnZones) {
          if (f.hurtsPlayer && distance(tx, tz, f) < f.r + 0.6) {
            score -= 24;
            break;
          }
        }
        for (const p of g.destructibles)
          if (p.kind === 'barrel') score -= Math.max(0, 3.3 - distance(tx, tz, p.pos)) * 4;
      }
      if (score > best) {
        best = score;
        selected = d;
      }
    }
    return selected;
  }

  window.runBot = ({
    mode,
    bot,
    build,
    trait,
    relic,
    seed,
    start,
    limit,
    revive,
    retries,
    late,
    mid,
    finale,
  }) => {
    steer(dirs[0]);
    if (!api.beginRun(relic, trait, seed, mode)) throw Error('Missing loadout');
    const g = api.game;
    if (g.difficulty !== mode) throw Error('Game did not apply ' + mode);
    if (g.cheatFullUlt) throw Error('Cheats must be disabled');
    if (late || mid || finale) {
      // All comparison loadouts are installed through the real card rules.
      const draft = mid
        ? ['sharpened', 'litany', 'split', 'burn', 'crit', 'pierce']
        : finale && build === 'defense'
          ? [
              'plate',
              'plate',
              'guard',
              'guard',
              'adrenal',
              'adrenal',
              'sabatons',
              'sabatons',
              'leech',
              'sharpened',
              'litany',
              'split',
              'crit',
            ]
          : finale && build === 'balanced'
            ? [
                'plate',
                'sabatons',
                'crit',
                'litany',
                'adrenal',
                'split',
                'guard',
                'burn',
                'sharpened',
                'pierce',
                'whetted',
                'sharpened',
                'litany',
              ]
            : [
                'sharpened',
                'litany',
                'crit',
                'sharpened',
                'litany',
                'crit',
                'sharpened',
                'litany',
                'crit',
                'split',
                'split',
                'whetted',
                'whetted',
              ];
      for (const id of draft) {
        const c = CARDS.find((c) => c.id === id);
        if (!c.available(g.cardCtx)) throw Error('Invalid draft ' + id);
        g.level++;
        g.stats.damage += LEVEL_DAMAGE;
        g.xpNext = 10 + (g.level - 1) * 18;
        c.apply(g.cardCtx);
      }
      g.ultCharge = mid ? 0 : g.ultChargeNeed;
      g.loadRoom(mid || finale ? start : 12);
    } else if (start && start !== 1) g.loadRoom(start);
    // A 60 cm wall margin matches constrain() for the player's center.
    const navigation = new FlowField(22.8, 28.8, 0.4);
    const interval = bot === 'expert' ? 8 : 22;
    const rooms = [];
    let chargingSince = null;
    let attempt = 1;
    while (true) {
      let outcome = 'timeout';
      const room = g.room;
      navigation.lastGoal = null;
      navigation.pursuit = null;
      const before = { ...g.stats2 };
      const entry = g.playerHp;
      let frame = 0,
        hits = 0,
        damage = 0,
        revived = 0,
        overload = 0,
        idle = 0;
      let clearedAt = null,
        previous = dirs[0];
      const cards = [],
        recharge = [];
      if (attempt > 1) chargingSince = null;
      while (frame < limit * 60) {
        while (api.mode === 'upgrade') cards.push(upgrade(g, bot, build));
        if (g.over) {
          if (g.ending?.result === 'victory') {
            if (room !== 15 || g.boss) throw Error('Victory without defeating both sentinels');
            outcome = 'victory';
            break;
          }
          if (!revive || !g.revivesLeft) {
            outcome = 'death';
            break;
          }
          for (let t = 0; t < 100 && api.mode === 'active'; t++) api.step(1);
          const btn = document.querySelector('#res-btn');
          if (!btn) {
            outcome = 'death';
            break;
          }
          btn.click();
          revived++;
        }
        if (api.mode === 'crossing') {
          outcome = 'clear';
          break;
        }
        if (api.mode !== 'active') throw Error('Unexpected game mode ' + api.mode);
        if (g.roomCleared && clearedAt === null) {
          clearedAt = g.stats2.timeSec - before.timeSec;
          if (start) {
            outcome = 'clear';
            break;
          }
        }
        if ((frame + attempt - 1) % (g.roomCleared || idle > 5 ? 4 : interval) === 0) {
          previous = move(g, bot, navigation, previous, before.timeSec + (clearedAt ?? 0), idle);
          steer(previous);
          if (
            g.ultReady &&
            (!g.hazards.strikes.length || bot !== 'expert') &&
            !g.ultActive &&
            !g.roomCleared &&
            (g.boss || g.enemies.length >= 2 || idle > 4)
          ) {
            for (const type of ['keydown', 'keyup'])
              window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
          }
        }
        const hp = g.playerHp,
          time = g.stats2.timeSec,
          dealt = g.stats2.damageDealt,
          hurt = g.hurtCdT;
        const wasActive = g.ultActive;
        const worldStep = g.ultRunner.timeScale / 60;
        g.update(1 / 60);
        if (wasActive && !g.ultActive) chargingSince = g.stats2.timeSec;
        if (chargingSince !== null && g.ultReady) {
          recharge.push(+(g.stats2.timeSec - chargingSince).toFixed(2));
          chargingSince = null;
        }
        // Keep cosmetic pools, lighting and oil physics ticking, skip draws.
        g.stage.update(worldStep, g.playerPos.x, g.playerPos.z);
        g.particles.setCamera(g.stage.camera);
        g.particles.update(worldStep);
        g.gore.update(worldStep);
        if (g.hurtCdT > hurt) {
          hits++;
          damage += Math.max(0, hp - g.playerHp);
        }
        const dt = g.stats2.timeSec - time;
        if (!g.roomCleared && g.overloadT > 0) overload += dt;
        if (!g.enemies.length || g.stats2.damageDealt > dealt) idle = 0;
        else idle += dt;
        frame++;
      }
      rooms.push({
        room,
        attempt,
        outcome,
        ...(outcome === 'timeout'
          ? {
              left: g.enemies.map((e) => ({
                id: e.def.id,
                hp: e.hp,
                x: e.pos.x,
                z: e.pos.z,
                state: e.state,
              })),
              cleared: g.roomCleared,
              x: g.playerPos.x,
              z: g.playerPos.z,
            }
          : {}),
        entry: Math.round(entry),
        hp: Math.round(g.playerHp),
        hits,
        damage: Math.round(damage),
        revived,
        seconds: Math.round(clearedAt ?? g.stats2.timeSec - before.timeSec),
        kills: g.stats2.kills - before.kills,
        ults: g.stats2.ultUses - before.ultUses,
        overload: Math.round(overload),
        recharge,
        cards,
      });
      steer(dirs[0]);
      if (outcome === 'death' && mode === 'nightmare' && attempt <= retries) {
        for (let t = 0; t < 100 && api.mode === 'active'; t++) api.step(1);
        const retry = document.querySelector('#retry-btn');
        if (!retry) throw Error('Missing retry in room ' + room);
        retry.click();
        attempt++;
        continue;
      }
      if (outcome !== 'clear' || start) break;
      for (let t = 0; t < 90 && api.mode === 'crossing'; t++) api.step(1);
      if (g.room !== room + 1) throw Error('Transition stalled in room ' + room);
      attempt = 1;
    }
    return { seed, mode, bot, build, trait, relic, start, late, mid, finale, rooms };
  };
}

const server = values.url
  ? undefined
  : await createServer({
      server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
      logLevel: 'error',
    });
let browser;
try {
  await server?.listen();
  const url = values.url || server.resolvedUrls.local[0];
  const options = process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' };
  browser = await chromium.launch({ ...options, args: ['--enable-gpu', '--mute-audio'] });
  const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  p.on('pageerror', (err) => errors.push(err));
  // Disable HMR and wall-clock simulation. The harness owns every tick.
  await p.routeWebSocket('**/*', () => {});
  await p.addInitScript(() => {
    window.AudioContext = undefined;
    window.requestAnimationFrame = () => 0;
  });
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#begin-btn', { timeout: 45000, state: 'attached' });
  await p.evaluate(installBots);
  if (
    values.finale &&
    (values.mid ||
      values.rooms ||
      values.late ||
      builds.some((b) => !['balanced', 'assault', 'defense'].includes(b)))
  )
    throw Error('Use --finale alone with balanced, assault or defense');
  if (values.mid && (!values.rooms || values.late)) throw Error('Use --mid with --rooms, without --late');
  if (!values.json)
    console.log(
      values.finale
        ? 'Boss pair / 13 upgrades / full gauge'
        : values.mid
          ? 'Six upgrades / empty gauge'
          : starts[0]
            ? 'Isolated, base stats / no revive'
            : 'Campaigns with earned upgrades',
    );

  if (values.late && values.rooms) throw Error('Choose --late or --rooms');
  const choices = { mode: modes, bot: bots, trait: traits, relic: relics, build: builds, start: starts };
  const scenarios = Object.entries(choices).reduce(
    (cases, [name, options]) => cases.flatMap((c) => options.map((value) => ({ ...c, [name]: value }))),
    [{}],
  );
  for (const scenario of scenarios) {
    for (let i = 0; i < runs; i++) {
      const revive = !scenario.start && !values['no-revive'];
      const args = {
        ...scenario,
        late: !!values.late,
        mid: !!values.mid,
        finale: !!values.finale,
        seed: seed + i,
        limit,
        retries,
        revive,
      };
      const result = await p.evaluate((args) => window.runBot(args), args);
      if (errors.length) throw errors[0];
      if (values.json) {
        console.log(JSON.stringify(result));
        continue;
      }
      const { mode, bot, trait, relic, rooms } = result;
      const last = rooms.at(-1);
      const cards = rooms.flatMap((r) => r.cards).join(',') || 'none';
      const sum = (field) => rooms.reduce((total, room) => total + room[field], 0);
      console.log(
        `${mode} ${bot} ${trait} ${relic} ${result.build} seed ${result.seed}`,
        `room ${last.room} ${last.outcome} on try ${last.attempt} with ${last.hp} HP`,
        `| totals ${sum('seconds')}s, hits ${sum('hits')}, kills ${sum('kills')}, ults ${sum('ults')},`,
        `revives ${sum('revived')} | cards ${cards}`,
      );
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
