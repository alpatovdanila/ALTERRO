import assert from 'node:assert/strict';
import { play } from './harness.mjs';

// Inspect the exported vertices rather than the bounding boxes. A rotated
// box below the floor can still contain a perfectly grounded claw or toe.
// Ignore the decal and particle layers and intentional entry/death motion.
await play({ width: 960, height: 540 }, true, async (page) => {
  const rows = await page.evaluate(async () => {
    const [{ buildPlayer, buildEnemy }, { animateEnemy }, { ENEMIES, BILE, SHOCK }] = await Promise.all([
      import('/src/render/meshes.ts'),
      import('/src/render/animate.ts'),
      import('/src/data/enemies.ts'),
    ]);

    // Test decoded Draco attributes on the playable rig. If a material
    // boundary loses its split, interpolating the packed byte generates
    // unrelated finishes along the entire triangle.
    function inspect(id, root) {
      const finishes = new Set();
      let triangles = 0;
      root.traverseVisible((mesh) => {
        if (!mesh.isMesh) return;
        const { geometry: g, material: m } = mesh;
        const { color, finish, uv, position, normal } = g.attributes;
        const count = (g.index ?? position).count;
        triangles += count / 3;
        if (!m.isMeshStandardMaterial || !m.vertexColors) return;
        if (normal?.count !== position.count || color?.count !== position.count)
          throw Error(id + ' has missing normals or vertex paint');
        if (id === 'marine') {
          if (finish?.count !== position.count || uv?.count !== position.count)
            throw Error('Marine missing trim or surface data');
          for (let i = 0; i < finish.count; i++)
            finishes.add([finish.getX(i), finish.getY(i), finish.getZ(i)].join('/'));
        } else {
          if (color.itemSize !== 4) throw Error(id + ' lost its surface channel');
          const code = (i) => Math.round(color.getW(g.index ? g.index.getX(i) : i) * 255);
          for (let i = 0; i < count; i += 3) {
            const f = code(i);
            if (f === 255 || f !== code(i + 1) || f !== code(i + 2))
              throw Error(id + ' has a missing or interpolated finish');
            finishes.add(f);
          }
        }
      });
      return { triangles, finishes: finishes.size };
    }

    function sweep(id, actor, pose) {
      actor.root.position.setScalar(0);
      let minimum = Infinity,
        maximum = -Infinity,
        part = '',
        sample = 0;
      const count = 360;
      for (let frame = 0; frame < count; frame++) {
        pose(frame, frame / 60);
        actor.root.updateMatrixWorld(true);
        let floor = Infinity;
        actor.root.traverseVisible((mesh) => {
          if (!mesh.isMesh || mesh.layers.mask !== 1) return;
          const m = mesh.matrixWorld.elements,
            p = mesh.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const y = m[1] * p.getX(i) + m[5] * p.getY(i) + m[9] * p.getZ(i) + m[13];
            floor = Math.min(floor, y);
            if (y < minimum) {
              minimum = y;
              part = mesh.parent.name;
              sample = frame;
            }
          }
        });
        maximum = Math.max(maximum, floor);
      }
      return { id, ...inspect(id, actor.root), count, minimum, maximum, part, sample };
    }

    const player = buildPlayer(0x85ecff, 'twinbarrel');
    const rows = [
      sweep('marine', player, (frame) => {
        player.pose({
          dt: 1 / 60,
          moving: frame >= 45 && frame < 295,
          sprint: frame > 200 ? 1.55 : 1,
          recoil: 0.14 * Math.exp((-11 * (frame % 20)) / 60),
          windup: frame > 250 ? 0.4 : 0,
        });
      }),
    ];
    player.dispose();
    for (const def of Object.values(ENEMIES)) {
      const mesh = buildEnemy(def);
      const windup =
        def.behavior === 'shocker' ? SHOCK.windup : def.behavior === 'ranged' ? BILE.grow + BILE.hold : 0.9;
      rows.push(
        sweep(def.id, mesh, (frame, time) => {
          const k = Math.floor(frame / 60);
          const left = 1 - (frame % 60) / 59;
          animateEnemy(
            {
              mesh,
              def,
              bileFan: def.behavior === 'ranged',
              state: ['chase', 'chase', 'windup', 'lunge', 'recover', 'chase'][k],
              stateT: left * (k === 2 ? windup : 1.2),
              animSpeed: k === 1 || k === 3 ? 1 : 0,
              walkPhase: 7 * time,
              boss: {
                phase2: k >= 3,
                attack: ['idle', 'charge-warn', 'charging', 'slam-warn', 'idle', 'slam-warn'][k],
                attackT: 0.8 * left,
              },
            },
            time,
          );
        }),
      );
      mesh.release();
    }
    return rows;
  });
  console.table(rows);
  for (const row of rows) {
    assert(row.triangles > 0 && row.triangles <= 15000, row.id + ' outside triangle budget');
    assert(row.finishes >= (row.id === 'marine' ? 10 : 4), row.id + ' lost surface variation');
    assert(row.minimum >= 0, `${row.id} crossed the deck at frame ${row.sample} (${row.part})`);
    assert(row.maximum < 0.025, `${row.id} lifted off the deck`);
  }
});
