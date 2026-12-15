// Runs in the playtest browser on the same 60 Hz simulation as a real run.
export async function checkCombat() {
  const a = window.__alterro;
  const { ENEMIES: E, SHOCK } = await import('/src/data/enemies.ts');
  const { CARDS, rollCards } = await import('/src/data/cards.ts');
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
  reset('nightmare');
  const pick = (id) => CARDS.find((c) => c.id === id);
  const grant = (id) => pick(id).apply(g.cardCtx);
  for (const id of ['burn', 'pierce', 'leech', 'rebirth']) {
    grant(id);
    const values = JSON.stringify(g.stats);
    grant(id);
    expect(
      !pick(id).available(g.cardCtx) && JSON.stringify(g.stats) === values && g.cardRanks[id] === 1,
      'Duplicate install ' + id,
    );
  }
  grant('split');
  grant('split');
  grant('split');
  expect(g.stats.multishot === 3 && !pick('split').available(g.cardCtx), 'Split cap');
  expect(g.revivesLeft === 2, 'Extra revive');
  g.loadRoom(3);
  grant('crit');
  g.over = true;
  g.resurrect();
  g.restartRoom();
  expect(!g.stats.critChance && !g.cardRanks.crit && g.revivesLeft === 1, 'Revive and ranks on retry');
  g.over = true;
  g.resurrect();
  g.restartRoom();
  expect(!g.revivesLeft && !pick('rebirth').available(g.cardCtx), 'Spent revive restored');
  reset();
  const total = CARDS.reduce((n, c) => n + c.cap, 0);
  for (let i = 0; i < total; i++) {
    const draft = rollCards(3, g.cardCtx, () => g.cardRng.next());
    const remaining = CARDS.filter((c) => c.available(g.cardCtx));
    expect(new Set(draft).size === Math.min(3, remaining.length), 'Not enough choices');
    expect(
      new Set(draft).size === draft.length && draft.every((c) => c.available(g.cardCtx)),
      'Unavailable card',
    );
    expect(
      new Set(draft.map((c) => c.group)).size === new Set(remaining.map((c) => c.group)).size,
      'Single role draft',
    );
    draft[0].apply(g.cardCtx);
  }
  expect(!rollCards(3, g.cardCtx, () => 0).length, 'Draft past caps');
  result.upgradeRanks = total;

  // Equal fractions of the same target must pay the same at every deck
  // depth, including lethal overkill. Elites pay more than light enemies.
  for (const room of [1, 14]) {
    reset();
    g.room = room;
    const little = spawn('crawler', 1, 0),
      big = spawn('bulwark', -1, 0);
    g.damageEnemy(little, little.maxHp / 2, 'player');
    expect(g.ultCharge === little.def.dread / 2, 'Fractional charge');
    g.damageEnemy(little, 9999, 'player');
    expect(g.ultCharge === little.def.dread, 'Overkill minted charge');
    g.damageEnemy(big, big.maxHp / 2, 'player');
    expect(
      g.ultCharge === little.def.dread + big.def.dread / 2 && big.def.dread > little.def.dread,
      'Threat reward',
    );
  }
  reset();
  grant('whetted');
  grant('whetted');
  g.ultCharge = g.ultChargeNeed;
  a.input.ultimatePressed = true;
  a.step(30);
  expect(g.overloadT > 0 && !g.ultCharge, 'No Overcharge');
  g.addDread(9999);
  expect(!g.ultCharge, 'Active module self-charged');
  a.step(Math.ceil(g.overloadT * 60 - 1e-6));
  expect(!g.ultActive, 'Overcharge still active');
  g.addDread(9999);
  a.step(600);
  expect(!g.ultReady && g.chargeFraction > 0.98, 'No recharge limit');
  a.step(6);
  expect(g.ultReady, 'Banked charge not released');
  result.charge = true;
  reset('nightmare');
  grant('guard');
  grant('guard');
  grant('adrenal');
  g.damagePlayer(50);
  expect(g.playerHp === 70, 'First guard');
  g.hurtCdT = 0;
  g.damagePlayer(50);
  expect(g.playerHp === 52, 'Second guard + emergency heal');
  g.hurtCdT = 0;
  g.damagePlayer(11);
  expect(g.playerHp === 41, 'Spent defenses reapplied');
  g.loadRoom(3);
  g.hurtCdT = 0;
  g.damagePlayer(10);
  expect(g.playerHp === 47, 'New room did not reset defenses');

  reset('hard');
  const artillery = spawn('bombardier', 0, 0);
  artillery.attackCd = 9;
  a.step(29);
  expect(!g.hazards.strikes.length, 'Premature stationary lock');
  a.step(1);
  expect(g.hazards.strikes[0]?.source === artillery, 'Bombardier did not punish half-second stop');
  a.step(145);
  expect(g.hazards.strikes.length && g.playerHp < 100, 'Bombardier did not repeat');

  // Film time advances normally. World time, cooldowns and actors slow together.
  reset();
  const dummy = spawn('husk', 0, 0);
  dummy.state = 'stun';
  dummy.stateT = 99;
  g.ultRunner.start('deadhand');
  a.step(44);
  const s = g.ultRunner;
  expect(s.a.phase === 'lock' && a.sfx.strikeLocked && s.a.marks.length === 1, 'No orbital lock');
  const t = dummy.stateT;
  a.step(61);
  expect(s.timeScale < 0.15 && t - dummy.stateT < 0.3 && !s.a.fired, 'World not slowed');
  const hold = s.a.t;
  key('Escape', true);
  key('Escape', false);
  a.step(60);
  expect(s.a.t === hold, 'Paused lock expired');
  key('Escape', true);
  key('Escape', false);
  a.step(53);
  expect(!s.a.fired && s.a.phase === 'lock', 'Early strike');
  a.step(7);
  expect(s.timeScale === 1 && !a.sfx.strikeLocked && s.a.fired === 1, 'Missile or audio failed to return');
  a.step(16);
  expect(!s.active && dummy.hp <= 0, 'Missing impact');
  for (const reason of ['death', 'restart']) {
    reset();
    spawn('husk', 0, 0);
    g.ultRunner.start('deadhand');
    a.step(70);
    expect(a.sfx.strikeLocked, 'No strike duck');
    if (reason === 'death') g.finish('death');
    else g.restartRoom();
    expect(
      !a.sfx.strikeLocked && g.ultRunner.timeScale === 1 && !document.querySelector('.strike-mark'),
      'Orphaned strike ' + reason,
    );
  }
  reset();
  g.ultRunner.start('deadhand');
  a.step(44);
  expect(!g.ultActive && !a.sfx.strikeLocked, 'Empty room lock');
  result.orbitalLock = true;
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
    const field = a.stage.effects.live.find((f) => f.duration === 0.48);
    expect(field?.object.geometry.drawRange.count > 600, 'Missed discharge on dodge');
    const revision = field.object.geometry.attributes.position.version;
    a.step(6);
    expect(field.object.geometry.attributes.position.version > revision, 'Stationary lightning');
    a.step(26);
    expect(!field.object.parent, 'Lightning not recycled');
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
  g.loadRoom(15, false);
  g.invulnT = 100;
  const pair = g.enemies.filter((e) => e.boss);
  const turns = [];
  let previous;
  for (let t = 0; t < 900; t++) {
    g.ai.update(1 / 60);
    const attacking = pair.filter((e) => e.boss.attack !== 'idle');
    expect(attacking.length <= 1, 'Overlapping boss attacks');
    const lead = attacking[0];
    if (lead && lead !== previous) {
      expect(lead === pair[turns.length % 2], 'Foreman attacked out of turn');
      turns.push(lead.boss.attack);
    }
    previous = lead;
  }
  expect(turns.length >= 4, 'Boss queue stalled');
  result.turns = turns;
  const waiting = pair.find((e) => e !== g.encounter.bossTurn);
  g.damageEnemy(waiting, waiting.hp, 'ult');
  expect(!g.over && g.encounter.bossTurn === g.boss, 'Lost turn on partner death');
  g.restartRoom();
  g.invulnT = 60;
  a.step(60);
  const retry = g.enemies.filter((e) => e.boss);
  expect(retry.length === 2 && g.encounter.bossTurn === retry[0], 'Boss retry');
  g.ultRunner.start('quiet-word');
  for (let i = 0; i < 180; i++) g.ultRunner.update(1 / 60);
  expect(
    retry.every((e) => e.state === 'stun' && Math.abs(e.hp / e.maxHp - 0.7) < 0.001),
    'Wave hit count',
  );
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
          Math.abs(
            before -
              e.hp -
              expected *
                g.stats.damage *
                (count === 1 ? 1 : count === 2 ? 0.7 : 1.56 / count) *
                (charged ? 0.4 : 1),
          ) < 1e-5,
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
        Math.abs(p.damage - g.stats.damage * 2 * 0.7 * 0.4) < 1e-5 &&
        p.ricochetLeft === 1 &&
        p.pierceLeft === 1 &&
        p.burnDps === 6 &&
        p.pierceObstacles,
    ),
    'Missing bolt upgrades',
  );
  expect(Math.abs(g.fireCd - 60 / (800 * 1.15)) < 0.00001, 'Rate upgrade ' + g.fireCd);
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
