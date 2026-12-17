import { raceGeo } from './geocache';
import * as T from 'three';
import { Rng } from '../core/rng';
import { touchDevice } from '../core/touch';
import { bake, panel, spindle, group, halo, light, metal, part, rod, spot } from './kit';
import { texturedStd } from './textures';
import { buildPlayer } from './crusader';
import type { UltimateDef } from '../data/ultimates';
import type { TraitId } from '../data/traits';

// An actual bay off the playable deck. The off-axis camera keeps the suit
// upright at the left of the menu regardless of viewport aspect ratio.
export class Hangar {
  readonly root = new T.Group();
  private turntable = group(this.root);
  private suit?: ReturnType<typeof buildPlayer>;
  private rotor = group(this.root, 0, 1.3, -1.34);
  private haze: T.Mesh[] = [];
  private glow = new T.PointLight(0xff631d, 6, 6);
  private mouse = 0;
  private clock = 0;
  private distance = 3.55;

  constructor() {
    this.root.position.set(-50, 0, 0);
    const rng = new Rng(1044);
    const bay = group(this.root);
    const iron = texturedStd('panel', 0x474852, 0.57, 0.73, 1.2);
    const steel = metal(0x475161);
    const black = metal(0x10141b);
    const amber = light(0xff7025, 3.8);
    const ice = light(0xa6e6ff, 2.1);
    const circle = (p: T.Group, r: number, w: number, z: number, mat: T.Material) => {
      part(p, raceGeo(r, w), mat, 0, 0, z);
    };
    panel(bay, iron, 0, -0.17, 0, 11, 0.16, 9);
    spindle(bay, black, 0, -0.075, 0, 1.08, 0.14);
    spindle(bay, iron, 0, -0.021, 0, 0.92, 0.04);
    for (const r of [0.88, 1.02]) {
      const axle = group(bay, 0, -0.004, 0);
      axle.rotation.x = Math.PI / 2;
      circle(axle, r, 0.007, 0, r < 1 ? steel : amber);
    }
    const arch = group(bay, 0, 1.3, -1.4);
    spindle(arch, black, 0, 0, -0.4, 1.9, 0.26).rotation.x = Math.PI / 2;
    circle(arch, 1.48, 0.21, -0.12, iron);
    circle(arch, 1.19, 0.07, -0.04, steel);
    circle(arch, 1.03, 0.026, -0.09, black);
    circle(arch, 1.09, 0.009, -0.15, amber);
    circle(arch, 1.66, 0.018, 0.03, ice);
    for (let i = 0; i < 80; i++) {
      const joint = group(this.rotor);
      joint.rotation.z = (Math.PI * 2 * i) / 80;
      panel(joint, i % 5 === 0 ? steel : black, 0, 1.315, 0.014, 0.091, i % 5 === 0 ? 0.34 : 0.24, 0.15);
      if (i % 10 < 7) panel(joint, amber, 0, 1.22, 0.098, 0.077, 0.034, 0.018);
      if (i % 5 === 0) panel(joint, steel, 0, 1.46, 0.133, 0.045, 0.22, 0.075);
    }
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 12; j++) {
        const x = sign * (1.55 + j * 0.18);
        const z = rng.range(-2.2, -0.4);
        const w = rng.range(0.04, 0.12);
        spindle(bay, j % 2 ? steel : iron, x, 1.7, z, w, 4.6);
        for (let i = 0; i < 5; i++) spindle(bay, black, x, i * 0.75, z, w + 0.02, 0.08);
        if (j % 4 === 0) {
          panel(bay, j === 4 ? amber : ice, x, 1.65, z + w, 0.032, 2.76, 0.017);
          halo(this.root, 0x68bbff, x, 1.7, z + w + 0.05, 0.48, 0.21, 8);
        }
      }
      // Keep the entire bundle behind the glow and drifting haze at z >= -1.
      for (let j = 0; j < 6; j++) {
        const cable = new T.CatmullRomCurve3([
          new T.Vector3(sign * (0.5 + j * 0.21), 3.7, -1.25),
          new T.Vector3(sign * (1.3 + j * 0.082), 2.08, -1.12),
          new T.Vector3(sign * (1.2 + j * 0.084), 0.86, -1.1),
          new T.Vector3(sign * (1.66 + j * 0.23), 0.08, -1.08),
        ]);
        part(bay, new T.TubeGeometry(cable, 24, 0.02 + j * 0.002, 6, false), j % 2 ? black : steel, 0, 0, 0);
      }
      for (let i = 0; i < 8; i++) {
        const x = sign * (1.2 + i * 0.23);
        panel(bay, iron, x, -0.03, -1, 0.21, 0.08, 4.8);
        panel(bay, black, x, 0.053, -0.7, 0.18, 0.1, 1.84);
        rod(bay, steel, 0.025, [x, 0.04, -1.64], [x, 0.44, -1.92]);
      }
      halo(this.root, 0xff6423, 0.78 * sign, 0.56, -0.88, 2.3, 0.39);
      halo(this.root, 0x7dcaff, 1.12 * sign, 1.96, -1, 2.35, 0.17);
    }
    bake(bay);
    bake(this.rotor);

    // Low-frequency translucent wisps and suspended, heat-lifted ash.
    const plane = new T.PlaneGeometry(1, 1);
    for (let i = 0; i < 12; i++) {
      const mat = new T.MeshBasicMaterial({
        map: spot,
        color: i % 2 ? 0x7aadca : 0xff7130,
        blending: T.AdditiveBlending,
        opacity: 0.12,
        depthWrite: false,
        transparent: true,
      });
      const mesh = part(
        this.root,
        plane,
        mat,
        0,
        0,
        rng.range(-1, 0.35),
        rng.range(1, 3),
        rng.range(0.16, 0.68),
        1,
      );
      mesh.layers.set(1);
      this.haze.push(mesh);
    }
    const dust = new T.BufferGeometry();
    const positions = new Float32Array(400 * 3);
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] = rng.range(-2.8, 3);
      positions[i + 1] = rng.range(0, 3.8);
      positions[i + 2] = rng.range(-1.3, 1.2);
    }
    dust.setAttribute('position', new T.BufferAttribute(positions, 3));
    const sparks = new T.Points(
      dust,
      new T.PointsMaterial({
        color: new T.Color(4, 1.1, 0.15),
        map: spot,
        size: 0.025,
        depthWrite: false,
        transparent: true,
        blending: T.AdditiveBlending,
      }),
    );
    sparks.layers.set(1);
    this.root.add(sparks);
    this.dust = sparks;
    this.glow.position.set(-0.84, 1.34, -0.53);
    this.root.add(this.glow);
    const rim = new T.PointLight(0x74cfff, 9, 5);
    rim.position.set(1.05, 2.34, -0.33);
    const key = new T.PointLight(0xdceaff, 7, 6);
    key.position.set(-0.55, 2.9, 1.33);
    this.root.add(rim, key);
    window.addEventListener('pointermove', (e) => {
      this.mouse = (e.clientX / window.innerWidth - 0.5) * 0.24;
    });
  }
  private dust: T.Points;

  dress(ult: UltimateDef, trait?: TraitId) {
    this.suit?.dispose();
    this.suit = buildPlayer(ult.color, trait, ult.accent);
    this.suit.relicMat.opacity = 1;
    this.turntable.add(this.suit.root);
  }
  hide() {
    this.suit?.dispose();
    this.suit = undefined;
    this.root.removeFromParent();
  }

  update(dt: number, camera: T.PerspectiveCamera) {
    this.clock += dt;
    const t = this.clock;
    const w = innerWidth || 1, h = innerHeight || 1;
    const view = camera.view;
    if (!view?.enabled || view.fullWidth !== w || view.fullHeight !== h) {
      const narrow = w / h <= 1.1;
      let offset = narrow ? 0 : 0.245 * w;
      this.distance = narrow ? 7.6 : 3.55;
      if (touchDevice && !narrow) {
        // Center the suit above the logo in the space left by the touch panel.
        // Read layout only on menu entry and resize.
        const title = document.querySelector('.title-plate')?.getBoundingClientRect();
        if (title?.width) {
          offset = (w - title.width) / 2 - title.left;
          this.distance = T.MathUtils.clamp((h * 1.8) / title.width, 3.55, 6.5);
        }
      }
      camera.setViewOffset(w, h, offset, narrow ? 0.29 * h : 0, w, h);
    }
    camera.position.set(this.root.position.x, 1.03, this.distance);
    camera.lookAt(this.root.position.x, 0.97, 0);
    this.turntable.rotation.y = T.MathUtils.damp(
      this.turntable.rotation.y,
      0.36 + this.mouse + 0.055 * Math.sin(t * 0.53),
      5,
      dt,
    );
    this.suit?.pose({ moving: false, dt, sprint: 1, recoil: 0, windup: 0 });
    this.rotor.rotation.z = t * 0.055;
    this.glow.intensity = 6 + Math.sin(t * 5) * 0.17 + Math.sin(t * 21) * 0.07;
    this.haze.forEach((m, i) => {
      m.position.x = 1.5 * Math.sin(i * 53 + t * 0.19);
      m.position.y = 0.12 + 0.14 * Math.sin(i * 42 + t * 0.43) + (i % 3 === 0 ? 1.84 : 0);
    });
    const pos = this.dust.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, (pos.getY(i) + dt * (0.13 + 0.057 * (i % 9))) % 3.8);
      pos.setX(i, pos.getX(i) + Math.sin(i + t) * dt * 0.09);
    }
    pos.needsUpdate = true;
  }
}
