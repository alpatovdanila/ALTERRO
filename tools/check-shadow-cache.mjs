import assert from 'node:assert/strict';
import { play } from './harness.mjs';

// Use one fixed simulation tick for each A/B pair. Count the directional
// shadow draws only, independently of AO, bloom and the visible geometry.
await play({ width: 960, height: 540 }, true, async (page) => {
  const { rows, compiles, checks } = await page.evaluate(() => {
    const a = window.__alterro;
    a.beginRun('overload', 'runandgun', 65318, 'hard');
    const s = a.stage,
      g = a.game,
      r = s.renderer,
      gl = r.getContext();
    s.setPreset('performance', 'off');
    const shadow = s.key.shadow,
      cache = s.sceneryShadows;
    const rows = [],
      checks = [];
    const start = window.compiles;
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    const frames = [0, 1].map(() => new Uint8Array(4 * w * h));
    const depths = [0, 1].map(() => new Uint8Array(4 * 2048 * 2048));
    const words = depths.map((bytes) => new Uint32Array(bytes.buffer));
    const direct = r.renderBufferDirect,
      maps = r.shadowMap.render,
      matrices = shadow.updateMatrices;
    let counts;
    r.renderBufferDirect = function (camera, scene, geometry, material, mesh, group) {
      const before = r.info.render.triangles;
      direct.call(this, camera, scene, geometry, material, mesh, group);
      if (camera !== shadow.camera || !counts) return;
      counts.triangles += r.info.render.triangles - before;
      counts[s.fixedCasters.has(mesh) ? 'fixed' : 'moving']++;
    };
    function check(ok, label) {
      if (!ok) throw Error(label);
    }
    function render(slot) {
      counts = { fixed: 0, moving: 0, triangles: 0 };
      s.render();
      const result = counts;
      counts = null;
      check(maps === r.shadowMap.render && matrices === shadow.updateMatrices, 'Leaked shadow hook');
      check(
        cache.fixed.every((mesh) => mesh.castShadow),
        'Fixed caster flag lost',
      );
      if (slot !== undefined) {
        const map = shadow.map;
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, frames[slot]);
        r.readRenderTargetPixels(map, 0, 0, map.width, map.height, depths[slot]);
      }
      check(gl.getError() === gl.NO_ERROR && !gl.isContextLost(), 'Shadow framebuffer error');
      return result;
    }
    // At an equal-depth tie either submission order can win. Decode Three's
    // packed channels in units of 24-bit depth, allowing two units of rounding.
    function unpack(bytes, i) {
      return bytes[i] * 65536 + bytes[i + 1] * 256 + bytes[i + 2] + bytes[i + 3] / 255;
    }
    function depthChanges() {
      let changed = 0;
      const end = shadow.map.width * shadow.map.height;
      for (let i = 0; i < end; i++) {
        if (words[0][i] === words[1][i]) continue;
        if (Math.abs(unpack(depths[0], i * 4) - unpack(depths[1], i * 4)) > 2) changed++;
      }
      return changed;
    }
    function frameChanges() {
      let changed = 0;
      for (let i = 0; i < frames[0].length; i += 4) {
        for (let c = i; c < i + 3; c++) {
          if (Math.abs(frames[0][c] - frames[1][c]) <= 2) continue;
          changed++;
          break;
        }
      }
      return changed;
    }
    function compare(label, expectMotion = false) {
      const warm = render(0);
      check(cache.enabled && cache.cache && shadow.map.width === 2048, label + ' cache inactive');
      check(warm.fixed === 0 && warm.moving > 0, label + ' incorrect live caster set');
      if (expectMotion) check(depthChanges() > 50, label + ' stale map after motion');
      cache.enabled = false;
      const stock = render(1);
      check(!cache.cache && stock.fixed > 0 && stock.moving === warm.moving, label + ' missing reference');
      rows.push({
        label,
        savedCalls: stock.fixed,
        savedTriangles: stock.triangles - warm.triangles,
        movingCalls: warm.moving,
        depthErrors: depthChanges(),
        imageErrors: frameChanges(),
      });
      // Exercise invalidation of an existing cache on the next change.
      cache.enabled = true;
      const cold = render();
      check(cold.fixed === stock.fixed && cold.moving === stock.moving, label + ' incorrect first bake');
    }
    function slider(id, value) {
      const input = document.getElementById('look-' + id);
      input.value = String(value);
      input.dispatchEvent(new Event('input'));
    }
    try {
      for (let room = 1; room <= 15; room++) {
        if (room !== 1) g.loadRoom(room, false);
        g.invulnT = 99;
        g.playerPos.set(0, 0, 4);
        s.snapCamera(4);
        a.step(3);
        compare('room ' + room);
      }

      g.loadRoom(4, false);
      g.playerPos.set(0, 0, 4);
      s.snapCamera(4);
      a.step(3);
      render(1);
      const actor = g.actors.playerMesh.root;
      actor.position.x += 3;
      compare('moving player', true);
      s.setDoorOpen(true);
      s.update(0.3, 0, 4);
      compare('opening door', true);
      s.update(0.32, 0, 4);
      check(!s.doorSlab.visible, 'Door did not retract');
      compare('open door', true);

      for (const [id, value] of [['azimuth', -116], ['elevation', -40], ['elevation', 40], ['a'], ['b']]) {
        if (value === undefined) document.getElementById('look-' + id).click();
        else slider(id, value);
        const label = id + (value === undefined ? '' : ' ' + value);
        const first = render();
        check(first.fixed > 0 && first.moving > 0, label + ' missing rebake');
        compare(label, true);
      }
      slider('ambient', 0.6);
      compare('fill only');

      for (const [preset, desktop] of [
        ['light', 'balanced'],
        ['mobile', 'performance'],
      ]) {
        let disposed = false;
        cache.cache.addEventListener('dispose', () => (disposed = true));
        s.setPreset(preset, 'off');
        const first = render(0);
        check(disposed && !cache.cache && shadow.map.width === 1024, preset + ' retained desktop target');
        check(first.fixed > 0 && !first.moving, preset + ' baked dynamic casters');
        actor.position.x -= 2;
        const steady = render(1);
        check(!steady.fixed && !steady.moving && depthChanges() === 0, preset + ' redrew fixed map');
        slider('azimuth', preset === 'light' ? 43 : -35);
        const changed = render(1);
        check(changed.fixed && !changed.moving && depthChanges() > 50, preset + ' stale after rotation');
        check(!render().triangles && !cache.cache, preset + ' unexpected shadow work');
        checks.push(preset);
        s.setPreset(desktop, 'off');
        render();
        compare('return to ' + desktop);
      }
    } finally {
      r.renderBufferDirect = direct;
    }
    return { rows, compiles: window.compiles - start, checks };
  });
  console.table(rows);
  for (const row of rows) {
    assert(row.savedTriangles > 0 && row.savedCalls > 0, row.label + ' saved no shadow draws');
    assert(row.depthErrors <= 4, row.label + ' cached shadow differs from live PCF');
    assert(row.imageErrors <= 10, row.label + ' cached frame differs from live shading');
  }
  assert.deepEqual(checks, ['light', 'mobile']);
  assert.equal(compiles, 0, 'Shadow cache triggered shader compilation');
});
