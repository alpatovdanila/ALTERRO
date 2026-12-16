export async function checkDeck() {
  const a = window.__alterro;
  const assert = (ok, reason) => {
    if (!ok) throw Error(reason);
  };
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const before = window.compiles;
  a.beginRun('overload', 'runandgun', 724, 'hard');
  const g = a.game;
  const results = { mugs: [] };

  function clear(n) {
    g.loadRoom(n, false);
    g.enemies.length = 0;
    g.fireCd = g.invulnT = 100;
    g.encounter.update = () => {};
  }

  for (let visit = 0; visit < 2; visit++) {
    clear(7);
    const mugs = g.destructibles.filter((d) => d.kind === 'cup');
    results.mugs.push(mugs.length);
    assert(mugs.length >= 11, 'Missing floor cups');
    for (const d of mugs) {
      if (!g.destructibles.includes(d)) continue;
      g.playerPos.copy(d.pos);
      a.step(1);
      assert(!d.mesh.parent && !g.destructibles.includes(d), 'Cup survived a footstep at ' + d.pos.toArray());
    }
    assert(!g.destructibles.some((d) => d.kind === 'cup'), 'Unbroken table spill');
  }

  const barrel = g.destructibles.find((d) => d.slide);
  const c = barrel.collider;
  c.x = c.z = 0;
  barrel.mesh.position.copy(barrel.pos.set(0, 0, 0));
  g.obstacles = [c, { x: 0, z: -5, r: 1 }];
  g.refreshSolidObstacles();
  g.playerPos.set(0, 0, 1.18);
  g.playerVel.setScalar(0);
  key('KeyW', true);
  a.step(42);
  assert(c.z < -2 && barrel.pos.z === c.z && barrel.mesh.position.z === c.z, 'Barrel and hitbox diverged');
  assert(g.gore.physics.cover.get(c).position.z === c.z, 'Stale debris collider');
  a.step(55);
  key('KeyW', false);
  assert(c.z >= -3.4 && c.z < -3.2 && g.playerPos.z >= c.z + 1.149, 'Pushed barrel through cover');
  results.push = +(-c.z).toFixed(2);
  let impact;
  const explosion = g.particles.explosion.bind(g.particles);
  g.particles.explosion = (p, ...args) => {
    impact = p.clone();
    explosion(p, ...args);
  };
  g.damageDestructible(barrel, 999);
  assert(impact?.z === c.z && !g.obstacles.includes(c) && !barrel.mesh.parent, 'Explosion at old location');
  g.particles.explosion = explosion;

  // Traverse each outer aisle with held movement, including the path past
  // the southern glass dome. Run the entire length in both directions.
  results.aisles = 0;
  for (const side of [-1, 1]) {
    clear(8);
    const x = side * 10.91;
    assert(g.obstacles.every((o) => Math.abs(x - o.x) > o.r + 0.55), 'Blocked hydroponic aisle');
    for (const code of ['KeyW', 'KeyS']) {
      const direction = code === 'KeyW' ? -1 : 1;
      g.playerPos.set(x, 0, -direction * 12);
      g.playerVel.setScalar(0);
      key(code, true);
      a.step(300);
      key(code, false);
      assert(Math.abs(g.playerPos.x - x) < 0.01 && direction * g.playerPos.z > 12, 'Snag at a bench');
      results.aisles++;
    }
  }

  const { losClear } = await import('/src/game/flowfield.ts');
  for (const n of [9, 10, 11]) {
    g.loadRoom(n, false);
    assert(g.belts.filter((b) => b.drive === 'express').length === (n === 11 ? 2 : 0), 'Express layout ' + n);
    const riders = g.enemies.filter((e) => e.mount);
    assert(riders.length === (n === 9 ? 4 : n === 10 ? 2 : 0), 'Mounted turrets ' + n);
    for (const e of g.enemies.filter((e) => !e.def.speed)) {
      const p = g.playerPos;
      if (e.post) {
        assert(n === 11 && e.def.id === 'bombardier', 'Only coolant posts can fire from cover');
        assert(!losClear(e.pos.x, e.pos.z, p.x, p.z, g.solidObstacles, 0), 'Exposed coolant post');
        continue;
      }
      const props = g.destructibles.map(({ pos, r }) => ({ x: pos.x, z: pos.z, r }));
      assert(
        losClear(e.pos.x, e.pos.z, p.x, p.z, g.obstacles, 0.25) &&
          losClear(e.pos.x, e.pos.z, p.x, p.z, props, 0.15),
        'Hidden mortar ' + n,
      );
      assert(e.pos.distanceTo(p) >= 6 && e.pos.distanceTo(p) <= 12, 'Bad mortar range');
    }
    const original = riders.map((e) => e.pos.clone());
    for (const belt of g.belts) {
      assert(
        g.obstacles.every((o) => !belt.overlaps(o.x, o.z, o.r)),
        'Cover on belt ' + n,
      );
      assert(
        g.destructibles.every((d) => !belt.overlaps(d.pos.x, d.pos.z, d.r)),
        'Loose prop on belt ' + n,
      );
    }
    g.enemies.splice(0, g.enemies.length, ...riders);
    g.invulnT = g.fireCd = 120;
    a.step(72);
    assert(
      riders.every((e, i) => e.pos.distanceTo(original[i]) > 0.4),
      'Motion missing ' + n,
    );
    if (n === 9) {
      const e = riders[1];
      g.shots.fireVolley(e);
      a.step(1, 0.5);
      const stream = a.stage.bolts.batches[0];
      assert(
        stream.trail.count === 1 && stream.light.count === 1 && stream.tip.count === 1,
        'Missing streak',
      );
      a.step(46);
      assert(stream.trail.count === 0, 'Spent shot still visible');
      assert(e.hp < e.maxHp, 'Auto-fire missed a moving turret');
      const belt = e.mount.belt;
      const start = e.pos.clone();
      a.step(Math.round((60 * belt.length) / belt.speed));
      assert(e.pos.distanceTo(start) < 0.04, 'Loop seam or drift');
      results.lap = +(belt.length / belt.speed).toFixed(2);
    }
    if (n === 10) {
      const belt = riders[0].mount.belt;
      a.step(562);
      const far = riders[0].pos.z;
      a.step(180);
      assert(far < -7 && riders[0].pos.z > far + 1 && belt.direction.value < 0, 'Shuttle failed to reverse');
    }
    g.restartRoom();
    assert(
      g.belts.every((b) => b.time === 0 && b.travel === 0),
      'Moving tracks retained previous room time',
    );
    g.enemies.length = 0;
    for (const b of g.belts.filter((b) => b.drive === 'express')) {
      const p = g.playerPos;
      g.playerVel.setScalar(0);
      b.sample(0.25 - b.travel, p);
      const origin = p.clone();
      a.step(60);
      assert(Math.abs(p.distanceTo(origin) - 9.6) < 0.01, 'Express speed ' + n + ' ' + p.distanceTo(origin));
      a.step(120);
      const end = b.stops.at(-1);
      assert(Math.hypot(p.x - end.x, p.z - end.z) < 0.01, 'Express overshoot ' + n);
      g.playerVel.setScalar(0);
      b.sample(0.25 - b.travel, p);
      key(n === 11 ? 'KeyW' : 'KeyD', true);
      a.step(45);
      key(n === 11 ? 'KeyW' : 'KeyD', false);
      assert(!b.overlaps(p.x, p.z, 0), 'Cannot step off belt ' + n);
    }
  }
  g.loadRoom(12, false);
  assert(!g.belts.length, 'Active belt in reactor');
  // Trigger a hanging lead at two different sway angles. The bolt has to
  // start at the actual copper tip and the short-lived light must return.
  clear(3);
  const cables = a.stage.vents.filter((v) => v.kind === 'arc');
  assert(cables.filter((v) => v.anchor).length === 7, 'Missing hanging leads');
  const lead = cables.find((v) => v.anchor);
  let last;
  for (let i = 0; i < 2; i++) {
    for (const v of cables) v.arcIn = 3;
    a.step(29);
    lead.arcIn = 0;
    a.step();
    const tip = lead.anchor.getWorldPosition(lead.pos.clone());
    assert(tip.distanceTo(lead.pos) < 0.025 && Math.abs(lead.pos.x) > 10, 'Detached spark');
    if (last) assert(last.distanceTo(tip) > 0.02, 'Frozen cable');
    last = tip;
    const flare = a.stage.lightPool.find((l) => l.userData.flare && l.position.distanceTo(lead.pos) < 0.001);
    assert(flare, 'No cable flash');
    a.step(10);
    assert(flare.userData.free, 'Leaked cable light');
  }
  results.liveCables = cables.length;
  results.coolant = [];
  for (const [seed, difficulty] of [[41, 'normal'], [42, 'hard'], [43, 'nightmare']]) {
    a.beginRun('deadhand', 'runandgun', seed, difficulty);
    const game = a.game;
    game.loadRoom(11);
    const posts = game.enemies.filter((e) => e.def.behavior === 'artillery');
    const [near, far] = posts;
    assert(posts.length === 2 && near.pos.x > 0 && far.pos.x < 0, 'Coolant battery layout');
    for (const e of posts) {
      assert(e.post?.shielded, 'Missing initial shield');
      assert(!game.belts.some((b) => b.overlaps(e.pos.x, e.pos.z, e.radius)), 'Blocked conveyor');
    }
    // Isolate both posts to exercise the exact case where nothing else can be targeted.
    game.encounter.update = () => {};
    for (const e of game.enemies) if (!e.post) e.mesh.root.removeFromParent();
    game.enemies.splice(0, game.enemies.length, ...posts);
    game.invulnT = 100;
    a.step(60);
    const first = game.hazards.strikes[0];
    assert(first?.source === near, 'Near post failed to fire over pipes');
    a.step(Math.ceil(first.time * 60) + 32);
    assert(game.hazards.strikes[0]?.source === far, 'Far post failed to fire over pipes');
    assert(!game.nearestEnemy(game.playerPos) && !game.shots.count, 'Auto-aim locked on a shield');
    for (const e of posts) {
      for (const source of ['player', 'ult', 'enemy']) game.damageEnemy(e, 1e5, source);
      assert(e.hp === e.maxHp && e.mesh.root.userData.postField.visible, 'Missing protection');
    }
    game.ultCharge = game.ultChargeNeed;
    a.input.ultimatePressed = true;
    a.step(1);
    assert(game.ultReady, 'Wasted salvo against shields');

    function cross(z) {
      const gap = game.reservations.find((o) => o.z === z);
      game.playerPos.set(gap.x, 0, z + 1.4);
      game.playerVel.setScalar(0);
      key('KeyW', true);
      a.step(34);
      key('KeyW', false);
      game.playerVel.setScalar(0);
    }
    game.fireCd = 100;
    cross(7);
    assert(
      !near.mesh.root.userData.postField.visible && far.mesh.root.userData.postField.visible,
      'Wrong shield dropped',
    );
    game.playerPos.set(0, 0, 13);
    a.input.ultimatePressed = true;
    a.step(70);
    const marks = game.ultRunner.a?.marks;
    assert(marks?.length === 1 && marks[0].e === near, 'Salvo ignored breach order on retreat');
    game.ultRunner.abort();
    game.damageEnemy(near, 1e5, 'player');
    assert(near.hp <= 0 && !game.nearestEnemy(game.playerPos), 'Second post opened too early');
    cross(-1);
    assert(game.nearestEnemy(game.playerPos) === far, 'Second crossing did not open the far post');
    game.damageEnemy(far, 1e5, 'player');
    assert(far.hp <= 0, 'Far post stayed invulnerable');
    game.restartRoom();
    assert(game.enemies.filter((e) => e.post?.shielded).length === 2, 'Retry retained breach');
    results.coolant.push(difficulty);
  }
  assert(window.compiles === before, 'Late shader compilation on deck');
  return results;
}
