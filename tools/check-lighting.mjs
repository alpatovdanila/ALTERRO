import assert from 'node:assert/strict';
import { play } from './harness.mjs';

// Compare the same camera and tick under different rigs. Read final sRGB
// pixels after fog, bloom and tone mapping, without the separate HTML HUD.
await play({ width: 960, height: 540 }, true, async (page) => {
  const result = await page.evaluate(() => {
    const a = window.__alterro;
    a.beginRun('overload', 'runandgun', 65318, 'hard');
    const s = a.stage,
      c = s.camera,
      g = a.game;
    const gl = s.renderer.getContext();
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    const bytes = new Uint8Array(w * h * 4);
    const compiles = window.compiles;

    function measure() {
      s.render();
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      const histogram = new Uint32Array(256);
      let centre = 0,
        total = 0,
        pixels = 0;
      for (let y = 0; y < h; y += 2)
        for (let x = 0; x < w; x += 2) {
          const i = 4 * (y * w + x);
          const light = Math.round(bytes[i] * 0.2126 + bytes[i + 1] * 0.7152 + bytes[i + 2] * 0.0722);
          histogram[light]++;
          if (Math.abs(x - w / 2) < 8 && Math.abs(y - h / 2) < 8) {
            centre += light;
            pixels++;
          }
          total++;
        }
      function percentile(fraction) {
        let n = 0;
        return histogram.findIndex((count) => (n += count) >= fraction * total);
      }
      return { median: percentile(0.5), highlight: percentile(0.97), centre: centre / pixels };
    }

    function frame(room) {
      if (room !== 1) g.loadRoom(room);
      g.invulnT = 99;
      g.playerPos.set(0, 0, 4);
      s.snapCamera(4);
      a.step(3);
      return measure();
    }

    const rooms = [];
    for (let room = 1; room <= 15; room++) {
      const { median, highlight } = frame(room);
      const lamps = s.scene.children.filter((l) => l.isSpotLight && l.intensity > 0);
      const suit = s.suitLight;
      const carried =
        !!suit &&
        suit.visible &&
        suit.intensity > 0 &&
        Math.hypot(suit.position.x - g.playerPos.x, suit.position.z - g.playerPos.z) < 1;
      rooms.push({ room, median, highlight, spots: lamps.length, carried });
    }

    // Sample one circle on the engine-room deck. Move only the render clock
    // by half a blade spacing. An inanimate projected decal would fail here.
    frame(9);
    c.position.set(-3.25, 21, 8);
    c.lookAt(-3.25, 0, 1.35);
    function fanRing() {
      measure();
      const point = c.position.clone();
      return Array.from({ length: 60 }, (_, i) => {
        const phase = (i * Math.PI) / 30;
        point.set(-3.25 + 4.4 * Math.cos(phase), 0, 1.35 + 4.4 * Math.sin(phase)).project(c);
        const x = Math.floor(((point.x + 1) * w) / 2);
        const y = Math.floor(((point.y + 1) * h) / 2);
        return bytes[4 * (y * w + x) + 1];
      });
    }
    const before = fanRing();
    s.elapsed += 1.93;
    const moved = fanRing().filter((light, i) => Math.abs(light - before[i]) > 18).length;
    s.elapsed -= 1.93;
    // Visit a cached layout twice. The fixture slots are shared with the
    // menu, and a live blackout beam must never survive the transition.
    const blackout = frame(3);
    const noon = frame(8);
    c.position.set(0, 1.64, 4);
    c.lookAt(8.22, 16.8, -14.55);
    const sun = measure();
    g.loadRoom(3);
    a.step(2);
    c.position.set(0, 1.64, 4);
    c.lookAt(8.22, 16.8, -14.55);
    const ceiling = measure();
    s.clearRoom();
    s.matchLights();
    const stillOn = s.scene.children.filter((l) => l.isSpotLight && l.intensity > 0).length;
    return { rooms, moved, blackout, noon, sun, ceiling, stillOn, extraCompiles: window.compiles - compiles };
  });
  const { rooms, moved, blackout, noon, sun, ceiling, stillOn, extraCompiles } = result;
  console.table(rooms);
  console.log('Fan shadow moved over', moved, 'of 60 deck samples');
  console.log('Cached room and low-camera readings', { blackout, noon, sun, ceiling });
  for (const { room, median, highlight, spots, carried } of rooms) {
    const dark = room === 3 || room === 10;
    assert.equal(spots, dark ? 2 : room === 5 ? 1 : 0, 'Emergency beams in room ' + room);
    assert.equal(carried, dark, 'Suit lamp allocation in room ' + room);
    assert(median > 15 && highlight > median + 30, 'Lost contrast in room ' + room);
    if (dark) assert(noon.median > median + 40, 'Sunlight and blackout lost their contrast');
  }
  assert(noon.median > blackout.median + 40, 'Cached blackout and garden lighting');
  assert(sun.centre > 210 && ceiling.centre < 115, 'Deck camera could not distinguish the solar disk');
  assert(moved >= 15, 'Engine-room fan cast a static or missing shadow');
  assert.equal(stillOn, 0, 'Lamp left on after returning to the hangar');
  assert.equal(extraCompiles, 0, 'Lighting transition compiled a shader');
});
