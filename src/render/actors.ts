import { OVERCHARGE } from '../data/ultimates';
import { Telegraphs } from './telegraphs';
import * as THREE from 'three';
import type { Game } from '../game/game';
import { Rng } from '../core/rng';
import { FX_LAYER } from './scene';
import { fieldGeo } from './geocache';
import { buildPlayer } from './meshes';
import { animateEnemy } from './animate';

/**
 * A triangular-lattice "force field" texture: thin bright lines on a fully
 * transparent field. Mapped onto an additive sphere it leaves the body visible
 * through the gaps and only the mesh-lines glow — so the shield/aura reads as a
 * textured energy shell, not a flat translucent ball. One shared upload.
 */
function makeEnergyTex(): THREE.CanvasTexture {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, N, N);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2.4;
  const spacing = 30;
  // three line families 60° apart weave the triangular mesh
  for (const deg of [0, 60, 120]) {
    g.save();
    g.translate(N / 2, N / 2);
    g.rotate((deg * Math.PI) / 180);
    g.translate(-N / 2, -N / 2);
    for (let y = -N; y <= 2 * N; y += spacing) {
      g.beginPath();
      g.moveTo(-N, y);
      g.lineTo(2 * N, y);
      g.stroke();
    }
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const ENERGY_TEX = makeEnergyTex();

const shield = new THREE.MeshBasicMaterial({
  color: 0xf0d27a,
  map: ENERGY_TEX, // glowing mesh-lines only — the body shows through
  transparent: true,
  opacity: 0.55,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const aura = new THREE.MeshBasicMaterial({
  color: 0x4aa0ff,
  map: ENERGY_TEX, // same energy weave, cobalt-tinted
  transparent: true,
  opacity: 0.6,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

// Reuse the prewarmed energy weave. Each pooled bombardier carries at most
// one shell, hidden when that rig is reused in an ordinary encounter.
const postField = aura.clone();
postField.color.setHex(0x66daff);
postField.opacity = 0.48;

export class Actors {
  private warnings: Telegraphs;
  private fx = new Rng(911);
  readonly playerMesh: ReturnType<typeof buildPlayer>;
  private shieldMesh: THREE.Mesh;
  private overloadGlow: THREE.Mesh;

  constructor(private g: Game) {
    this.warnings = new Telegraphs(g);
    this.playerMesh = buildPlayer(g.ultDef.color, g.trait, g.ultDef.accent);
    g.stage.scene.add(this.playerMesh.root);
    // the resurrection ward — invisible until the one time it matters
    this.shieldMesh = new THREE.Mesh(fieldGeo(1.05), shield);
    this.shieldMesh.position.y = 0.9;
    this.shieldMesh.layers.set(FX_LAYER); // additive glow — AO must not touch it
    this.shieldMesh.visible = false;
    this.playerMesh.root.add(this.shieldMesh);
    // Overcharge uses the same radius for the shield and projectile interception.
    this.overloadGlow = new THREE.Mesh(fieldGeo(OVERCHARGE.radius), aura);
    this.overloadGlow.position.y = 0.9;
    this.overloadGlow.layers.set(FX_LAYER);
    this.overloadGlow.visible = false;
    this.playerMesh.root.add(this.overloadGlow);
  }

  dispose() {
    this.warnings.dispose();
    this.playerMesh.dispose();
  }

  update(dt: number) {
    this.warnings.update();
    // Keep the feet on the movement path. The spine and shoulder mounts
    // already animate recoil independently of the running stride.
    const pm = this.playerMesh.root;
    pm.position.copy(this.g.playerPos);
    // resurrection: the new body falls out of the sky onto the grave
    if (this.g.resDropT > 0) {
      const k = this.g.resDropT / 0.85;
      pm.position.y = 16 * k * k; // accelerating fall
    }
    this.shieldMesh.visible = this.g.resDropT <= 0 && this.g.resShieldT > 0;
    if (this.shieldMesh.visible) {
      const sm = this.shieldMesh.material as THREE.MeshBasicMaterial;
      sm.opacity = 0.5 + Math.sin(this.g.worldTime * 9) * 0.18;
      this.shieldMesh.scale.setScalar(1 + Math.sin(this.g.worldTime * 5) * 0.05);
      this.shieldMesh.rotation.y += dt * 0.5; // the weave drifts — never a static ball
    }

    // Overcharge shield: solid blue glow while hot, hard flashing in the final 3
    // seconds, gone the instant the ult ends
    const glowOn = this.g.overloadShield;
    this.overloadGlow.visible = glowOn;
    if (glowOn) {
      const gm = this.overloadGlow.material as THREE.MeshBasicMaterial;
      if (this.g.ultWindupT > 0) {
        gm.opacity = 0.72 + 0.24 * Math.cos((OVERCHARGE.startup - this.g.ultWindupT) * 7);
      } else if (this.g.overloadT <= 3) {
        // warning flash — square-ish blink, accelerating as it runs out
        const rate = 8 + (3 - this.g.overloadT) * 4;
        gm.opacity = Math.sin(this.g.worldTime * rate) > 0 ? 0.78 : 0.14;
      } else {
        gm.opacity = 0.55 + Math.sin(this.g.worldTime * 6) * 0.16;
      }
      const pulse = this.g.shieldHitT / 0.16;
      gm.color.setRGB(0.069 + pulse * 0.48, 0.352 + pulse * 0.56, 1);
      gm.opacity = Math.min(1, gm.opacity + 0.65 * pulse);
      this.overloadGlow.rotation.y += dt * 0.9; // energy weave spins while hot
    }
    const targetRot = this.g.facing;
    let dr = targetRot - pm.rotation.y;
    while (dr > Math.PI) dr -= Math.PI * 2;
    while (dr < -Math.PI) dr += Math.PI * 2;
    pm.rotation.y += dr * Math.min(1, dt * 14);
    this.playerMesh.pose({
      moving: this.g.moving,
      dt,
      sprint: this.g.roomCleared ? 1.55 : 1,
      recoil: this.g.recoil,
      windup: this.g.ultWindupT,
    });
    this.g.stage.salvo.update(this.g, dt, this.playerMesh.launchPoint);
    // relic glow tracks dread charge; at full charge it arcs and smokes
    const frac = this.g.chargeFraction;
    this.playerMesh.relicMat.opacity = 0.2 + frac * 0.8;
    const back = new THREE.Vector3(
      -Math.sin(this.g.facing) * 0.45,
      1.05,
      -Math.cos(this.g.facing) * 0.45,
    ).add(this.g.playerPos);
    if (frac >= 1 && this.fx.chance(dt * 7)) {
      this.g.particles.electric(back, 2, this.g.ultDef.color);
    }
    if (this.fx.chance(dt * 0.8)) {
      this.g.particles.puff(back.clone().setY(1.5), 1, { size: 0.4, life: 0.9 }); // exhaust stacks breathe
    }
    if (this.g.ultWindupT > 0) this.g.particles.electric(back, 1, this.g.ultDef.color);

    // enemies
    const time = this.g.worldTime;
    for (const e of this.g.enemies) {
      const r = e.mesh.root;
      let y = e.mount ? 0.04 : 0;
      if (e.state === 'spawn') {
        y = -1.2 * (e.stateT / 0.8);
      }
      let jx = 0;
      let jz = 0;
      if (e.state === 'doomed') {
        jx = (this.fx.next() - 0.5) * 0.12;
        jz = (this.fx.next() - 0.5) * 0.12;
      }
      r.position.set(e.pos.x + jx, y, e.pos.z + jz);
      r.rotation.y = e.facing;
      if (e.def.behavior === 'artillery') {
        let field = r.userData.postField as THREE.Mesh | undefined;
        if (e.post?.shielded && !field) {
          field = new THREE.Mesh(fieldGeo(1.05), postField);
          field.position.y = 0.88;
          field.scale.set(1.15, 1.22, 1.15);
          field.layers.set(FX_LAYER);
          r.userData.postField = field;
          r.add(field);
        }
        if (field) {
          field.visible = !!e.post?.shielded && e.state !== 'spawn';
          field.rotation.y = time * 0.48 - e.facing;
        }
      }
      animateEnemy(e, time);
      // hit flash
      const flash = (e.hitFlashT / 0.09) ** 2;
      for (const m of e.mesh.flashMats) {
        m.emissive.setRGB(flash * 0.96, flash * 0.47, flash * 0.18);
      }
      // windup telegraph: eyes flare white (≥0.5s readable, DESIGN.md §6.2)
      const winding = e.state === 'windup';
      if (e.def.fireTrail && e.state !== 'spawn' && this.fx.chance(dt * (winding ? 26 : 7))) {
        back
          .set((this.fx.next() - 0.5) * 0.51, 0.99, -0.42)
          .applyQuaternion(r.quaternion)
          .add(r.position);
        this.g.particles.ember(back, winding ? 2 : 1);
      }
      if (e.def.fireSeconds && e.state !== 'spawn' && this.fx.chance(dt * (winding ? 16 : 6))) {
        this.g.particles.ember(back.copy(e.pos).setY(1.8), 1);
      }
      for (const m of e.mesh.eyeMats) {
        if (e.frenzied) m.color.setHex(0xff1010);
        else if (winding) m.color.setHex(0xffffff);
        else m.color.setHex(e.def.eyeColor);
        m.color.multiplyScalar(winding ? 6 : 1.95);
      }
      const sac = r.userData.sac as THREE.Mesh | undefined;
      if (sac) {
        sac.scale.setScalar(winding ? 1 + Math.sin((0.7 - e.stateT) * 20) * 0.25 : 1);
      }
      // the Foreman's stacks belch smoke; charging grinds sparks off the deck
      if (e.def.behavior === 'boss') {
        for (const key of ['stackL', 'stackR'] as const) {
          const off = r.userData[key] as THREE.Vector3 | undefined;
          if (off && this.fx.chance(dt * 4)) {
            const world = off
              .clone()
              .applyAxisAngle(new THREE.Vector3(0, 1, 0), e.facing)
              .add(e.pos);
            this.g.particles.puff(world, 1, { size: 0.8, dark: true, rise: 1.4 });
          }
        }
        if (e.boss?.attack === 'charging' && this.fx.chance(dt * 30)) {
          this.g.particles.sparks(e.pos.clone().setY(0.25), 2, undefined, 1.2);
        }
      }
    }
  }
}
