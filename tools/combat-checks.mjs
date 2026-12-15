// Runs in the playtest browser on the same 60 Hz simulation as a real run.
export async function checkCombat() {
  const a = window.__alterro;
  const { ENEMIES: E, SHOCK } = await import('/src/data/enemies.ts');
  const { CARDS } = await import('/src/data/cards.ts');
  const result = {};
  const expect = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const old = window.compiles;
  let g, shots;
  function reset(mode = 'normal', trait = 'runandgun') {
    a.beginRun('overload', trait, 724, mode);
    g = a.game;
    g.obstacles = [];
    g.solidObstacles = [];
    g.destructibles.length = 0;
    g.encounter.update = () => {};
    g.fireCd = 120;
    g.invulnT = g.hurtCdT = 0;
    g.playerPos.set(0, 0, 6);
    a.stage.snapCamera(6);
    shots = g.shots;
  }
  function spawn(id, x, z) {
    const e = g.spawnEnemy(E[id], x, z);
    e.state = 'chase';
    e.stateT = e.attackCd = 0;
    return e;
  }
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const round = (x) => +x.toFixed(3);
  reset();
  // Single globs retain the original timing, speed and aim at release.
  const single = spawn('spitter', 0, -1);
  a.step(1);
  expect(single.state === 'windup' && single.stateT === 0.55, 'Single timing');
  a.step(31);
  expect(!single.mesh.rig.charge?.visible && !shots.projectiles.length, 'Single charge');
  g.playerPos.x = 3;
  a.step(4);
  const ball = shots.projectiles[0];
  expect(
    shots.projectiles.length === 1 && Math.abs(ball.vel.length() - 6.98) < 1e-6 && ball.vel.x > 2,
    'Single speed/aim',
  );
  result.single = round(ball.vel.length());

  // 81 ticks from rest includes acceleration and the entire player radius.
  for (const mode of ['normal', 'hard', 'nightmare']) {
    reset(mode);
    const e = spawn('wretch', 0, 6);
    a.step(1);
    expect(e.state === 'windup', 'Missing channel');
    const before = e.pos.clone();
    g.damageEnemy(e, e.maxHp * 0.31, 'player', { dir: g.playerPos.clone().set(1, 0, 0), kbForce: 5.2 });
    key('KeyW', true);
    a.step(81);
    key('KeyW', false);
    expect(e.state === 'windup' && e.pos.distanceTo(before) < 0.001, 'Interrupted/drifting shock');
    const d = e.pos.distanceTo(g.playerPos);
    result[mode] = { distance: round(d), remaining: round(e.stateT) };
    expect(d > SHOCK.radius + 0.55 && e.stateT >= 1, 'Electrical escape margin ' + d + ' / ' + e.stateT);
    a.step(66);
    expect(g.playerHp === 100 && e.state === 'recover', 'Hit outside ring');
  }
  reset();
  const caster = spawn('wretch', 0, 6);
  a.step(1);
  g.damageEnemy(caster, caster.maxHp * 0.36, 'player');
  a.step(146);
  expect(g.playerHp < 100, 'Missed shock at center after hit');

  // Measure distance at the end of each committed charge, before steering resumes.
  for (const [id, dist] of [
    ['ram', 11.9],
    ['foreman', 13.9],
  ]) {
    reset();
    g.playerPos.z = 8;
    const r = spawn(id, 0, 8 - dist);
    if (r.boss) r.boss.cooldown = 0;
    a.step(1);
    expect(r.boss ? r.boss.attack === 'charge-warn' : r.state === 'windup', id + ' failed to commit');
    const start = r.pos.z;
    if (!r.boss) {
      expect(r.hp >= 110, 'Ram HP');
      g.damageEnemy(r, 10.4, 'player', { dir: g.playerPos.clone().set(0, 0, -1) });
    }
    a.step(r.boss ? 138 : 132);
    const travel = r.pos.z - start;
    result[id] = { hp: r.maxHp, travel: round(travel), hit: 100 - g.playerHp };
    expect(
      Math.abs(travel - (r.boss ? 14.4 : 12.74)) < 0.01 && g.playerHp < 100,
      'Charge reach ' + id + ' ' + travel,
    );
  }
  reset();
  const ram = spawn('ram', 0, -5);
  g.fireCd = 0;
  a.step(122);
  expect(ram.hp > 0 && g.playerHp < 100, 'Ram could not reach player under fire');
  result.ram.survivedWith = round(ram.hp);
  reset();
  // Blocks in flight, permits direct damage, expires on tick 780.
  const mortar = spawn('polyp', 0, 3);
  mortar.attackCd = 90;
  const spitter = spawn('spitter', 0, 3.8);
  spitter.state = 'stun';
  spitter.stateT = 90;
  g.ultRunner.start('overload');
  expect(g.overloadT === 13 && g.ultDef.name === 'Overcharge', 'Ultimate name or duration');
  shots.fireBile(spitter, g.playerPos);
  shots.fireMortar(mortar, g.playerPos);
  a.step(40);
  expect(
    g.playerHp === 100 && !shots.projectiles.length && g.hurtCdT === 0,
    'Shield ' + g.playerHp + ' hp, ' + shots.projectiles.length + ' survivors',
  );
  g.damagePlayer(7);
  expect(g.playerHp === 93, 'Unexpected universal immunity');
  a.step(739);
  expect(g.overloadT > 0 && g.overloadT < 0.018, 'Shield duration ' + g.overloadT);
  a.step(1);
  expect(!g.overloadT, 'Shield did not expire');
  shots.fireMortar(mortar, g.playerPos);
  a.step(48);
  expect(g.playerHp < 93, 'Projectile still blocked after expiration');
  result.shield = true;

  // A crawler is our smallest target. Check real impacts, both traits,
  // both firing modes, odd and even stacks, with no critical hits.
  result.volleyHits = 0;
  for (const trait of ['runandgun', 'twinbarrel']) {
    for (const count of [2, 3, 4, 6]) {
      reset('normal', trait);
      g.stats.multishot = count;
      g.stats.critChance = 0;
      const e = spawn('crawler', 0, count === 2 ? -6 : 0);
      e.hp = e.maxHp = 10000;
      e.state = 'stun';
      e.stateT = 60;
      for (const charged of [false, true]) {
        if (charged) g.ultRunner.start('overload');
        const before = e.hp;
        const expected = count * (trait === 'twinbarrel' ? 2 : 1);
        shots.fireVolley(e);
        expect(shots.projectiles.length === expected, 'Volley count');
        for (let i = 0; i < 44; i++) shots.update(1 / 60);
        expect(
          Math.abs(before - e.hp - expected * g.stats.damage) < 1e-5,
          'Split missed the centre ' + [trait, count, charged],
        );
        result.volleyHits += expected;
      }
    }
  }

  // Two parallel pairs should carry their modifiers into secondary impacts.
  reset('normal', 'twinbarrel');
  for (const id of ['split', 'burn', 'ricochet', 'pierce', 'sharpened', 'litany', 'leech'])
    CARDS.find((c) => c.id === id).apply(g.cardCtx);
  g.stats.critChance = 1;
  g.playerHp = 40;
  const enemies = [
    [0, 4],
    [0, 2],
    [2, 2],
  ].map(([x, z]) => {
    const e = spawn('husk', x, z);
    e.state = 'stun';
    e.stateT = 5;
    e.hp = e.maxHp = 1e5;
    return e;
  });
  g.ultRunner.start('overload');
  g.fireCd = 1 / 60;
  a.step(1);
  expect(shots.projectiles.length === 4, 'Twin multishot');
  expect(
    shots.projectiles.every(
      (p) =>
        p.damage === g.stats.damage * 2 &&
        p.ricochetLeft === 1 &&
        p.pierceLeft === 1 &&
        p.burnDps === 6 &&
        p.pierceObstacles,
    ),
    'Missing bolt upgrades',
  );
  expect(Math.abs(g.fireCd - 1 / 16) < 0.00001, 'Rate upgrade ' + g.fireCd);
  g.fireCd = 90;
  a.step(30);
  result.upgrades = enemies.map((e) => round(e.maxHp - e.hp));
  expect(
    enemies.every((e) => e.burnT > 0) && g.playerHp > 40,
    'Pierce, ricochet, leech or burn ' + result.upgrades,
  );

  for (const kind of ['fly', 'early', 'cap', 'restart']) {
    reset('hard');
    const rewards = g.rewards;
    g.playerHp = kind === 'cap' ? 99 : 40;
    const heal = Math.round(15 * g.rules.healing);
    const drop = spawn('husk', -7, -3);
    g.encounter.remaining = g.encounter.entrance = 0;
    g.rng.chance = () => true;
    g.damageEnemy(drop, drop.hp, 'ult', { vaporize: true });
    expect(g.roomCleared && rewards.orbs.length === 1, 'Health drop ' + kind);
    if (kind === 'restart') {
      g.restartRoom();
      expect(g.playerHp === 100 && !rewards.orbs.length, 'Retry state');
      continue;
    }
    if (kind === 'early') g.loadRoom(2);
    else {
      a.step(30);
      expect(!rewards.orbs[0].flying, 'Premature pickup');
      a.step(30);
      expect(rewards.orbs[0].flying && rewards.xpMotes[0].flying, 'Pickup timing');
      a.step(100);
      expect(!rewards.xpMotes.length, 'Unclaimed XP');
    }
    expect(
      !rewards.orbs.length && g.playerHp === (kind === 'cap' ? 100 : 40 + heal),
      'Health pickup ' + kind + ' ' + g.playerHp,
    );
  }
  result.health = true;
  expect(window.compiles === old, 'Unexpected shader compilation');
  return result;
}
