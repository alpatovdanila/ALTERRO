import { readFile } from 'node:fs/promises';
import { checkDeck } from './deck-checks.mjs';
import { checkOil } from './oil-checks.mjs';
import { checkCombat } from './combat-checks.mjs';
import { play } from './harness.mjs';
import assert from 'node:assert/strict';

await play({ width: 1280, height: 720 }, true, async (p) => {
  // Feed exact display timestamps to the production loop. No real-time
  // waits or display settings are required to cover the different cadences.
  const clocks = await p.evaluate(async () => {
    const { Loop } = await import('/src/core/loop.ts');
    const old = window.requestAnimationFrame;
    const rates = [];
    try {
      for (const hz of [60, 75, 90, 120, 144, 160, 180, 240]) {
        let cb,
          draws = 0,
          ticks = 0;
        window.requestAnimationFrame = (f) => {
          cb = f;
          return 0;
        };
        const loop = new Loop(
          () => ticks++,
          () => {},
          () => draws++,
        );
        loop.start();
        const start = performance.now();
        for (let i = 1; i <= hz * 10; i++) cb(start + Math.round((i * 10000) / hz) / 10);
        rates.push([hz, draws, ticks]);
      }
    } finally {
      window.requestAnimationFrame = old;
    }
    return rates;
  });
  for (const [hz, draws, ticks] of clocks) {
    assert.equal(draws, hz * 10, 'Frame cadence at ' + hz);
    assert(Math.abs(ticks - 600) <= 1, 'Simulation time at ' + hz);
  }
  console.log('Display Hz, rendered frames and simulation ticks over 10s', clocks);
  const click = (selector) => p.locator(selector).evaluate((node) => node.click());
  const step = (n) => p.evaluate((n) => window.__alterro.step(n), n);
  const mode = () => p.evaluate(() => window.__alterro.mode);
  assert.equal(await mode(), 'menu');
  assert.equal(await p.locator('#enemy-looks').count(), 0);
  const outline = await p.evaluate(async () => {
    const { enemyLook, enemyTint, enemyOpacity, outlineColors } = await import('/src/render/enemy-visibility.ts');
    return [enemyLook.value, enemyTint.value === outlineColors.red, enemyOpacity.value];
  });
  assert.deepEqual(outline, [2, true, 0.48]);
  assert.equal(await p.locator('.ult-card').count(), 2);
  assert.equal(await p.locator('.trait-card').count(), 2);
  assert.equal(await p.locator('#begin-btn').isDisabled(), true);
  assert.equal(await p.locator('[data-mode]').count(), 3);
  // Keep the checks valid when an author rewrites the copy in the text editor.
  const catalog = JSON.parse(await readFile(new URL('../src/i18n/texts.json', import.meta.url), 'utf8'));
  const ru = (key) => catalog[key].ru;
  assert.deepEqual(
    await p.locator('.card .c-name').allTextContents(),
    ['ability.overload', 'ability.deadhand', 'trait.runandgun', 'trait.twinbarrel'].map(ru),
  );
  assert((await p.locator('#begin-btn').textContent()).includes(ru('menu.begin')));
  assert((await p.locator('.mission').textContent()).includes(ru('menu.mission')));
  for (const mode of ['normal', 'hard', 'nightmare']) {
    const label = ru('difficulty.' + mode),
      description = ru('difficulty.' + mode + 'Hint');
    const selector = '[data-mode="' + mode + '"]';
    await click(selector);
    assert.equal(await p.locator(selector).textContent(), label);
    assert.equal(await p.locator('.risk-hint').textContent(), description);
  }
  for (const [w, h] of [
    [1920, 1080],
    [1024, 768],
    [390, 844],
    [1280, 720],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await step(2);
    const rect = await p.locator('#begin-btn').boundingBox();
    assert(
      rect.x >= 0 && rect.x + rect.width <= w + 1 && rect.y + rect.height <= h + 1,
      `Loadout at ${w}x${h} ${JSON.stringify(rect)}`,
    );
  }
  await click('[data-id="overload"]');
  await click('#language-btn');
  assert.equal(await p.locator('html').getAttribute('lang'), 'en');
  assert.equal(await p.locator('[data-id="deadhand"] .c-name').textContent(), catalog['ability.deadhand'].en);
  assert.equal(await p.locator('[data-id="overload"]').getAttribute('aria-pressed'), 'true');
  await click('#language-btn');
  assert.equal(await p.locator('html').getAttribute('lang'), 'ru');
  await click('[data-id="twinbarrel"]');
  await click('[data-mode="nightmare"]');
  await click('#settings-btn');
  assert((await p.locator('#graphics-btn').textContent()).includes(ru('settings.performance')));
  assert.equal(await p.locator('#aa-btn').getAttribute('aria-pressed'), 'false');
  assert.equal(await p.locator('.channel input').count(), 3);
  assert.equal(await p.evaluate(() => window.__alterro.stage.worldSize.samples), 0);
  await click('#graphics-btn');
  await click('#graphics-btn');
  assert((await p.locator('#graphics-btn').textContent()).includes(ru('settings.mobile')));
  await click('#graphics-btn');
  assert((await p.locator('#graphics-btn').textContent()).includes(ru('settings.balanced')));
  assert.equal(await p.locator('#effects-level').inputValue(), '75');
  await p.locator('#effects-btn').focus();
  await p.keyboard.press('ArrowLeft');
  assert.equal(await p.locator('#effects-level').inputValue(), '70');
  await click('#effects-btn');
  assert.equal(await p.locator('#effects-level').inputValue(), '0');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('[aria-pressed=true].card').count(), 2);
  assert.equal(await p.locator('[data-mode="nightmare"]').getAttribute('aria-pressed'), 'true');
  await click('#settings-btn');
  await click('#settings-back');
  await click('#begin-btn');
  await step(150);
  assert.equal(await p.evaluate(() => window.__alterro.game.enemies.length), 0);
  await p.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await mode(), 'pause');
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await mode(), 'pause');
  await click('#resume-btn');
  await p.keyboard.press('Escape');
  assert.equal(await mode(), 'pause');
  const monitor = p.locator('#perf');
  const toggle = p.locator('#perf-btn');
  assert.equal(await monitor.isVisible(), false);
  await click('#perf-btn');
  assert.equal(await monitor.isVisible(), true);
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  await p.keyboard.press('F3');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(await monitor.isVisible(), false);
  await step(300);
  assert.equal(await p.evaluate(() => window.__alterro.game.enemies.length), 0);
  assert.equal(await p.locator('#effects-level').inputValue(), '0');
  await click('#effects-btn');
  assert.equal(await p.locator('#effects-level').inputValue(), '70');
  await click('#music-btn');
  await click('#music-btn');
  // AA is global. Changing the quality or the viewport must retain the
  // selected filter even if the previous profile used different samples.
  const available = await p.evaluate(async () => {
    const { availableAA } = await import('/src/render/pipeline.ts');
    return availableAA(window.__alterro.stage.renderer.getContext());
  });
  assert.deepEqual(available.slice(0, 2), ['off', 'fxaa']);
  assert.equal(await p.evaluate(() => window.__alterro.stage.aaMode), 'off');
  for (const [i, aa] of available.entries()) {
    if (i) await click('#aa-btn');
    for (const preset of ['performance', 'light', 'mobile', 'balanced']) {
      await click('#graphics-btn');
      await step(1);
      const state = await p.evaluate(() => {
        const { stage } = window.__alterro;
        const { renderer } = stage;
        const gl = renderer.getContext();
        const previous = renderer.getRenderTarget();
        renderer.setRenderTarget(stage.worldSize);
        const actual = gl.getParameter(gl.SAMPLES);
        renderer.setRenderTarget(previous);
        return [
          localStorage.getItem('alterro-v3-graphics'), localStorage.getItem('alterro-v3-aa'),
          stage.aaMode, stage.worldSize.samples, actual, stage.gtao.enabled, gl.getError(),
        ];
      });
      const samples = aa.startsWith('msaa') ? Number(aa.at(-1)) : 0;
      assert.deepEqual(state, [preset, aa, aa, samples, samples, ['performance', 'balanced'].includes(preset), 0]);
      assert.equal(await p.locator('#aa-btn').getAttribute('aria-pressed'), String(aa !== 'off'));
    }
  }
  console.log('Independent AA x 4 presets', available);
  await click('#resume-btn');
  await p.keyboard.press('F3');
  await step(93);
  await step(1);
  const download = p.waitForEvent('download', { timeout: 5000 });
  await p.keyboard.press('Shift+F3');
  const log = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.equal(log.aa, available.at(-1));
  assert.equal(log.samples, log.aa.startsWith('msaa') ? Number(log.aa.at(-1)) : 0);
  assert.equal(log.rows.length, 2);
  assert.equal(log.rows[0][log.columns.indexOf('room')], 1);
  assert.equal(log.rows[1].length, log.columns.length);
  await p.keyboard.press('F3');
  await p.evaluate(() => {
    const a = window.__alterro,
      g = a.game;
    if (g.difficulty !== 'nightmare' || g.enemies.length < 4) throw Error('Missing opening wave');
    g.ultCharge = g.ultChargeNeed;
  });
  await p.keyboard.press('Space');
  await step(12);
  assert(await p.evaluate(() => window.__alterro.game.ultWindupT > 0));
  await p.keyboard.down('KeyW');
  await step(66);
  assert(
    await p.evaluate(() => {
      const g = window.__alterro.game;
      return g.moving && g.shots.projectiles.length >= 2;
    }),
    'Twin Barrel mobility in Overcharge',
  );
  await p.keyboard.up('KeyW');
  await p.evaluate(() => {
    const a = window.__alterro,
      g = a.game;
    g.addDread(9999);
    if (!g.overloadT || g.ultReady || g.ultCharge) throw Error('Overcharge self-charge');
    g.invulnT = 0;
    g.damagePlayer(999);
    a.step(80);
  });
  assert.equal(await mode(), 'results');
  await click('#res-btn');
  await step(60);
  await p.evaluate(() => {
    const a = window.__alterro,
      g = a.game;
    if (g.resDropT > 0 || !g.resShieldT || g.revivesLeft !== 0) throw Error('Resurrection timing');
    g.invulnT = g.hurtCdT = 0;
    g.damagePlayer(999);
    a.step(80);
  });
  assert.equal(await p.locator('#res-btn').count(), 0);
  await click('#retry-btn');
  assert.equal(await mode(), 'active');
  assert(
    await p.evaluate(() => {
      const g = window.__alterro.game;
      return g.revivesLeft === 0 && g.playerHp === 100 && !g.ultCharge && g.level === 1;
    }),
  );
  await p.keyboard.press('Escape');
  await click('#restart-btn');
  await p.keyboard.press('Escape');
  await click('#quit-btn');
  assert.equal(await mode(), 'menu');
  for (const key of ['F3', 'F4']) {
    await p.keyboard.press(key);
    await step(2);
    await p.keyboard.press(key);
  }

  console.log('Prop, firing lane and conveyor checks', await p.evaluate(checkDeck));
  console.log('Incendiary rounds', await p.evaluate(checkOil));
  console.log('Combat and reward checks', await p.evaluate(checkCombat));
  const result = await p.evaluate(async () => {
    const [data, cardData, enemyData, arena] = await Promise.all([
      import('/src/data/ultimates.ts'),
      import('/src/data/cards.ts'),
      import('/src/data/enemies.ts'),
      import('/src/game/arena.ts'),
    ]);
    const a = window.__alterro;
    const require = (ok, label) => {
      if (!ok) throw Error(label);
    };
    require(data.ULTIMATES.length === 9 &&
      new Set(cardData.CARDS.map((c) => c.id)).size === cardData.CARDS.length, 'Roster changed');
    require(arena.sweep(0, 0, 9, 0, 4, 0, 1) === 1 / 3, 'Swept collision');
    const before = window.compiles;
    // Fractional frames exercise the same interpolation as a high-refresh display.
    // Check both the rendered direction and the transform left for the next tick.
    const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    key('KeyW', true);
    for (const trait of ['runandgun', 'twinbarrel']) {
      a.beginRun('overload', trait, 542);
      const { game } = a;
      const root = game.actors.playerMesh.root;
      const heading = () => Math.atan2(root.matrixWorld.elements[8], -root.matrixWorld.elements[10]);
      game.encounter.entrance = 0.01;
      game.invulnT = 10;
      if (trait === 'twinbarrel') game.overloadT = 6;
      let fired = false;
      for (let tick = 0; tick < 85; tick++) {
        a.step(1, 0.25);
        a.step(0, 0.75);
        fired ||= game.recoil > 0;
        require(root.matrixAutoUpdate && Math.abs(heading()) < 1e-6, 'Heading jitter in ' + trait);
        require(root.position.equals(game.playerPos), 'Recoil moved the running marine');
      }
      require(fired && game.playerPos.z < 8, 'Moving fire not exercised in ' + trait);
      key('KeyD', true);
      a.step(1, 0.25);
      const early = heading();
      a.step(0, 0.75);
      require(early > 0 && heading() > early && heading() < Math.PI / 4, 'Turn interpolation');
      key('KeyD', false);
      for (let tick = 0; tick < 30; tick++) a.step(1, 0.5);
      require(Math.abs(heading()) < 0.001, 'Marine did not settle facing forward');
    }
    key('KeyW', false);
    const { stage } = a;
    // The heat field, vapor and fire must share a clock with the interpolated
    // camera. Panning or rendering another fraction of a tick cannot resimulate them.
    const sources = stage.scene.children.filter((o) => o.material?.uniforms?.seconds);
    require(sources.length >= 3 &&
      sources.every(
        (o) => o.material.uniforms.seconds === stage.effectClock,
      ), 'Flame, heat and vapor have different time sources');
    for (const moving of [false, true]) {
      key('KeyW', moving);
      a.step(1, 0.25);
      const time = stage.effectClock.value;
      a.step(0, 0.75);
      require(Math.abs(stage.effectClock.value - time - 0.5 / 60) <
        1e-8, 'Field clock missed a fractional frame');
      a.step(12, 0.25);
      require(Math.abs(stage.effectClock.value - time - 0.2) < 1e-8, 'Movement changed the field clock');
    }
    key('KeyW', false);
    // Sweep diagonally in both directions. Check the marine's chest on screen,
    // including the independent hull limits, at narrow and wide aspect ratios.
    const originalAspect = stage.camera.aspect;
    for (const aspect of [9 / 16, 4 / 3, 16 / 9, 21 / 9]) {
      stage.camera.aspect = aspect;
      stage.camera.updateProjectionMatrix();
      stage.snapCamera(-14.4);
      for (let i = 0; i <= 640; i++) {
        const path = 1 - Math.abs(i - 320) / 160;
        const x = 11.4 * path,
          z = 14.4 * path;
        stage.update(1 / 60, x, z);
        stage.camera.updateMatrixWorld();
        const point = stage.toScreen(x, 0.9, z);
        require(Math.abs(point.x / innerWidth - 0.5) < 0.16 &&
          Math.abs(point.y / innerHeight - 0.5) < 0.19, 'Camera lost the marine at ' + aspect);
      }
    }
    stage.camera.aspect = originalAspect;
    stage.camera.updateProjectionMatrix();

    // A spitter tracks while forming the orb, then commits to a direction.
    for (const difficulty of ['normal', 'hard', 'nightmare']) {
      a.beginRun('overload', 'runandgun', 724, difficulty);
      const g = a.game;
      g.invulnT = g.fireCd = 90;
      g.playerPos.set(0, 0, 6);
      g.obstacles = [];
      g.solidObstacles = [];
      g.destructibles.length = 0;
      g.encounter.update = () => {};
      if (difficulty === 'normal') g.room = 5;
      const e = g.spawnEnemy(enemyData.ENEMIES.spitter, 0, -1.5);
      const start = () => {
        e.state = 'chase';
        e.attackCd = e.stateT = 0;
        a.step(1);
      };
      start();
      const orb = e.mesh.rig.charge;
      const shots = g.shots.projectiles;
      a.step(18);
      require(orb.visible && orb.scale.x > 0.3 && orb.scale.x < 0.65 && !shots.length, 'Orb growth');
      g.playerPos.x = 1;
      a.step(21);
      const locked = e.facing;
      require(locked > 0.1 && Math.abs(orb.scale.x - 1) < 1e-6, 'Tracking during growth');
      g.playerPos.x = -3;
      a.step(20);
      require(orb.visible && e.facing === locked && !shots.length, 'Aim changed or fired during hold');
      const hand = orb.getWorldPosition(e.pos.clone());
      a.step(1);
      require(!orb.visible && e.state === 'recover', 'Charge persisted after release');
      const count = 3;
      require(shots.length === count, 'Wrong volley size');
      for (const p of shots) {
        require(Math.abs(p.vel.length() - 3.49 * g.rules.shotSpeed) < 1e-6, 'Glob speed');
        const origin = p.mesh.position.clone().addScaledVector(p.vel, -1 / 60);
        require(origin.distanceTo(hand) < 0.001, 'Glob jumped on release');
      }
      const center = shots[(count - 1) / 2].vel;
      require(Math.abs(Math.atan2(center.x, center.z) - locked) < 1e-6, 'Volley retargeted after lock');
      start();
      a.step(42);
      require(orb.visible, 'Second charge did not start');
      g.damageEnemy(e, e.maxHp * 0.3, 'ult');
      a.step(20);
      require(!orb.visible && shots.length === count, 'Interrupted charge still fired');
    }

    a.beginRun('overload', 'twinbarrel', 362, 'hard');
    const siege = a.game;
    siege.loadRoom(4);
    const floor = stage.surface.paint.value;
    const getMark = () => {
      siege.invulnT = 90;
      siege.fireCd = 100;
      // Stop on the first marked tick rather than a particular recharge.
      for (let i = 0; i < 196 && !siege.hazards.strikes.length; i++) siege.update(1 / 60);
      const mark = siege.hazards.strikes[0];
      require(mark?.source.def.behavior === 'artillery', 'Missing bombardier');
      return mark;
    };
    const mark = getMark(),
      locked = mark.pos.clone();
    siege.playerPos.x -= 1;
    a.step(1);
    require(mark.pos.equals(locked), 'Artillery tracks after lock');
    const caster = mark.source;
    const head = caster.mesh.rig.head;
    caster.hitFlashT = 0.089;
    siege.actors.update(0);
    siege.damageEnemy(caster, caster.hp * 3, 'player', { execute: true });
    require(!siege.hazards.strikes.length, 'Killed during windup but still launched');
    require(head && !caster.mesh.rig.head, 'Missing dismemberment');
    head.traverse((part) => {
      if (part.isSprite) require(!part.visible, 'Halo left on remains');
      if (part.isMesh) require(!part.material.emissive?.r, 'Hit tint left on remains');
    });
    a.step(450);
    require(!siege.hazards.strikes.length &&
      !siege.enemies.some(
        (e) => e.def.behavior === 'artillery',
      ), 'Bombardier came back during the same encounter');
    siege.restartRoom();
    require(stage.surface.paint.value === floor, 'Deck repainted on retry');
    require(caster.mesh.rig.head === head, 'Pooled joint was lost');
    head.traverse((part) => {
      if (part.isSprite) require(part.visible, 'Missing halo on restored rig');
      if (part.isMesh)
        require([...caster.mesh.flashMats, ...caster.mesh.eyeMats].includes(
          part.material,
        ), 'Detached material on restored rig');
    });
    const retry = getMark();
    siege.damageEnemy(retry.source, retry.source.maxHp * 0.3, 'player');
    a.step(1);
    require(siege.hazards.strikes[0] === retry, 'Damage interrupted a marked strike');
    a.step(90);
    require(!siege.hazards.strikes.length && retry.source.state !== 'windup', 'Strike did not resolve');
    siege.restartRoom();
    getMark();
    a.step(90);
    require(!siege.hazards.strikes.length, 'Artillery never resolved');

    // Damage already in flight must not produce a live marine at the death
    // screen or steal the last boss kill from a resurrection attempt.
    siege.loadRoom(15, false);
    siege.invulnT = 90;
    a.step(60);
    siege.invulnT = siege.hurtCdT = 0;
    siege.stats.lifesteal = 0.2;
    siege.damagePlayer(999);
    const beforeHit = siege.boss.hp;
    siege.damageEnemy(siege.boss, beforeHit, 'player');
    require(siege.playerHp === 0 &&
      siege.boss?.hp === beforeHit &&
      siege.ending?.result === 'death', 'Damage resolved after player death');
    for (const [mode, amount] of [
      ['normal', 15],
      ['hard', 10],
      ['nightmare', 6],
    ]) {
      a.beginRun('overload', 'runandgun', 617, mode);
      const test = a.game;
      test.playerHp = 40;
      for (let n = 0; n < 128 && !test.rewards.orbs.length; n++)
        test.rewards.drop({ def: { xp: 0 }, pos: test.playerPos });
      test.rewards.update(1 / 60);
      require(test.playerHp === 40 + amount, 'Unexpected medical pickup value in ' + mode);
    }
    for (const u of data.ULTIMATES) {
      a.beginRun(u.id, 'runandgun', 617);
      const g = a.game;
      g.invulnT = 100;
      g.loadRoom(3);
      a.step(52);
      g.ultCharge = g.ultChargeNeed;
      a.input.ultimatePressed = true;
      a.step(u.id === 'overload' ? 65 : 32);
      require(g.stats2.ultUses === 1, 'Activation failed ' + u.id);
      if (u.id === 'deadhand') a.step(98);
      g.loadRoom(4);
      require(!document.querySelector('.strike-frame') && !g.ultActive, 'Room cleanup ' + u.id);
    }

    a.beginRun('deadhand', 'runandgun', 398);
    const g = a.game;
    g.loadRoom(14);
    const rack = g.destructibles.find((o) => o.kind === 'barrel');
    const count = g.obstacles.length;
    require(rack, 'Missing fuel rack');
    const cardState = g.cardRng.snapshot();
    g.cardRng.next();
    g.damageDestructible(rack, 999);
    a.step(8);
    require(g.obstacles.length < count &&
      g.gore.physics.parts.length > 0, 'Missing debris or collider rebuild');
    g.restartRoom();
    require(g.cardRng.snapshot() === cardState, 'Card randomness changed on retry');
    require(g.obstacles.length === count &&
      g.destructibles.every((d) => d.mesh.parent) &&
      !g.gore.physics.parts.length, 'Restart did not restore props');
    for (let i = 0; i < 5; i++) {
      const load = (seed) => {
        a.beginRun('overload', 'runandgun', seed);
        return a.game;
      };
      const current = load(7243 + i);
      for (let n = 1; n < 15; n++) {
        current.loadRoom(n);
        const obstacles = current.obstacles;
        if (n === 8) {
          const looseLeaves = current.stage.roomGroup.children.filter((o) => o.name === 'Orchid');
          require(looseLeaves.length > 1, 'Missing the spill around the ruptured vat');
          for (const { position: p } of looseLeaves) {
            require(current.reservations.some(
              (o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.001 && o.r >= 0.3,
            ), 'Loose plant footprint unprotected in hydroponics');
          }
        }
        for (const e of current.enemies) {
          const free = (o, r) => Math.hypot(o.x - e.pos.x, o.z - e.pos.z) >= r + e.radius + 0.25;
          require(current.destructibles.every((d) =>
            free(d.pos, d.r),
          ), 'Enemy emerging through a prop in room ' + n);
          require(current.reservations.every((o) => free(o, o.r)), 'Enemy emerging through scenery in room ' +
            n);
        }
        for (const [j, obj] of current.destructibles.entries()) {
          const gap = (o) => Math.hypot(o.x - obj.pos.x, o.z - obj.pos.z);
          if (n === 14 && j < 2) continue;
          require(current.reservations.every(
            (o) => gap(o) > o.r + obj.r,
          ), 'Loose prop intersects scenery in ' + n);
          require(obstacles.every(
            (o) => o === obj.collider || gap(o) > o.r + obj.r,
          ), 'Overlapping loose prop in ' + n);
          require(current.destructibles
            .slice(j + 1)
            .every((o) => gap(o.pos) > obj.r + o.r), 'Adjacent breakables overlap');
        }
        // Flood the walkable deck from the spawn pad using actual cover.
        const nx = 91,
          nz = 115,
          free = new Uint8Array(nx * nz);
        for (let z = 0; z < nz; z++)
          for (let x = 0; x < nx; x++) {
            const px = (x - 45) * 0.25,
              pz = (z - 57) * 0.25;
            free[x + nx * z] = +obstacles.every((o) => (o.x - px) ** 2 + (o.z - pz) ** 2 > (o.r + 0.55) ** 2);
          }
        const start = 45 + 109 * nx,
          queue = [start];
        require(free[start], 'Blocked deployment ' + n);
        free[start] = 2;
        for (let j = 0; j < queue.length; j++) {
          const pos = queue[j],
            x = pos % nx;
          for (const d of [nx, -nx, -1, 1]) {
            if ((d === 1 && x === nx - 1) || (d === -1 && !x) || free[pos + d] !== 1) continue;
            free[pos + d] = 2;
            queue.push(pos + d);
          }
        }
        require(free[45] === 2, 'Exit unreachable in room ' + n + ' seed ' + i);
      }
    }

    a.beginRun('overload', 'twinbarrel', 712);
    const run = a.game;
    run.invulnT = 1e4;
    let waves = 0,
      upgrades = 0;
    const sectorWaves = { 7: 0, 9: 0, 10: 0, 11: 0 };
    const spawnWave = run.encounter.spawnWave.bind(run.encounter);
    run.encounter.spawnWave = (...args) => {
      if (run.room in sectorWaves) sectorWaves[run.room]++;
      spawnWave(...args);
    };
    for (let n = 1; n <= 14; n++) {
      require(run.room === n, 'Incorrect room transition ' + n);
      if (n === 11) require(run.enemies.filter((e) => e.post).length === 2, 'Missing coolant posts');
      let ticks = 0;
      while (
        (!run.roomCleared ||
          a.mode === 'upgrade' ||
          run.rewards.pendingLevelUps ||
          run.rewards.xpMotes.length) &&
        ticks++ < 150
      ) {
        if (a.mode === 'upgrade') {
          require(document.querySelectorAll('.wheel-card').length === 3, 'Card roll');
          upgrades++;
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1' }));
        }
        a.step(20);
        const targets = run.enemies.filter((e) => e.state !== 'spawn');
        if (targets.length) waves++;
        for (const e of targets) run.damageEnemy(e, e.hp, 'ult', { vaporize: true });
      }
      require(run.roomCleared && a.mode === 'active', 'Stalled wave ' + n);
      run.playerPos.set(0, 0, -14.31);
      a.step(39);
    }
    require(
      sectorWaves[7] === 5 && sectorWaves[9] === 4 && sectorWaves[10] === 5 && sectorWaves[11] === 4,
      'Reserve wave counts',
    );
    const pair = run.enemies.filter((e) => e.boss);
    require(run.room === 15 && pair.length === 2, 'Foreman pair spawn');
    a.step(70);
    const b = run.boss;
    run.damageEnemy(b, b.maxHp * 0.55, 'ult');
    a.step(133);
    require(b.boss.phase2 &&
      b.boss.addsSpawned[0] &&
      run.enemies.some((e) => e.def.id === 'crawler'), 'Missing boss phase or adds');
    run.damageEnemy(b, b.hp, 'ult');
    a.step(1);
    require(!run.over && run.boss === pair[1] && run.encounter.bossTurn === pair[1], 'Early victory');
    require(document.querySelectorAll('.foreman.down').length === 1, 'Boss HUD lost the remaining Foreman');
    run.damageEnemy(pair[1], pair[1].hp, 'ult');
    a.step(96);
    require(a.mode === 'results' && document.querySelector('#relic-btn'), 'Victory');
    document.querySelector('#restart-btn').click();
    require(a.mode === 'active' && a.game.room === 1 && a.game.level === 1, 'New run');
    require(window.compiles === before, 'New shader compiled in combat');
    return {
      waves,
      sectorWaves,
      upgrades,
      rooms: run.room,
      layouts: a.stage.layouts.size,
      additionalShaders: window.compiles - before,
    };
  });
  console.log(
    'Loadout, pause, controls, camera, spitter charge, artillery, debris, resurrection, retries, relics, cover, 70 path checks, waves and victory passed',
    result,
  );
});
