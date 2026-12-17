import { play } from './harness.mjs';
import assert from 'node:assert/strict';

// Compare the actual WebGL output at two camera offsets and then two times.
// This is an isolated final draw. It replaces the level/background for measurement.
await play({ width: 1024, height: 576 }, true, async (p) => {
  const stats = await p.evaluate(() => {
    const a = window.__alterro;
    a.beginRun('deadhand', 'runandgun', 362);
    a.step(80);
    const s = a.stage,
      r = s.renderer,
      gl = r.getContext();
    const meshes = s.scene.children.filter((node) => node.material?.uniforms?.seconds);
    const heat = meshes.find((node) => node.material.uniforms.backdrop);
    // A repeating intensity ramp makes the shimmer visible without tying it
    // to the content or contrast of a particular floor texture.
    const tex = heat.material.uniforms.field.value;
    const pixels = Uint8Array.from({ length: 1024 * 576 }, (_, i) => (i % 16) * 16);
    const ramp = new tex.constructor(pixels, 1024, 576, tex.format);
    ramp.magFilter = ramp.minFilter = tex.magFilter;
    ramp.needsUpdate = true;
    s.effects.backdrop.value = ramp;
    const camera = s.camera.clone();
    camera.layers.set(1);
    const scene = new s.scene.constructor();
    r.setRenderTarget(null);
    r.setClearColor(0, 0);
    const capture = () => {
      r.render(scene, camera);
      const data = new Uint8Array(1024 * 576 * 4);
      gl.readPixels(0, 0, 1024, 576, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return data;
    };
    const pan = (x, y, clock) => {
      s.effectClock.value = clock;
      // Pan by integer pixels in clip space so the background repeats exactly.
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8] -= (2 * x) / 1024;
      camera.projectionMatrix.elements[9] -= (2 * y) / 576;
      return capture();
    };
    // Include a live detonation at both sample times on the same simulation clock.
    s.blasts.ignite(a.game.playerPos, 1.6, 4);
    s.ascension.rise(a.game.playerPos, 4, null);
    const promotion = s.ascension.ring;
    const { surface, position } = promotion.geometry.attributes;
    const radii = new Map();
    for (let i = 0; i < position.count; i++) {
      const start = surface.getZ(i);
      if (!radii.has(start)) radii.set(start, new Set());
      radii.get(start).add(Math.hypot(position.getX(i), position.getZ(i)).toFixed(3));
    }
    const bands = [...radii.values()].map((values) => [...values].join('/'));
    if (bands.length !== 4 || new Set(bands).size !== 1) throw Error('Expected four equal, staggered rings');
    const fields = meshes.map((m) => {
      scene.add(m);
      const still = pan(0, 0, 4.14),
        shifted = pan(80, 48, 4.14),
        later = pan(0, 0, m === promotion ? 4.87 : 4.28);
      let n = 0,
        error = 0,
        advance = 0;
      for (let y = 10; y < 516; y++)
        for (let x = 10; x < 934; x++) {
          const i = (y * 1024 + x) * 4,
            j = ((y + 48) * 1024 + x + 80) * 4;
          if (!(still[i] || shifted[j])) continue;
          n++;
          error += Math.abs(still[i] - shifted[j]);
          advance += Math.abs(still[i] - later[i]);
        }
      let rise;
      if (m === promotion) {
        // readPixels starts at the lower-left. A rising halo moves up in
        // projected screen space, even with a stationary player and camera.
        const center = (frame) => {
          let y = 0,
            weight = 0;
          for (let i = 2; i < frame.length; i += 4) {
            y += frame[i] * Math.floor(i / 4096);
            weight += frame[i];
          }
          return y / weight;
        };
        rise = center(later) - center(still);
      }
      m.removeFromParent();
      return {
        source:
          m === promotion
            ? 'level'
            : m.geometry.attributes.burst
              ? 'detonation'
              : m === heat
                ? 'heat'
                : m.renderOrder === 6
                  ? 'smoke'
                  : 'fire',
        rise,
        pixels: n,
        panDiff: error / n,
        animationDiff: advance / n,
      };
    });
    // Measure the actual mushroom silhouette from the side. The stem stays
    // attached as the cap rises, rolls outward and cools. Use an opaque
    // occluder at the near plane to catch gas leaking through scenery.
    const blast = meshes.find((m) => m.geometry.attributes.burst);
    scene.add(blast);
    const { marine, fxDepth } = blast.material.uniforms;
    const hero = marine.value.clone();
    marine.value.set(0, -100, 0);
    camera.position.copy(a.game.playerPos);
    camera.position.y += 2.4;
    camera.position.z += 13;
    camera.quaternion.identity();
    const flash = pan(0, 0, 4.18);
    const plume = pan(0, 0, 4.67);
    const soot = pan(0, 0, 5.08);
    const red = (frame) => {
      let sum = 0;
      for (let i = 0; i < frame.length; i += 4) sum += frame[i];
      return sum;
    };
    const widthAt = (height) => {
      const row = Math.round(288 + ((height - 2.4) * 288 * camera.projectionMatrix.elements[5]) / 13);
      let width = 0;
      for (let y = row - 6; y <= row + 6; y++)
        for (let x = 0; x < 1024; x++)
          if (plume[4 * (y * 1024 + x)] >= 2) width++;
      return width / 13;
    };
    const cap = widthAt(2.85);
    const stem = widthAt(1.3);
    marine.value.copy(camera.position);
    marine.value.y -= 0.69;
    const firstPerson = red(pan(0, 0, 4.18));
    marine.value.copy(hero);
    const screened = red(pan(0, 0, 4.18));
    ramp.image.data.fill(0);
    ramp.needsUpdate = true;
    fxDepth.value = ramp;
    const blocked = red(pan(0, 0, 4.18));
    fxDepth.value = null;
    scene.remove(blast);
    ramp.dispose();

    // View the pulse head-on. A rectangular cutoff used to remove the glow
    // on its four axes while leaving the same radius lit on the diagonals.
    s.ring(a.game.playerPos, 400, 0xff3020, 1.5);
    s.effects.update(0.75);
    const disk = s.effects.live.at(-1).object;
    disk.position.set(0, 0, 0);
    disk.rotation.set(0, 0, 0);
    scene.add(disk);
    camera.position.set(0, 0, 5);
    camera.quaternion.identity();
    camera.projectionMatrix.makeOrthographic(-512, 512, 288, -288, 0.1, 10);
    const ring = capture();
    function samples(radius) {
      return Array.from({ length: 32 }, (_, i) => {
        const angle = (i * Math.PI) / 16;
        const x = Math.floor(512 + radius * Math.cos(angle)),
          y = Math.floor(288 + radius * Math.sin(angle));
        return ring[4 * (y * 1024 + x)];
      });
    }
    const halo = samples(207);

    // A close-up of one wet pool. At this scale the old 1.63 repeats/metre
    // produced identical columns 128 pixels apart, even across a large stain.
    scene.remove(disk);
    const gore = a.game.gore;
    gore.clear();
    gore.pool(0, 0, 6);
    gore.blood.update(2);
    const light = s.ambient.clone();
    light.layers.mask = camera.layers.mask = gore.decalMesh.layers.mask;
    scene.add(light, gore.decalMesh);
    camera.position.set(0, 5, 0);
    camera.rotation.set(-Math.PI / 2, 0, 0);
    const scale = 1 / (128 * 1.63);
    camera.projectionMatrix.makeOrthographic(-512 * scale, 512 * scale, 288 * scale, -288 * scale, 0.1, 10);
    const pool = capture();
    function difference(dx) {
      let sum = 0;
      for (let y = 64; y < 512; y++) {
        for (let x = 64; x < 832; x++) {
          const i = 4 * (y * 1024 + x);
          sum += Math.abs(pool[i] - pool[i + 4 * dx]);
        }
      }
      return sum / (448 * 768);
    }
    return {
      fields,
      blast: { cap, stem, flash: red(flash), soot: red(soot), firstPerson, screened, blocked },
      poolDifference: difference(128),
      nearbyDifference: difference(97),
      peak: Math.min(...samples(190)),
      min: Math.min(...halo),
      max: Math.max(...halo),
      outside: Math.max(...samples(242)),
    };
  });
  console.table(stats.fields);
  const { cap, stem, flash, soot, firstPerson, screened, blocked } = stats.blast;
  console.log('Blast profile', stats.blast);
  assert(stem > 10 && cap > stem * 1.55, 'Missing stem or overhanging mushroom cap');
  assert(soot > 0 && flash > soot * 2, 'Flash did not cool to smoke');
  assert(firstPerson === flash, 'First-person camera dimmed distant explosions');
  assert(screened < flash && blocked === 0, 'Blast did not respect player visibility or occlusion');
  assert.deepEqual(stats.fields.map((f) => f.source).sort(), [
    'detonation',
    'fire',
    'heat',
    'level',
    'smoke',
  ]);
  assert(stats.fields.find((f) => f.source === 'level').rise > 10, 'Level halo did not rise');
  assert(
    stats.fields.every((s) => s.pixels > 100 && s.panDiff < 0.1 && s.animationDiff > 0.1),
    'Camera movement changed an atmospheric field',
  );
  assert(
    stats.peak > 160 && stats.min > 8 && stats.max - stats.min <= 8 && stats.outside === 0,
    'Impact halo lost its radial falloff ' + JSON.stringify(stats),
  );
  console.log('Verified the impact pulse at 32 angles');
  assert(stats.nearbyDifference > 1 && stats.poolDifference > stats.nearbyDifference * 0.5, 'Blood grain repeats');
  console.log('Wet pool variation at 128 and 97 pixels', stats.poolDifference, stats.nearbyDifference);
});
