import assert from 'node:assert/strict';
import { play } from './harness.mjs';

// Probe the drawn perimeter, not the equations used to construct the hull.
// Include return visits to exercise room caching and then restore a square deck.
await play({ width: 960, height: 540 }, true, async (page) => {
  const rows = await page.evaluate(async () => {
    const [{ hullFor }, { constrain, HALF_D, HALF_W }, { FlowField }] = await Promise.all([
      import('/src/render/hull.ts'),
      import('/src/game/arena.ts'),
      import('/src/game/flowfield.ts'),
    ]);
    const app = window.__alterro;
    app.beginRun('deadhand', 'runandgun', 362, 'hard');
    const { game, stage } = app;
    const test = game.playerPos.clone();
    const radius = 0.55,
      margin = 0.6,
      cell = 0.1;
    const playerRoute = new FlowField(2 * (HALF_W - margin), 2 * (HALF_D - margin), cell);
    const shaped = [12, 13].flatMap((room) => hullFor(room).cover);
    const results = [];
    for (const room of [12, 13, 12, 13, 14]) {
      game.loadRoom(room, false);
      const hull = hullFor(room);
      const cover = hull?.cover ?? [];
      if (stage.floor.geometry !== (hull?.deck ?? stage.rectangularDeck))
        throw Error('Wrong floor after entering room ' + room);
      for (const obstacle of shaped) {
        const present = cover.includes(obstacle);
        if (
          game.obstacles.filter((o) => o === obstacle).length !== Number(present) ||
          game.solidObstacles.includes(obstacle) !== present ||
          game.gore.physics.cover.has(obstacle) !== present
        )
          throw Error('Stale or missing hull collider in room ' + room);
      }
      if (!hull) continue;

      // Check pathfinding twice. Enemies use the live flow field. For the
      // player also require a continuous route using their larger radius.
      const { flow, playerPos, obstacles } = game;
      // Include a half-cell diagonal so even the corners of a traversed
      // cell clear the furniture and hull.
      playerRoute.setObstacles(obstacles, radius + Math.SQRT1_2 * cell);
      playerRoute.compute(playerPos.x, playerPos.z);
      const exit = -HALF_D + 1;
      const inside = (pos, r) => cover.some((o) => Math.hypot(pos.x - o.x, pos.z - o.z) < r + o.r);
      const stats = {
        room,
        triangles: (hull.deck.index.count + hull.wall.index.count) / 3,
        blockedExit: !playerRoute.dirAt(0, exit) || !flow.dirAt(0, exit),
        unreachable: flow.walkable.reduce((n, open, i) => n + (open && !Number.isFinite(flow.dist[i])), 0),
        spawnOverlaps:
          game.enemies.filter((e) => inside(e.pos, e.radius)).length +
          game.destructibles.filter((d) => inside(d.pos, d.r)).length,
        corners: 0,
        minGap: Infinity,
        maxGap: -Infinity,
      };
      // The floor is a triangle fan. Its local Y points north. Sample each
      // sloping segment at the joints and in between, pushing 8cm into it.
      const vertices = hull.deck.attributes.position;
      const corners = new Set();
      for (let i = 1; i < vertices.count; i++) {
        const j = i + 1 < vertices.count ? i + 1 : 1;
        const x = vertices.getX(i),
          z = -vertices.getY(i);
        const dx = vertices.getX(j) - x,
          dz = -vertices.getY(j) - z;
        if (Math.abs(dx * dz) < 1e-6) continue;
        corners.add(Math.sign(x) * 2 + Math.sign(z));
        const length = Math.hypot(dx, dz);
        const nx = -dz / length,
          nz = dx / length;
        for (let k = 0; k <= 16; k++) {
          const px = x + (dx * k) / 16,
            pz = z + (dz * k) / 16;
          test.set(px + nx * (radius - 0.08), 0, pz + nz * (radius - 0.08));
          constrain(test, radius, obstacles, margin);
          const gap = nx * (test.x - px) + nz * (test.z - pz);
          stats.minGap = Math.min(stats.minGap, gap);
          stats.maxGap = Math.max(stats.maxGap, gap);
        }
      }
      stats.corners = corners.size;
      results.push(stats);
    }
    return results;
  });
  console.table(rows);
  assert.deepEqual(
    rows.map((s) => s.room),
    [12, 13, 12, 13],
  );
  for (const s of rows) {
    assert.ok(s.triangles <= 2000, 'Hull triangle budget');
    assert.equal(s.corners, 4);
    assert.equal(s.blockedExit, false);
    assert.equal(s.unreachable, 0);
    assert.equal(s.spawnOverlaps, 0);
    assert.ok(s.minGap >= 0.55, 'Player body crosses the deck edge');
    // The four reactor lamp posts deliberately project into the deck.
    assert.ok(s.maxGap < (s.room === 12 ? 1.16 : 0.65), 'Invisible obstruction inside the deck');
  }
});
