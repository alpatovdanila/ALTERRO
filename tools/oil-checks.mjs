export async function checkOil() {
  const a = window.__alterro;
  const { ENEMIES } = await import('/src/data/enemies.ts');
  const { CARDS } = await import('/src/data/cards.ts');
  const expect = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const shaders = window.compiles;
  for (const overload of [false, true]) {
    a.beginRun('overload', 'runandgun', 724, 'normal');
    const g = a.game;
    g.obstacles = g.solidObstacles = [];
    g.destructibles.length = 0;
    g.encounter.update = () => {};
    g.fireCd = 90;
    g.playerPos.set(0, 0, 6);
    const target = g.spawnEnemy(ENEMIES.husk, 0, -3);
    const bystander = g.spawnEnemy(ENEMIES.husk, 1.2, 3);
    for (const e of [target, bystander]) {
      e.hp = e.maxHp = 1000;
      e.state = 'stun';
      e.stateT = 30;
    }

    // Two connected puddles on the shot's path and one isolated puddle.
    for (const x of [0, 1.2, 6]) g.gore.pool(x, 3, 0.5, true);
    g.shots.fireVolley(target);
    g.shots.update(0.6);
    expect(!g.burnZones.length, 'Ordinary round ignited oil');
    CARDS.find((c) => c.id === 'burn').apply(g.cardCtx);
    g.solidObstacles = [{ x: 0, z: 5, r: 0.25 }];
    g.shots.fireVolley(target);
    g.shots.update(0.6);
    expect(!g.burnZones.length, 'Blocked shot ignited oil behind cover');
    g.solidObstacles = [];

    if (overload) g.ultRunner.start('overload');
    g.shots.fireVolley(target);
    g.shots.fireVolley(target);
    g.endOverload();
    g.ultCharge = 0;
    g.shots.update(0.6);
    g.hazards.update(1 / 60);
    expect(g.burnZones.length === 2 && g.burnZones.every((z) => z.dps === 6), 'Bad slick propagation');
    expect(g.gore.igniteOilNear(6, 3, 0.1).length === 1, 'Isolated oil caught fire');
    const hp = target.hp;
    a.step(60);
    expect(hp - target.hp === 6 && bystander.hp === 994, 'Fire did not deal exactly 6 DPS');
    a.step(121);
    expect(hp - target.hp === 18 && !target.burnT, 'Burn duration or stacking');
    expect(overload ? g.ultCharge === 0 : g.ultCharge > 0, 'Lost incendiary shot ownership');

    // A lethal hit still ignites the oil spilled as the machine comes apart.
    const machine = g.spawnEnemy(ENEMIES.ram, 5, 0);
    machine.hp = 1;
    machine.state = 'chase';
    g.shots.fireVolley(machine);
    g.shots.update(0.6);
    expect(machine.hp <= 0 && g.burnZones.some((z) => z.x === 5 && z.z === 0), 'Cold machine wreck');
  }
  expect(shaders === window.compiles, 'Late fire shader');
  return { dps: 6, duration: 3, chainIgnition: true };
}
