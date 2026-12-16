import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { checkModels, limits } from './pack/budgets.mjs';
import { play } from './harness.mjs';

// Inspect the actual exported draw ranges (including submeshes on child bones).
const models = {};
const folder = 'public/models/';
await Promise.all(
  (await readdir(folder))
    .filter((f) => f.endsWith('.glb'))
    .map(async (file) => {
      const b = await readFile(folder + file);
      const doc = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
      const count = (index) => {
        const { mesh, children = [] } = doc.nodes[index];
        const parts = doc.meshes[mesh]?.primitives ?? [];
        return (
          parts.reduce((total, p) => {
            assert.equal(p.mode ?? 4, 4);
            assert(p.extensions?.KHR_draco_mesh_compression);
            return total + doc.accessors[p.indices ?? p.attributes.POSITION].count / 3;
          }, 0) + children.reduce((total, id) => total + count(id), 0)
        );
      };
      for (const id of doc.scenes[doc.scene].nodes) {
        const name = doc.nodes[id].name;
        assert(!models[name]);
        models[name] = { file, triangles: count(id), limit: limits[name] };
      }
    }),
);

const counts = checkModels(Object.fromEntries(Object.entries(models).map(([k, v]) => [k, v.triangles])));
const c = counts;
// Each part is a measured casting, matching the assembly recipes in zones.ts.
const assemblies = {
  marine: c.marine,
  shielded: c.shielded,
  fireRam: c.ram,
  chair: c.Trim * 2 + c.Stem + c.Washer,
  sideTable: c.Trim * 3,
  overturnedTable: c.Trim + 4 * c.Stem,
  messTable: c.Trim * 4,
  bench: c.Trim * 4,
  messSet: c.Trim * 12,
  tray: c.Trim,
  plate: c.Washer,
  bolt: c.Flare + c.Bolt + 2,
  plasma: 6,
};

// Independent draw count from Chrome, including indexed, instanced and
// fullscreen passes. Only the test page instruments GL, never the game.
function init() {
  const gl = WebGL2RenderingContext.prototype;
  for (const [name, offset, instances] of [
    ['drawArrays', 2],
    ['drawElements', 1],
    ['drawArraysInstanced', 2, 3],
    ['drawElementsInstanced', 1, 4],
  ]) {
    const draw = gl[name];
    gl[name] = function (...args) {
      const meter = window.meter;
      if (meter) {
        ++meter.calls;
        if (args[0] === this.TRIANGLES)
          meter.triangles += (args[offset] / 3) * (instances ? args[instances] : 1);
      }
      return draw.apply(this, args);
    };
  }
}
await play(
  { width: 1280, height: 720 },
  true,
  async (p) => {
    const { rooms, missile } = await p.evaluate(() => {
      const a = window.__alterro,
        s = a.stage;
      function frame(steps = 1) {
        window.meter = { triangles: 0, calls: 0 };
        a.step(steps);
        const measured = window.meter;
        window.meter = null;
        const { triangles, calls } = s.renderer.info.render;
        if (!calls || measured.triangles !== triangles || measured.calls !== calls)
          throw Error(JSON.stringify({ measured, triangles, calls }));
        return { triangles, calls };
      }
      function inspect(room) {
        const totals = {},
          seen = new Set();
        let geometry = 0;
        const add = (o) => {
          if (!o.isMesh && !o.isSprite) return;
          const g = o.geometry;
          const count = Math.max(
            0,
            Math.min(g.drawRange.count, (g.index ?? g.attributes.position).count - g.drawRange.start),
          );
          const each = Math.floor(count / 3),
            instances = o.isInstancedMesh ? o.count : 1;
          if (!instances || !each) return;
          const label = g.name || o.name || o.parent.name || g.type;
          const k = label + ' (' + each + ')';
          const data = (totals[k] ??= { label, each, instances: 0, total: 0 });
          data.instances += instances;
          data.total += each * instances;
          geometry += each * instances;
          seen.add(g.id);
        };
        for (const root of room
          ? [s.roomGroup, s.shellGroup, ...a.game.destructibles.map((d) => d.mesh)]
          : [s.hangar.root])
          root?.traverseVisible(add);
        const { triangles, calls } = frame();
        return {
          room,
          geometry,
          unique: seen.size,
          triangles,
          calls,
          parts: Object.values(totals).sort((a, b) => b.total - a.total),
        };
      }
      const result = [inspect(0)];
      a.beginRun('deadhand', 'twinbarrel', 562, 'hard');
      for (let n = 1; n <= 15; n++) {
        a.game.loadRoom(n);
        a.game.playerPos.set(0, 0, 0);
        s.snapCamera(0);
        a.step(2);
        result.push(inspect(n));
      }
      // Cold start at the centre, then ten seconds of active combat per room.
      // A separate run per sector avoids carryover from cards and previous waves.
      for (const entry of result.slice(1)) {
        a.beginRun('deadhand', 'twinbarrel', 562, 'nightmare');
        const g = a.game;
        g.events.onLevelUp = () => {};
        g.loadRoom(entry.room);
        g.playerPos.set(0, 0, 0);
        s.snapCamera(0);
        g.invulnT = 90;
        entry.combat = [];
        for (let sample = 0; sample < 21; sample++) {
          if (sample === 10) {
            g.ultCharge = g.ultChargeNeed;
            g.recovered = 1;
            a.input.ultimatePressed = true;
          }
          const metrics = frame(sample === 0 ? 3 : 30);
          entry.combat.push({ sample, enemies: g.enemies.length, bolts: g.shots.count, ...metrics });
        }
        entry.peak = Math.max(...entry.combat.map((f) => f.triangles));
      }
      return { rooms: result, missile: s.salvo.shells.geometry.index.count / 3 };
    });
    assert(missile > 0 && missile <= 112, 'Missile mesh exceeds its triangle budget');
    assemblies.missile = missile;
    const dir = 'shots';
    await mkdir(dir, { recursive: true });
    await writeFile(dir + '/geometry.json', JSON.stringify({ models, assemblies, rooms }, null, 2));
    console.log(
      Object.keys(models).length,
      'packed models. Level geometry incl. props and instancing vs all submitted passes',
    );
    for (const r of rooms) {
      console.log(r.room, r.geometry, r.triangles, r.calls, 'combat peak', r.peak ?? '-');
      if (r.room) assert(r.peak <= 255000, 'Combat sample exceeds 250k + 2% in room ' + r.room);
      assert(r.geometry < 110000, 'Environment too large in room ' + r.room);
      assert(r.triangles <= 250000, 'Fixed reference view exceeds 250k in room ' + r.room);
      if (r.room === 8) {
        const foliage = r.parts
          .filter((p) => p.label === 'Foliage' || p.label === 'Wall vines')
          .reduce((n, p) => n + p.total, 0);
        assert(foliage > 0 && foliage <= 22000);
      }
    }
    console.log('F3 counter matches WebGL across all 16 scenes.');
  },
  { init },
);
