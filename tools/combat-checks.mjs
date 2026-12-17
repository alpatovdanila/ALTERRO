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
  for (const id of ['burn', 'pierce', 'leech', 'rebirth', 'guard']) {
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
  expect(g.ultChargeNeed === 950, 'Overcharge cost');
  const target = spawn('husk', 0, 0);
  target.state = 'stun';
  target.stateT = 99;
  target.hp = target.maxHp = 1e5;
  g.fireCd = 0;
  a.input.ultimatePressed = true;
  a.step(1);
  expect(
    g.overloadShield && g.actors.overloadGlow.visible && !shots.projectiles.length,
    'Late activation shield',
  );
  shots.fireMortar(target, g.playerPos);
  shots.projectiles[0].pos.z = g.playerPos.z - 1.12;
  a.step(1);
  expect(g.shieldHitT > 0 && !shots.projectiles.length, 'No interception during startup');
  a.step(28);
  expect(g.ultRunner.timeScale < 0.14 && g.worldTime < 0.18 && !a.sfx.strikeLocked, 'No activation slowdown');
  a.step(29);
  expect(!shots.projectiles.length && !g.overloadT && g.ultWindupT > 0, 'Early gunfire');
  a.step(1);
  expect(g.ultRunner.timeScale === 1 && g.overloadT > 12.97 && !g.ultCharge, 'No Overcharge');
  g.addDread(9999);
  expect(!g.ultCharge, 'Active module self-charged');
  a.step(1);
  expect(shots.projectiles.length === 1 && shots.projectiles[0].duringUltimate, 'First boosted shot delayed');
  g.fireCd = 90;
  a.step(Math.ceil(g.overloadT * 60 - 1e-6));
  expect(!g.ultActive, 'Overcharge still active');
  g.addDread(9999);
  a.step(774);
  expect(!g.ultReady && g.chargeFraction > 0.99, 'No recharge limit');
  a.step(1);
  expect(g.ultReady, 'Banked charge not released');
  result.charge = true;
  reset();
  g.ultRunner.start('overload');
  const firstWave = spawn('husk', 0, 0);
  g.damageEnemy(firstWave, firstWave.hp, 'player');
  expect(!g.roomCleared && g.overloadT > 0 && !g.ultCharge, 'Lost shield or gained charge between waves');
  g.encounter.remaining = g.encounter.entrance = 0;
  const lastWave = spawn('husk', 0, 0);
  g.damageEnemy(lastWave, lastWave.hp, 'player');
  expect(g.roomCleared && !g.overloadT && !g.ultActive, 'Overcharge survived room clear');
  g.addDread(9999);
  a.input.ultimatePressed = true;
  a.step(30);
  expect(!g.ultWindupT && !g.ultActive, 'Overcharge started in an empty room');

  // A bolt fired under either ultimate may land after the timer expires.
  for (const ult of ['overload', 'deadhand']) {
    reset();
    g.ultRunner.start(ult);
    const target = spawn('husk', 0, 0);
    target.state = 'stun';
    target.stateT = 20;
    target.hp = 1;
    shots.fireVolley(target);
    g.ultRunner.abort();
    g.endOverload();
    a.step(36);
    expect(target.hp <= 0 && g.ultCharge === 0, 'Late hit self-charged ' + ult);
    const regular = spawn('husk', 0, 0);
    regular.state = 'stun';
    regular.stateT = 20;
    shots.fireVolley(regular);
    a.step(36);
    expect(g.ultCharge > 0, 'Recycled projectile still blocked charge');
  }
  for (const mode of ['normal', 'hard', 'nightmare']) {
    reset(mode);
    grant('leech');
    const foe = spawn('bulwark', 0, 0);
    foe.hp = foe.maxHp = 100;
    g.playerHp = 40;
    g.damageEnemy(foe, 10, 'enemy');
    g.damageEnemy(foe, 10, 'ult');
    expect(g.playerHp === 40, 'Non-weapon healing');
    g.damageEnemy(foe, 1000, 'player');
    expect(Math.abs(g.playerHp - 42.4) < 1e-6, 'Regenerator counted overkill or difficulty ' + mode);
  }
  reset('hard');
  grant('opening');
  grant('finisher');
  const armored = spawn('bulwark', 0, 0);
  armored.maxHp = 100;
  for (const [hp, damage] of [[71, 12.5], [70, 10], [30, 10], [29, 14]]) {
    for (const source of ['player', 'ult', 'enemy']) {
      armored.hp = hp;
      g.damageEnemy(armored, 10, source);
      expect(armored.hp === hp - (source === 'enemy' ? 10 : damage), 'Health band ' + hp + ' ' + source);
    }
  }
  result.healthBands = true;

  reset('nightmare');
  grant('guard');
  grant('adrenal');
  const cooldownTarget = spawn('bulwark', -8, -4);
  cooldownTarget.state = 'stun';
  cooldownTarget.stateT = 90;
  a.step(1);
  expect(g.actors.shieldMesh.visible && g.guardReady, 'Missing dampener');
  g.damagePlayer(999);
  expect(g.playerHp === 100 && !g.guardReady && !g.ultCharge && !g.over, 'Guard failed on lethal hit');
  a.step(13 * 60);
  expect(!g.actors.shieldMesh.visible, 'Early shield');
  g.damagePlayer(50);
  expect(g.playerHp === 50 && !g.injectorCooldown, 'Injector triggered at exactly half health');
  a.step(60);
  g.damagePlayer(1);
  expect(g.playerHp === 61 && g.injectorCooldown === 30, 'Damage did not reset guard or trigger injector');
  a.step(14 * 60 - 1);
  expect(!g.guardReady, 'Interrupted charge finished early');
  a.step(1);
  expect(g.guardReady && g.actors.shieldMesh.visible, 'Shield did not recharge after 14 seconds');
  g.damagePlayer(20);
  expect(g.playerHp === 61, 'Recharged shield leaked damage');
  a.step(60);
  g.damagePlayer(20);
  expect(g.playerHp === 41, 'Injector bypassed 30s cooldown');
  a.step(15 * 60);
  expect(g.guardReady && g.injectorCooldown < 1e-8, 'Cooldown did not elapse');
  g.damagePlayer(1);
  a.step(30);
  g.damagePlayer(1);
  expect(g.playerHp === 40, 'Injector fired while already below half');
  grant('adrenal');
  g.playerHp = 55;
  a.step(30);
  g.damagePlayer(10);
  expect(g.playerHp === 69, 'Rank two injector');
  g.loadRoom(3);
  expect(g.guardReady && !g.injectorCooldown, 'New room did not reset defenses');
  result.longFightDefense = true;
  reset('hard', 'twinbarrel');
  const pursuit = spawn('bulwark', 0, 1);
  pursuit.state = 'stun';
  pursuit.stateT = 20;
  g.fireCd = 0;
  key('KeyD', true);
  a.step(10);
  key('KeyD', false);
  a.step(3);
  expect(!shots.count, 'Twin barrels fired without settling');
  a.step(1);
  expect(shots.count === 2, 'Twin barrels did not resume');
  result.plantTicks = 4;
  let tris = 0;
  g.actors.playerMesh.root.traverse((m) => {
    if (m.isMesh) tris += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
  });
  expect(tris <= 15000 && tris > 0, 'Marine triangle budget with twin pods and both shields: ' + tris);
  result.marineTriangles = tris;
  reset('hard');
  const artillery = spawn('bombardier', 0, 0);
  artillery.attackCd = 9;
  a.step(29);
  expect(!g.hazards.strikes.length, 'Premature stationary lock');
  a.step(1);
  expect(g.hazards.strikes[0]?.source === artillery, 'Bombardier did not punish half-second stop');
  a.step(145);
  expect(g.hazards.strikes.length && g.playerHp < 100, 'Bombardier did not repeat');

  reset('hard');
  g.encounter.remaining = g.encounter.entrance = 0;
  const launcher = spawn('bombardier', 0, -1);
  g.hazards.arm(launcher, g.playerPos);
  a.step(33);
  const shell = g.hazards.strikes[0];
  const origin = shell.origin.clone();
  expect(shell.time < shell.flight, 'No launch');
  g.damageEnemy(launcher, launcher.hp, 'player');
  launcher.pos.x = 9;
  a.step(1);
  expect(g.roomCleared && !g.canExit && shell.origin.equals(origin), 'Unresolved shell lost its origin');
  expect(g.actors.warnings.spore.visible && g.actors.warnings.count === 1, 'Missing airborne warning');
  a.step(48);
  expect(g.playerHp === 100 && g.hazards.strikes[0] === shell, 'Shell landed too early');
  a.step(1);
  expect(
    !g.hazards.strikes.length && g.canExit && g.playerHp === 100 - g.rules.artilleryDamage,
    'Missing impact',
  );
  a.step(40);
  expect(g.playerHp === 100 - g.rules.artilleryDamage && !g.actors.warnings.spore.visible, 'Repeated impact');
  result.airborneStrike = true;

  expect(!g.burnZones.length, 'Regular mortar started a fire');
  reset('hard');
  g.encounter.remaining = g.encounter.entrance = 0;
  const fireBomber = spawn('incendiary', 0, -2);
  g.hazards.arm(fireBomber, g.playerPos);
  a.step(33);
  expect(g.actors.warnings.marks[0].material.uniforms.incendiary.value, 'No incendiary marking');
  g.damageEnemy(fireBomber, fireBomber.hp, 'player');
  g.playerPos.x = g.rules.radius + 0.02;
  a.step(50);
  const patch = g.burnZones[0];
  expect(
    g.playerHp === 100 &&
      patch?.hurtsPlayer &&
      patch.incendiary &&
      patch.t > 3.95 &&
      patch.x === 0 &&
      patch.z === 6 &&
      patch.r === g.rules.radius,
    'Missing incendiary patch, or hit outside the marked radius',
  );
  g.playerPos.x = 0;
  a.step(1);
  expect(g.playerHp === 94, 'Patch did not burn on re-entry');
  const heat = patch.t;
  key('Escape', true);
  key('Escape', false);
  a.step(60);
  expect(patch.t === heat, 'Fire advanced during pause');
  key('Escape', true);
  key('Escape', false);
  g.playerPos.x = 3;
  a.step(240);
  g.playerPos.x = 0;
  a.step(1);
  expect(!g.burnZones.length && g.playerHp === 94, 'Fire or damage persisted after expiration');
  result.incendiary = true;

  // A ram leaves a narrow strip where it has already passed. Kill it
  // mid-run and cross the surviving wake from the safe side.
  reset('hard');
  const tracer = spawn('fireRam', 0, -5);
  a.step(1);
  g.playerPos.x = 2;
  a.step(53);
  expect(g.actors.warnings.marks[0].material.uniforms.incendiary.value, 'Missing fire lane warning');
  expect(tracer.state === 'windup' && !g.burnZones.length, 'Windup set the lane on fire');
  a.step(44);
  const trail = g.burnZones.filter((z) => z.ramFlame);
  expect(
    trail.length >= 12 && trail.length <= 16 && g.playerHp === 100,
    'Missing ram wake or hit after sidestep',
  );
  expect(
    trail.every(
      (z, i) =>
        Math.abs(z.x) < 0.001 &&
        z.z >= -5 &&
        z.z < tracer.pos.z &&
        (!i || (z.z - trail[i - 1].z < z.r * 1.1 && z.t > trail[i - 1].t)),
    ),
    'Trail gap, overshoot or wrong fade order',
  );
  expect(tracer.hp === tracer.maxHp && !tracer.burnT, 'Ram ignited itself');
  const tail = trail[0],
    head = trail.at(-1),
    spot = trail[5];
  g.damageEnemy(tracer, tracer.hp, 'player');
  g.playerPos.set(spot.r + 0.01, 0, spot.z);
  a.step(1);
  expect(
    g.playerHp === 100 && g.burnZones.length === trail.length,
    'Fire outside wake or disappeared on kill',
  );
  g.playerPos.x = 0;
  a.step(4);
  expect(g.playerHp === 94, 'Overlapping fuel stacked or did not burn');
  g.playerPos.x = 2;
  a.step(Math.ceil(tail.t * 60) + 1);
  expect(!g.burnZones.includes(tail) && g.burnZones.includes(head), 'Trail failed to cool tail first');
  a.step(60);
  expect(g.burnZones.length === 0 && g.playerHp === 94, 'Ram fire persisted');
  reset();
  g.obstacles = [{ x: 0, z: 0, r: 0.9 }];
  const blocked = spawn('fireRam', 0, -5);
  a.step(85);
  expect(
    blocked.state === 'stun' && g.burnZones.length > 0 && g.burnZones.every((z) => z.z + z.r <= -0.9),
    'Ram ignited cover or its far side',
  );
  g.restartRoom();
  expect(!g.burnZones.length, 'Wake leaked into retry');
  result.ramTrail = trail.length;
  for (const mode of ['normal', 'hard', 'nightmare']) {
    reset(mode);
    g.loadRoom(6, false);
    expect(!g.enemies.some((e) => e.def.fireTrail), 'Early fire ram');
    g.loadRoom(14, false);
    const mix = () => g.enemies.filter((e) => e.def.behavior === 'charger').map((e) => e.def.id);
    expect(
      mix().filter((id) => id === 'fireRam').length === 1 && mix().filter((id) => id === 'ram').length >= 2,
      'Missing ram mix on ' + mode,
    );
    g.restartRoom();
    expect(mix()[1] === 'fireRam', 'Variant order changed on retry');
    g.encounter.spawnWave(true);
    expect(mix().filter((id) => id === 'fireRam').length === 1, 'Simultaneous fire rams');
  }

  // An individual machine reaching half health combines its normal move with
  // a fixed strike. Its partner keeps circling, even after the initial slam.
  function foundry(mode) {
    reset(mode);
    g.loadRoom(15, false);
    g.fireCd = g.invulnT = 90;
    g.playerPos.set(0, 0, 4);
    for (const e of g.enemies) {
      e.state = e.boss ? 'chase' : 'stun';
      e.stateT = 99;
    }
    return g.enemies.filter((e) => e.boss);
  }
  for (const mode of ['normal', 'hard', 'nightmare']) {
    const [lead, partner] = foundry(mode);
    lead.pos.set(0, 0, -6);
    lead.boss.cooldown = 0;
    lead.hp = lead.maxHp / 2;
    a.step(1);
    const mark = g.hazards.strikes[0];
    expect(
      mark?.source === lead &&
        mark.damage > 0 &&
        !mark.fireSeconds &&
        lead.boss.attack === 'charge-warn' &&
        !partner.boss.phase2 &&
        partner.boss.attack === 'idle',
      'Phase two rush or partner turn ' + mode,
    );
    a.step(46);
    expect(lead.boss.attack === 'charging' && mark.origin.z < lead.pos.z, 'Shell followed charging boss');
    a.step(54);
    expect(
      !g.hazards.strikes.length && partner.boss.attack === 'idle',
      'Rush shell stalled or turn overlapped',
    );
  }
  const [partner, close] = foundry('hard');
  g.encounter.bossTurn = close;
  close.pos.set(0, 0, 1.3);
  close.boss.cooldown = 0;
  close.hp = close.maxHp * 0.42;
  a.step(1);
  expect(
    close.boss.attack === 'slam-warn' &&
      g.hazards.strikes[0]?.source === close &&
      partner.boss.attack === 'idle',
    'Second boss did not combine slam and artillery',
  );
  a.step(50);
  expect(close.boss.attack === 'idle' && g.hazards.strikes.length === 1, 'Slam canceled airborne strike');
  a.step(35);
  expect(!g.hazards.strikes.length && g.encounter.bossTurn === partner, 'Lost boss turn');
  result.escorts = [];
  for (const wave of [0, 1]) {
    foundry('hard');
    g.playerPos.set(0, 0, 0);
    const before = g.enemies.length;
    g.ai.spawnBossAdds(wave);
    const group = g.enemies.slice(before);
    const ids = group.map((e) => e.def.id);
    expect(
      before === 6 &&
        group.length === 7 + wave &&
        ids.includes('ram') &&
        ids.includes('wretch') &&
        ids.filter((id) => id === 'spitter').length === 2 &&
        ids.includes('bulwark') === !!wave,
      'Weak boss reinforcements ' + ids,
    );
    for (const e of group) {
      expect(
        e.pos.distanceTo(g.playerPos) >= 6.29 &&
          g.enemies.every(
            (other) => other === e || e.pos.distanceTo(other.pos) >= e.radius + other.radius + 1.14,
          ),
        'Overlapping reinforcements',
      );
    }
    result.escorts.push(group.length);
  }

  // Perimeter indicators are only for out-of-view shooters.
  reset('hard');
  g.ai.update = () => {};
  const ranged = ['spitter', 'polyp', 'bombardier', 'incendiary', 'wretch'].map((id, i) =>
    spawn(id, i / 10, -14),
  );
  spawn('husk', 1, -14);
  a.step(3);
  const contacts = () => [...document.querySelectorAll('#radar>div:not([hidden])')];
  expect(!document.getElementById('bombardier'), 'Legacy artillery label');
  expect(
    contacts()
      .map((d) => d.dataset.type)
      .sort()
      .join() === 'artillery,incendiary,ranged,shocker,turret',
    'Radar types',
  );
  const xs = contacts()
    .map((d) => d.getBoundingClientRect().x)
    .sort((a, b) => a - b);
  expect(
    xs.every((x, i) => !i || x > xs[i - 1] + 16),
    'Overlapping bearings',
  );
  ranged[0].pos.copy(g.playerPos);
  g.damageEnemy(ranged[1], ranged[1].hp, 'player');
  a.step(2);
  expect(contacts().length === 3, 'Stale or visible radar markers');
  result.radar = true;

  reset('hard');
  const firstBoss = spawn('foreman', 0, 0),
    otherBoss = spawn('foreman', 0, 0.1);
  g.ultRunner.strikeImpact({ e: firstBoss, pos: firstBoss.pos.clone(), el: document.createElement('div') });
  expect(
    Math.abs(firstBoss.hp - firstBoss.maxHp * 0.7) < 1e-5 && otherBoss.hp === otherBoss.maxHp,
    'Adjacent bosses took duplicate salvo hits',
  );

  // Film time advances normally. World time, cooldowns and actors slow together.
  reset();
  const dummy = spawn('husk', 0, 0);
  dummy.state = 'stun';
  dummy.stateT = 99;
  g.ultRunner.start('deadhand');
  a.step(1);
  const salvo = g.stage.salvo;
  const launch = salvo.origins[0].clone();
  const vent = g.actors.playerMesh.launchPoint(-1, launch.clone());
  expect(
    salvo.shells.count === 1 && launch.distanceTo(vent) < 1e-5 && launch.y > 1.3,
    'Missile did not launch from backpack',
  );
  const y = salvo.shells.instanceMatrix.array[13];
  salvo.sample(1 / 120);
  expect(
    salvo.shells.instanceMatrix.array[13] < y && salvo.shells.instanceMatrix.array[13] > launch.y,
    'No subframe missile motion',
  );
  g.playerPos.x += 1;
  a.step(11);
  expect(
    salvo.shells.instanceMatrix.array[13] > y + 5 && salvo.origins[0].equals(launch),
    'Launch followed marine or did not rise',
  );
  a.step(30); // 0.7 s launch, then 45 real-time ticks from marking to inbound fire.
  expect(!salvo.shells.visible && !salvo.plumes.visible, 'Stale rocket trail');
  const s = g.ultRunner;
  expect(s.a.phase === 'lock' && a.sfx.strikeLocked && s.a.marks.length === 1, 'No missile lock');
  const t = dummy.stateT;
  a.step(22);
  expect(
    s.timeScale < 0.15 && t - dummy.stateT < 0.2 && a.sfx.strikeLocked && !s.a.fired,
    'World not slowed',
  );
  const hold = s.a.t;
  key('Escape', true);
  key('Escape', false);
  a.step(60);
  expect(s.a.t === hold, 'Paused lock expired');
  key('Escape', true);
  key('Escape', false);
  a.step(22);
  expect(!s.a.fired && s.a.phase === 'lock', 'Early strike');
  a.step(1);
  expect(s.timeScale === 1 && !a.sfx.strikeLocked && s.a.fired === 1, 'Missile or audio failed to return');
  a.step(16);
  expect(!s.active && dummy.hp <= 0, 'Missing impact');
  reset();
  for (let i = 0; i < 5; ++i) spawn('husk', i - 2, 0);
  g.ultRunner.start('deadhand');
  a.step(10);
  expect(
    salvo.shells.count >= 2 && salvo.origins[0].distanceTo(salvo.origins[1]) > 0.3,
    'No alternating pack launches',
  );
  g.restartRoom();
  expect(!salvo.shells.visible && !salvo.plumes.visible, 'Orphaned launch on retry');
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
  result.missileSalvo = true;

  // Collect two levels in one stream. Even at an open exit there must be
  // one ceremony, followed by two consecutive choices on a frozen clock.
  reset();
  let ceremonies = 0;
  const damage = g.stats.damage;
  const announce = g.events.onCeremony;
  g.events.onCeremony = () => {
    ceremonies++;
    announce();
  };
  g.roomCleared = true;
  for (const xp of [g.xpNext, 28]) g.rewards.drop({ def: { xp }, pos: g.playerPos });
  g.rewards.collect();
  a.step(66);
  expect(g.level === 3 && g.stats.damage === damage + 2, 'Lost a level in the pickup stream');
  g.playerPos.set(0, 0, -14.31);
  a.step(79);
  expect(a.mode === 'upgrade' && g.paused && ceremonies === 1, 'Expected one promotion');
  const choice = () => document.querySelector('.wheel .kicker')?.textContent;
  const ranks = () => Object.values(g.cardRanks).reduce((a, b) => a + b, 0);
  const time = g.worldTime;
  expect(choice().includes('1 из 2'), 'Missing first choice');
  const first = document.querySelector('.wheel-card');
  for (const card of document.querySelectorAll('.wheel-card')) {
    const flip = card.querySelector('.card-flip');
    expect(
      flip.querySelector('.card-back .crest') && flip.querySelector('.card-back svg + svg'),
      'Missing card logo',
    );
    expect(getComputedStyle(flip).transformStyle === 'preserve-3d', 'Flattened flip');
    expect(
      getComputedStyle(flip.querySelector('.card-face')).backfaceVisibility === 'hidden',
      'Mirrored text',
    );
  }
  first.click();
  first.click(); // a stale handler cannot grant another rank
  expect(a.mode === 'upgrade' && g.paused && choice().includes('2 из 2') && ranks() === 1, 'Split draft');
  a.step(30);
  expect(g.worldTime === time && ceremonies === 1, 'Game resumed between choices');
  key('Digit2', true);
  key('Digit2', false);
  expect(a.mode === 'active' && !g.paused && ranks() === 2, 'Second choice did not apply');
  g.playerPos.set(0, 0, 6);
  a.step(90);
  expect(ceremonies === 1 && !g.rewards.pendingLevelUps, 'Repeated promotion');
  result.doubleLevel = { ceremonies, choices: ranks() };
  reset();
  g.roomCleared = true;
  for (const [z, xp] of [
    [5, 2],
    [4, 2],
    [2, 2],
    [-7, 14],
    [-10, 20],
  ])
    g.rewards.drop({ def: { xp }, pos: g.playerPos.clone().setZ(z) });
  g.rewards.collect();
  expect(!g.canExit, 'Draft bypassed at airlock');
  for (let i = 0; i < 80 && a.mode === 'active'; i++) a.step(1);
  expect(
    a.mode === 'upgrade' && g.rewards.xpMotes.length === 2 && choice().includes('1 из 2'),
    'Late pickup draft',
  );
  expect(g.level === 3 && g.xp === 0, 'Tail missing at selection');
  for (let i = 0; i < 2; i++) document.querySelector('.wheel-card').click();
  a.step(150);
  expect(
    a.mode === 'active' && g.level === 3 && !g.xp && g.canExit && !g.rewards.xpMotes.length,
    'Duplicate tail XP',
  );
  result.midFlightDraft = true;

  // Check real projectile contacts, including a lethal hit from a different angle.
  reset();
  for (const [x, z, lethal] of [
    [-4, 3, false],
    [0, -1, false],
    [4, -2, true],
  ]) {
    g.gore.clear();
    const enemy = spawn('husk', 0, 0);
    const vel = g.playerPos.clone().set(x, 0, z);
    shots.impact(
      { vel, hit: new Set(), fromPlayer: true, critical: true, damage: lethal ? 3 * enemy.hp : 1 },
      enemy,
    );
    const spray = g.gore.blood.drops;
    const impulse = spray.getAttribute('impulse');
    const forward = (dx, dz) => dx * x + dz * z > Math.hypot(dx, dz) * Math.hypot(x, z) * 0.9;
    expect(spray.instanceCount > 0, 'No blood at projectile contact');
    for (let i = 0; i < spray.instanceCount; i++) {
      expect(forward(impulse.getX(i), impulse.getZ(i)), 'Drop flew back at shooter');
    }
    for (const piece of g.gore.gibs) {
      if (piece.active && piece.meat) expect(forward(piece.vel.x, piece.vel.z), 'Fragment flew sideways');
    }
    if (!lethal)
      for (const d of g.gore.decals) {
        if (d.active) expect(forward(d.x, d.z), 'Stain behind projectile origin');
      }
  }

  // The blood spray uses a fixed buffer. It should not consume oil,
  // follow a paused clock, or outlive the room.
  reset();
  const { gore } = g;
  const { drops } = gore.blood;
  const capacity = drops.getAttribute('origin').count;
  const at = g.playerPos.clone().setY(0.8);
  gore.burst(at, () => 0.5, 5, 0.65, 'metal');
  gore.pool(at.x, at.z, 1, true);
  expect(!drops.instanceCount && gore.oilMesh.count === 1, 'Metal impact bled');
  gore.burst(at, () => 0.5, 5, 0.65, 'meat');
  gore.pool(at.x, at.z);
  expect(drops.instanceCount >= 10 && gore.decalMesh.count, 'Missing spray or blood pool');
  const oil = gore.igniteOilNear(at.x, at.z, 0.2);
  expect(oil.length === 1 && gore.igniteOilNear(at.x, at.z, 0.2).length === 0, 'Blood affected oil ignition');
  for (let i = 0; i < 20; i++) gore.blood.jet(at, 95, 1.2);
  a.step(1);
  expect(drops.instanceCount === capacity, 'Spray budget exceeded');
  const clock = gore.blood.clock.value;
  key('Escape', true);
  key('Escape', false);
  a.step(60);
  expect(gore.blood.clock.value === clock, 'Spray advanced while paused');
  key('Escape', true);
  key('Escape', false);
  a.step(90);
  expect(!drops.instanceCount && gore.decalMesh.count > 0, 'Drops or stains have wrong lifetime');
  gore.blood.jet(at, 10, 0.8);
  g.restartRoom();
  expect(!drops.instanceCount && !gore.decalMesh.count && !gore.oilMesh.count, 'Gore survived a retry');
  result.sprayCapacity = capacity;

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

  // Capture gameplay cues before the disabled audio backend.
  reset();
  const { sfx } = a;
  const burning = spawn('ram', -4, 1);
  burning.burnT = 1;
  burning.burnDps = 4;
  g.playerPos.x = 2;
  const warnings = [];
  const hits = [];
  const atRam = (p) => p?.x === burning.pos.x && p.z === burning.pos.z;
  try {
    sfx.slamWarn = (p) => warnings.push(p);
    sfx.hit = (p) => hits.push(p);
    a.step(1);
    expect(sfx.listener === g.playerPos, 'Listener lost the moving player');
    expect(warnings.length === 1 && atRam(warnings[0]), 'Ram warning source');
    expect(burning.hp < burning.maxHp && !hits.length, 'Burn tick emitted a hit');
    g.damageEnemy(burning, 1, 'player');
    expect(hits.length === 1 && atRam(hits[0]), 'Direct hit source');
  } finally {
    delete sfx.slamWarn;
    delete sfx.hit;
  }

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
    expect(!g.burnZones.some((z) => z.ramFlame), id + ' inherited the incendiary trail');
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
  expect(g.overloadT === 13 && g.ultDef.name === 'Перегрузка вооружений', 'Ultimate name or duration');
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
  expect(Math.abs(g.fireCd - 1 / (800 / 60 + 0.3)) < 0.00001, 'Rate upgrade ' + g.fireCd);
  g.fireCd = 90;
  a.step(30);
  result.upgrades = enemies.map((e) => round(e.maxHp - e.hp));
  expect(
    enemies.every((e) => e.burnT > 0) && g.playerHp > 40,
    'Pierce, ricochet, leech or burn ' + result.upgrades,
  );

  for (const powered of [false, true]) {
    reset();
    grant('ricochet');
    grant('pierce');
    grant('burn');
    const front = spawn('bulwark', 0, 4),
      side = spawn('bulwark', 3, 4);
    if (powered) g.ultRunner.start('overload');
    shots.fireVolley(front);
    const bolt = shots.projectiles[0],
      damage = bolt.damage;
    if (powered) g.endOverload();
    for (let i = 0; i < 8 && shots.count === 1; i++) shots.update(1 / 60);
    const branch = shots.projectiles[1];
    expect(
      shots.count === 2 &&
        round(branch.damage) === round(0.6 * damage) &&
        round(bolt.damage) === round(0.7 * damage),
      'Lost independent bounce',
    );
    expect(
      bolt.vel.x === 0 &&
        branch.vel.x > 0 &&
        !branch.pierceLeft &&
        !branch.ricochetLeft &&
        !bolt.ricochetLeft,
      'Recursive bounce',
    );
    for (let i = 0; i < 16; i++) shots.update(1 / 60);
    expect(
      side.burnT > 0 && round(side.maxHp - side.hp) === round(0.6 * damage),
      'Ricochet missed side target',
    );
    if (powered) expect(!g.ultCharge, 'Late split charged the next ability');
  }
  result.splitRicochet = true;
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
      a.step(10);
      expect(!rewards.orbs[0].flying, 'Premature pickup');
      a.step(6);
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
