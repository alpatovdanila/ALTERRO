import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { play } from './harness.mjs';
import { propLimits } from './pack/budgets.mjs';

// Each entry names the Blender pieces that should be visible in every
// arrangement of this room. Counts are minima for repeated set dressing.
const expected = [
  {},
  { CinderTree: 2, Hatchback: 1, StreetBin: 2, StreetLamp: 2 },
  { DropBell: 1, HullRib: 2, Parachute: 1 },
  { AirCart: 1 },
  { LiftTruck: 1 },
  { CryoCrate: 1 },
  { Quilt: 6, KitBag: 2, BunkLamp: 3 },
  { TeaUrn: 3, Supper: 6 },
  { Heliotrope: 1 },
  { Governor: 1, Sleeve: 9, Plunger: 9, Manometer: 3 },
  { Shroud: 1, Impeller: 1, Sleeve: 15, Plunger: 15, Manometer: 5, DuctGrille: 3, DuctRotor: 3 },
  { Chiller: 5, Rime: 6 },
  { LeadCase: 2, ControlRod: 5 },
  { NavStand: 1, Meridian: 2, Globe: 1 },
  { HotRound: 11, ColdRound: 8 },
  { LoadClaw: 1 },
];

await play({ width: 960, height: 540 }, true, async (page) => {
  const report = await page.evaluate(
    async ({ expected, limits }) => {
      const [{ layoutCount }, { looseProps }, T] = await Promise.all([
        import('/src/render/scene.ts'),
        import('/src/game/cover.ts'),
        import('/node_modules/three/build/three.module.js'),
      ]);
      const a = window.__alterro;
      a.beginRun('deadhand', 'twinbarrel', 562, 'hard');
      const stage = a.stage,
        game = a.game;
      const buildRoom = stage.buildRoom.bind(stage);
      const floor = stage.scene.children.find((g) => g.children.some((o) => o.material === stage.floorMat));
      const checks = [],
        issues = new Set(),
        plans = new Set(),
        materials = {};
      const cast = new Set(Object.keys(limits));
      const grounded = new Set([
        'CinderTree',
        'Hatchback',
        'StreetBin',
        'StreetLamp',
        'DropBell',
        'Parachute',
        'AirCart',
        'LiftTruck',
        'CryoCrate',
        'LeadCase',
        'NavStand',
      ]);
      const spinning = new Set(['Governor', 'Impeller', 'Meridian', 'Globe', 'LoadClaw', 'DuctRotor']);
      let variant;
      // Force the fixed layout but keep the real placement of loose props.
      stage.buildRoom = (random, opts) => buildRoom(random, opts, variant);
      function triangles(root) {
        let total = 0;
        root.traverseVisible((o) => {
          if (!o.isMesh && !o.isSprite) return;
          const g = o.geometry,
            count = (g.index ?? g.attributes.position).count;
          const draw = Math.max(0, Math.min(count - g.drawRange.start, g.drawRange.count));
          total += Math.floor(draw / 3) * (o.isInstancedMesh ? o.count : 1);
        });
        return total;
      }
      function checkPaint(mesh) {
        const { name, geometry, material } = mesh;
        if (
          material.defines?.CAST_PALETTE !== 1 ||
          !material.vertexColors ||
          !material.isMeshStandardMaterial
        )
          issues.add(name + ' lost its PBR material');
        if (materials[name]) return;
        const { position: p, normal, color, uv } = geometry.attributes;
        if (name === 'Hatchback' || name === 'LiftTruck') {
          const size = new T.Box3().setFromBufferAttribute(p).getSize(new T.Vector3());
          if (name === 'Hatchback' && (size.x < 3.9 || size.x > 4.1 || size.y < 1.5 || size.y > 1.77))
            issues.add(name + ' compact car out of scale beside 1.865m crew');
          if (name === 'LiftTruck' && size.y < 2.2) issues.add(name + ' cab too small for crew');
        }
        if (![normal, color, uv].every((v) => v?.count === p.count))
          throw Error('Missing vertex data on ' + name);
        const finishes = new Set(),
          colors = new Set(),
          substrates = new Set();
        if (color.itemSize !== 4) issues.add(name + ' missing substrate channel');
        for (let i = 0; i < p.count; i++) {
          const u = uv.getX(i),
            v = uv.getY(i),
            rgb = [color.getX(i), color.getY(i), color.getZ(i)];
          if (!(u >= -4 && u <= 1.001 && v >= -0.001 && v <= 1.001 && rgb.every((x) => x >= 0 && x <= 1.001)))
            issues.add(name + ' has invalid paint data');
          const code = 8 * color.getW(i),
            tile = Math.floor(code);
          if (![0, 1, 3, 4, 6, 7].includes(tile) || Math.abs(code - tile - 0.5) > 0.025)
            issues.add(name + ' invalid substrate ID');
          substrates.add(tile);
          finishes.add(u.toFixed(2) + '/' + v.toFixed(2));
          colors.add(rgb.map((x) => x.toFixed(2)).join('/'));
        }
        // Discrete IDs must be constant across each triangle.
        const { index } = geometry;
        for (let i = 0; i < (index ?? p).count; i += 3) {
          const id = (j) => color.getW(index ? index.getX(j) : j);
          if (id(i) !== id(i + 1) || id(i) !== id(i + 2)) issues.add(name + ' blends different substrates');
        }
        const tris = triangles(mesh);
        if (tris <= 0 || tris > limits[name]) issues.add(name + ' has ' + tris + ' triangles');
        materials[name] = {
          colors: colors.size,
          finishes: finishes.size,
          tris,
          tiles: [...substrates].sort(),
        };
        if (colors.size < 2 || finishes.size < 2) issues.add(name + ' lost paint variation');
      }
      const localBounds = new WeakMap();
      function bounds(o, mat) {
        const geo = o.geometry;
        if (!localBounds.has(geo)) {
          const box = new T.Box3().setFromBufferAttribute(geo.attributes.position);
          if (geo.userData.spindle && !box.equals(geo.boundingBox))
            issues.add('Outdated bounds on ' + geo.name);
          localBounds.set(geo, box);
        }
        return localBounds.get(geo).clone().applyMatrix4(mat);
      }
      // Broad phase in world space. Check actual triangle edges in both
      // directions for strict crossings. Flush faces are normal seated parts.
      const ray = new T.Ray(),
        hit = new T.Vector3();
      function pierces(a, b, t) {
        ray.origin.copy(a);
        ray.direction.subVectors(b, a);
        const length = ray.direction.length();
        if (length < 0.0006) return false;
        ray.direction.divideScalar(length);
        if (!ray.intersectTriangle(t.a, t.b, t.c, false, hit)) return false;
        const d = hit.distanceTo(a);
        return d > 0.0003 && d < length - 0.0003;
      }
      function crosses(a, b) {
        return pierces(a.a, a.b, b) || pierces(a.b, a.c, b) || pierces(a.c, a.a, b);
      }
      function surface(part) {
        if (part.faces) return part.faces;
        const { geometry: g } = part.mesh,
          pos = g.attributes.position;
        const v = Array.from({ length: pos.count }, (_, i) =>
          new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(part.mat),
        );
        const faces = [];
        for (let i = 0; i < (g.index ?? pos).count; i += 3) {
          const p = (j) => v[g.index ? g.index.getX(j) : j];
          const triangle = new T.Triangle(p(i), p(i + 1), p(i + 2));
          faces.push({ triangle, box: new T.Box3().setFromPoints([triangle.a, triangle.b, triangle.c]) });
        }
        return (part.faces = faces);
      }
      const overlap = new T.Box3();
      function intersect(a, b) {
        overlap.copy(a.box).intersect(b.box);
        for (const axis of ['x', 'y', 'z']) if (overlap.max[axis] - overlap.min[axis] < 0.0003) return false;
        const aa = surface(a),
          bb = surface(b);
        for (const f of aa)
          if (f.box.intersectsBox(b.box))
            for (const g of bb)
              if (
                f.box.intersectsBox(g.box) &&
                (crosses(f.triangle, g.triangle) || crosses(g.triangle, f.triangle))
              )
                return true;
        return false;
      }
      const point = (v) =>
        v
          .toArray()
          .map((x) => x.toFixed(3))
          .join(',');
      const name = (part) => part.mesh.name || part.mesh.geometry.name || part.mesh.geometry.type;
      function mount(a, b) {
        // The rotating globe rides on a spindle. The hook and cable meet
        // in a socket. Both joints must stay on the rotation axis.
        const x = name(a),
          y = name(b);
        if (x === 'NavStand' && y === 'Globe') return mount(b, a);
        if (x === 'DropBell' && y === 'Parachute')
          return hit.y < 0.2 && a.mesh.worldToLocal(hit.clone()).z > 0;
        if ((x === 'Globe' && y === 'NavStand') || (x === 'LoadClaw' && y === 'Stem')) {
          const p = a.mesh.worldToLocal(hit.clone());
          return Math.hypot(p.x, p.z) < 0.07 && (x === 'Globe' ? p.y < -0.29 : p.y > -0.005);
        }
        if (x === 'KitBag' && y === 'Trim') return hit.y <= 1.591 && hit.y >= 1.586;
        if (x === 'Chiller' && y === 'Spindle') return Math.abs(hit.y - 1.94) < 0.0003;
        if (x === 'Rime' && y === 'Spindle') return hit.y > 0.27 && hit.y < 0.72;
        if (x === 'LeadCase' && y === 'ControlRod') return Math.abs(hit.y - 0.761) < 0.0003;
        // Roots and debris in the outdoor impact crater are buried.
        if (x === 'HullRib' && y === 'BufferGeometry') return hit.y < 0 && Math.abs(hit.x) > 12;
        if (['CinderTree', 'Hatchback', 'DropBell'].includes(x)) {
          return (y === 'Scree' && b.box.max.y < 0.14) || (x === 'CinderTree' && y === 'Blade');
        }
        return false;
      }
      // At rest, check for a solid mounting surface within 12 mm. Both
      // celestial rings are suspended. Plungers move inside open sleeves.
      function seated(part, all) {
        const key = name(part);
        if (grounded.has(key) || ['Meridian', 'Plunger', 'DuctGrille', 'HullRib'].includes(key)) return true;
        const d = new T.Vector3(0, -1, 0);
        if (key === 'Manometer') d.set(0, 0, -1);
        if (key === 'Rime') d.set(0, 0, -1);
        if (key === 'LoadClaw') d.set(0, 1, 0);
        if (['Manometer', 'Shroud', 'Impeller'].includes(key)) d.transformDirection(part.mat);
        const mat = part.mat.clone(),
          probe = 0.012;
        mat.elements[12] += probe * d.x;
        mat.elements[13] += probe * d.y;
        mat.elements[14] += probe * d.z;
        const trial = { mesh: part.mesh, mat, box: bounds(part.mesh, mat) };
        return all.some(
          (other) => other !== part && trial.box.intersectsBox(other.box) && intersect(trial, other),
        );
      }
      for (let n = 1; n < expected.length; n++)
        for (variant = 0; variant < layoutCount(n); variant++) {
          game.loadRoom(n, false);
          const id = n + '.' + variant;
          if (plans.has(stage.roomGroup)) issues.add(id + ' repeats an earlier layout');
          plans.add(stage.roomGroup);
          const meshes = [],
            counts = {},
            contact = new Map(),
            heights = {};
          const animated = new Set();
          for (const entry of [...stage.spins, ...stage.sways, ...stage.pistons])
            entry.o.traverse((o) => animated.add(o));
          const fixed = [floor, stage.roomGroup, stage.shellGroup];
          // The explosive racks are already children of the room. Include
          // only loose items on the scene root, never double-count a rack.
          const loose = game.destructibles.map((d) => d.mesh).filter((o) => o.parent === stage.scene);
          const staticCount = fixed.reduce((sum, o) => sum + triangles(o), 0);
          const total = loose.reduce((sum, o) => sum + triangles(o), staticCount);
          const reserve = Object.values(looseProps)
            .flat()
            .reduce((sum, o) => sum + triangles(o), staticCount);
          if (reserve > 250000 || total > 250000) issues.add(id + ' exceeds the scenery budget');
          for (const root of [...fixed, ...loose]) {
            root.updateMatrixWorld(true);
            root.traverseVisible((o) => {
              if (!o.isMesh || o.layers.mask !== 1) return;
              if (cast.has(o.name)) {
                counts[o.name] = (counts[o.name] ?? 0) + 1;
                checkPaint(o);
                if (spinning.has(o.name) && !stage.spins.some((s) => s.o === o && s.speed !== 0))
                  issues.add(id + ' no rotation on ' + o.name);
              }
              if (o.material === stage.floorMat || o.material.transparent) return;
              for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
                const mat = o.matrixWorld.clone();
                if (o.isInstancedMesh) {
                  const temp = new T.Matrix4();
                  o.getMatrixAt(i, temp);
                  mat.multiply(temp);
                }
                meshes.push({ mesh: o, mat, box: bounds(o, mat), index: meshes.length });
              }
            });
          }
          for (const [name, count] of Object.entries(expected[n]))
            if (!(counts[name] >= count)) issues.add(id + ' missing ' + name + ' x' + count);
          const models = meshes.filter((p) => cast.has(p.mesh.name));
          for (const part of models)
            if (!seated(part, meshes))
              issues.add(
                id +
                  ' unsupported ' +
                  name(part) +
                  ' at ' +
                  point(part.mesh.getWorldPosition(new T.Vector3())),
              );
          const moving = meshes.filter((p) => animated.has(p.mesh));
          const movers = models.filter((p) => animated.has(p.mesh));
          const spins = stage.spins.filter((s) => spinning.has(s.o.name));
          const steps = spins.length ? 60 : 0;
          const dt = steps ? (Math.PI * 2) / Math.min(...spins.map((s) => Math.abs(s.speed))) / steps : 0;
          const rotation = spins.map((s) => s.o.quaternion.clone());
          const plungers = stage.pistons.map(() => [Infinity, -Infinity]);
          for (let frame = 0; frame <= steps; frame++) {
            if (frame) {
              stage.update(dt, 0);
              stage.roomGroup.updateMatrixWorld(true);
              for (const p of moving) {
                p.mat.copy(p.mesh.matrixWorld);
                p.box = bounds(p.mesh, p.mat);
                p.faces = null;
              }
            }
            if (frame === steps / 4)
              spins.forEach((s, i) => {
                if (s.o.quaternion.angleTo(rotation[i]) < 0.1) issues.add(id + ' static ' + s.o.name);
              });
            stage.pistons.forEach(({ o }, i) => {
              const r = plungers[i];
              r[0] = Math.min(r[0], o.position.y);
              r[1] = Math.max(r[1], o.position.y);
            });
            for (const part of frame ? movers : models) {
              const { mesh } = part;
              const min = new T.Box3().setFromObject(mesh, true).min.y;
              const key = mesh.name;
              heights[key] = Math.min(heights[key] ?? Infinity, min);
              if (
                !Number.isFinite(min) ||
                min <
                  (key === 'CinderTree'
                    ? -0.24
                    : key === 'HullRib'
                      ? -0.56
                      : key === 'DuctRotor'
                        ? -0.871
                        : key === 'DuctGrille'
                          ? -1.041
                          : -0.003) ||
                (grounded.has(key) && min > 0.02)
              )
                issues.add(id + ' ' + key + ' deck clearance ' + min.toFixed(4));
              if (key === 'LoadClaw' && min < 2) issues.add(id + ' swinging claw obstructs combat');
              if (key === 'DuctGrille' && Math.abs(part.box.max.y - 0.015) > 0.002)
                issues.add(id + ' raised grate');
              if (key === 'DuctRotor' && part.box.max.y > -0.2) issues.add(id + ' rotor reaches grate');
              if (
                key === 'Plunger' &&
                !models.some(
                  (p) =>
                    name(p) === 'Sleeve' &&
                    p.mesh.parent === mesh.parent &&
                    p.mesh.position.x === mesh.position.x &&
                    min <= p.box.max.y - 0.03,
                )
              )
                issues.add(id + ' plunger left its sleeve');
              for (const other of meshes) {
                if (other === part || !part.box.intersectsBox(other.box)) continue;
                if (other.index < part.index && (frame ? movers : models).includes(other)) continue;
                if (!intersect(part, other)) continue;
                const pair = [part.index, other.index].sort((a, b) => a - b).join('/');
                const where = name(part) + ' vs ' + name(other) + ' at ' + point(hit);
                if (!contact.has(pair)) contact.set(pair, where);
                if (!mount(part, other)) issues.add(id + ' ' + contact.get(pair));
              }
            }
          }
          if (n === 9 || n === 10) {
            if (plungers.length !== (n === 9 ? 9 : 12)) issues.add(id + ' wrong number of operating pistons');
            if (plungers.some(([lo, hi], i) => hi - lo < 0.9 * stage.pistons[i].amp))
              issues.add(id + ' incomplete piston travel');
          }
          checks.push({
            id,
            total,
            reserve,
            counts,
            heights,
            frames: steps + 1,
            plungers,
            contact: [...contact.values()],
          });
        }
      for (const n of cast) if (!(n in materials)) issues.add('No instances of ' + n);
      if (new Set(Object.values(materials).flatMap((m) => m.tiles)).size !== 6)
        issues.add('Missing substrate tiles');
      return { checks, materials, issues: [...issues] };
    },
    { expected, limits: propLimits },
  );
  await mkdir('shots', { recursive: true });
  await writeFile('shots/scenery.json', JSON.stringify(report, null, 2));
  console.table(
    report.checks.map(({ id, total, reserve, counts, frames, contact }) => ({
      layout: id,
      triangles: total,
      withReserve: reserve,
      castings: Object.values(counts).reduce((a, b) => a + b, 0),
      frames,
      contacts: contact.length,
    })),
  );
  assert.equal(report.checks.length, 21);
  assert.deepEqual(report.issues, []);
});
