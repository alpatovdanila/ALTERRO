import { rift } from './rift';
import { Bolts } from './bolts';
import { fitConveyors } from './conveyors';
import { Ascension } from './ascension';
import { Salvo } from './salvo';
import { Detonations } from './detonations';
import { setAperture } from './skylight';
import { applyDepthLighting, assignPool, rigFor, supply } from './lighting';
import { activeLook } from './depth-look';
import { StaticShadows } from './static-shadows';
import { Beams } from './beams';
import { paintedCasting, weatherParts } from './patina';
import { hullFor } from './hull';
import { instrumentClock } from './instruments';
import { reservations } from './aftermath';
import { deck as floorGrid } from './forge';
import { Surfaces } from './surfaces';
import { detailRoom } from './scenery';
import { gardenPlayer } from './orangery';
import { Hangar } from './hangar';
import type { PlayerCamera } from './player-camera';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Pipeline, FX_LAYER, type AntiAlias } from './pipeline';
import { deckMist } from './atmosphere';
import { Effects } from './effects';
export { FX_LAYER } from './pipeline';
import { getTexLib, texturedStd, type TexSet } from './textures';
import { zoneForRoom, type FxReg, type ZoneVent, type RoomBuild } from './zones';
import { plateGeo, spindleGeo, rockGeo, raceGeo } from './geocache';
import { Rng } from '../core/rng';
import { touchDevice } from '../core/touch';

export type { Collider } from './zones';

// The fixed-angle 3D stage (DESIGN.md §7, §11). Lighting principle: grim ≠ dim —
// the arena stays readable everywhere; mood comes from palette, materials and
// colored practicals, not underexposure. IBL + one shadowed key light,
// player-carried warm fill, flickering per-room accent lights.

export const ARENA_W = 24; // x: -12..12
export const ARENA_D = 30; // z: -15..15 — two screens tall; the camera follows
export const WALL_H = 2.2;
export const layoutCount = (n: number) => (n <= 5 || n === 11 ? 2 : 1);

const tmpV = new THREE.Vector3();
// module-scoped scratch for the per-frame fog recompose (was 5 allocs/frame)
const fogM = new THREE.Matrix4();
const fogPos = new THREE.Vector3();
const fogScl = new THREE.Vector3();
const fogEuler = new THREE.Euler();
const fogQ = new THREE.Quaternion();

/** animated set-dressing registries, rebuilt per room */
interface BlinkEntry {
  mat: THREE.MeshBasicMaterial;
  on: THREE.Color;
  off: THREE.Color;
  speed: number;
  phase: number;
}
interface PulseLightEntry {
  light: THREE.PointLight;
  base: number;
  amp: number;
  speed: number;
  phase: number;
}
interface SpinEntry {
  o: THREE.Object3D;
  axis: 'x' | 'y' | 'z';
  speed: number;
}
interface SwayEntry {
  o: THREE.Object3D;
  amp: number;
  speed: number;
}
interface PistonEntry {
  o: THREE.Object3D;
  baseY: number;
  amp: number;
  speed: number;
  phase: number;
}

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  playerCamera?: PlayerCamera;
  private pipeline: Pipeline;
  private preset = 'performance';
  private antialias: AntiAlias = 'off';

  get aaMode() { return this.antialias; }
  private readyColor = new THREE.Color();

  get worldSize() {
    return this.pipeline.worldSize;
  }

  private readonly sceneryShadows = new StaticShadows();

  private get staticShadows() {
    return this.preset === 'light' || this.preset === 'mobile';
  }

  setPreset(name: string, antialias = this.antialias) {
    this.preset = name;
    const light = this.staticShadows;
    if (light) this.sceneryShadows.dispose();
    this.surface.setLite(light);
    this.antialias = antialias;
    const w = Math.max(innerWidth, 1);
    const h = Math.max(innerHeight, 1);
    // On high-DPI laptops even a reduced world can leave an expensive
    // native-size HDR output pass. Keep the HUD at CSS resolution in all modes.
    const pixels = name === 'mobile' ? 1280 * 720 : light ? 1920 * 1080 : Infinity;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(pixels / (w * h)));
    const canvas = this.renderer.domElement;
    if (
      canvas.width !== Math.floor(w * ratio) ||
      canvas.height !== Math.floor(h * ratio) ||
      this.renderer.getPixelRatio() !== ratio
    )
      this.renderer.setDrawingBufferSize(w, h, ratio);
    const shadow = this.key.shadow;
    const size = light ? 1024 : 2048;
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.setSize(size, size);
      shadow.needsUpdate = true;
    }
    this.pipeline.resize(w, h, name === 'performance' ? 2560 * 1440 : Infinity, antialias, !light);
  }

  setReadyColor(cssColor: string) {
    this.readyColor.setStyle(cssColor, THREE.LinearSRGBColorSpace);
  }

  setWarning(ready: boolean, low: boolean) {
    this.pipeline.setWarning(ready, low, this.readyColor, this.elapsed);
  }
  private effects: Effects;
  private blasts: Detonations;
  private ascension: Ascension;
  readonly salvo: Salvo;
  private bolts: Bolts;
  private elapsed = 0;
  private effectClock = { value: 0 };
  get gtao() {
    return this.pipeline.gtao;
  }

  private ambient: THREE.AmbientLight;
  private beams: Beams;
  private hemi: THREE.HemisphereLight;
  private key: THREE.DirectionalLight;
  private muzzle: THREE.PointLight;
  private muzzleT = 0;
  private cornerLights: {
    light: THREE.PointLight;
    lamp: THREE.MeshBasicMaterial;
    base: number;
    phase: number;
  }[] = [];
  private surface = new Surfaces();
  private details?: ReturnType<typeof detailRoom>;
  private floorMat!: THREE.MeshStandardMaterial;
  private readonly rectangularDeck = floorGrid(ARENA_W, ARENA_D);
  private floor!: THREE.Mesh;
  private doorSlab!: THREE.Mesh;
  private doorFrameMat!: THREE.MeshStandardMaterial;
  private doorGlow!: THREE.PointLight;
  private doorLampMat!: THREE.MeshBasicMaterial;
  private roomGroup: THREE.Group | null = null;
  private belts: RoomBuild['belts'];
  /** walls / perimeter / door — rebuilt per room to match the zone's theme */
  private shellGroup: THREE.Group | null = null;
  private wallMat!: THREE.MeshStandardMaterial;
  private skirtMat!: THREE.MeshStandardMaterial;

  // zone texture library (generated once at boot)
  private floorSets!: Record<'ground' | 'deck' | 'tile', TexSet>;
  private wallSets!: Record<'rock' | 'panel', TexSet>;
  private zoneFloorTint = 0x777a80;

  /** ambient emitter points for the current room (game spawns the particles) */
  vents: ZoneVent[] = [];

  // per-room animation registries
  private blinks: BlinkEntry[] = [];
  private pulseLights: PulseLightEntry[] = [];
  private spins: SpinEntry[] = [];
  private sways: SwayEntry[] = [];
  private pistons: PistonEntry[] = [];

  private lampColor = new THREE.Color();
  private mist = deckMist(this.effectClock);
  private fogMesh!: THREE.InstancedMesh;
  private fogData: { x: number; z: number; y: number; s: number; phase: number }[] = [];
  /** fog updates on alternate frames — the drift is too slow to notice */
  private fogFrame = 0;

  /** fixed-size pool of transient point lights — constant scene light count */
  private lightPool: THREE.PointLight[] = [];
  private rig = rigFor(1);
  private parked: THREE.PointLight[] = [];
  private suitLight?: THREE.PointLight;
  private lightingFor?: THREE.Object3D;
  private doorTravel = 0;
  private gateOpen = false;
  private doorY = 0;
  private readonly fixedCasters = new WeakSet<THREE.Object3D>();
  private layouts = new Map<number, ReturnType<Stage['cacheLayout']>>();
  private cacheLayout(build: RoomBuild, key: number) {
    const state = {
      roomGroup: this.roomGroup!,
      shellGroup: this.shellGroup!,
      details: this.details!,
      doorSlab: this.doorSlab,
      doorGlow: this.doorGlow,
      doorLampMat: this.doorLampMat,
      doorFrameMat: this.doorFrameMat,
      cornerLights: this.cornerLights,
      blinks: this.blinks,
      pulseLights: this.pulseLights,
      spins: this.spins,
      sways: this.sways,
      pistons: this.pistons,
    };
    const fixtures = build.explosives?.map((e) => [e.mesh, e.mesh.parent!] as const);
    const originals = this.spins.map((sp) => sp.o.quaternion.clone());
    const vents = [...this.vents, ...build.vents];
    const doorY = this.doorSlab.position.y;
    return () => {
      Object.assign(this, state);
      this.belts = build.belts;
      this.belts?.forEach((belt) => belt.reset());
      for (const [mesh, parent] of fixtures ?? []) if (!mesh.parent) parent.add(mesh);
      this.spins.forEach((s, i) => s.o.quaternion.copy(originals[i]));
      this.scene.add(state.roomGroup, state.shellGroup);
      this.key.shadow.needsUpdate = true;
      this.vents = vents.slice();
      this.doorY = doorY;
      this.doorSlab.matrixAutoUpdate = true;
      this.setDoorOpen(false);
      this.effects.ignite(this.vents, key);
      return { ...build, colliders: build.colliders.slice() };
    };
  }

  // Set a fixed number of practical lights across the hangar, every hall and
  // both passes. Three includes the light counts in every lit shader key.
  private matchLights() {
    const active = this.hangar.root.parent ? this.hangar.root : (this.roomGroup ?? this.scene);
    if (this.lightingFor === active) return;
    this.lightingFor = active;
    let used = 0;
    const count = (o: THREE.Object3D) => {
      if (o instanceof THREE.PointLight) {
        o.layers.enable(FX_LAYER);
        used++;
      }
    };
    if (active !== this.scene) active.traverse(count);
    this.shellGroup?.traverse(count);
    // Keep street lighting on the actual luminaires. The pavement
    // placement pass can slide a post to clear a wreck or a doorway.
    const street = this.rig.room === 1 && active === this.roomGroup;
    const lamps = street ? active.getObjectsByProperty('name', 'StreetLamp') : [];
    this.parked.forEach((p, i) => {
      p.visible = i >= used;
      assignPool(p, this.hangar.root.parent || street ? undefined : this.rig.pools[i - used]);
      const lamp = lamps[i - used];
      if (lamp) {
        p.position.set(1.44, 2.95, 0).applyQuaternion(lamp.quaternion).add(lamp.position);
        p.color.setHex(0xffcb88);
        p.intensity = 24;
        p.distance = 7.5;
        p.decay = 2;
      }
    });
    // Both blackout plans leave a spare lamp. Limit its reach to the suit
    // and the immediate floor so the player's feet stay legible in a dip.
    this.suitLight = this.rig.blackout && active === this.roomGroup ? this.parked[used] : undefined;
    if (this.suitLight) {
      this.suitLight.color.setHex(0xc8eeff);
      this.suitLight.intensity = 5.2;
      this.suitLight.distance = 3.3;
      this.suitLight.decay = 2;
    }
  }

  private trauma = 0;
  private mood: { color: THREE.Color; amb: number; t: number } | null = null;

  private baseAmbColor = new THREE.Color(0x3a3d46);
  private readonly AMB_BASE = 0.41;
  private keyStrength = 3.2;
  private camBase = new THREE.Vector3(0, touchDevice ? 17.55 : 15.18, 14.38);
  /** menu close-up: when set, the camera dollies in on the hero instead */
  readonly hangar = new Hangar();
  /** smoothed camera focus — follows the player down the long rooms */
  private camFocusZ = ARENA_D / 2 - 5;
  /** extra camera height (Overload pulls the view back a bit), smoothed */
  private camLift = 0;
  private camLiftTarget = 0;
  setCamLift(v: number) {
    this.camLiftTarget = v;
  }

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    // A frame spans shadows, the world, FX and several fullscreen passes.
    // Three otherwise resets its counters on each render, even after shadows.
    this.renderer.info.autoReset = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // hidden/embedded documents can report 0×0 at boot — never size to zero
    this.renderer.setSize(Math.max(window.innerWidth, 1), Math.max(window.innerHeight, 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    host.appendChild(this.renderer.domElement);

    // Only the HDR world target uses optional MSAA. The default framebuffer
    // receives just a fullscreen triangle. Update the world once for the
    // shadow, opaque, AO and transparent passes.
    this.scene = new THREE.Scene();
    this.scene.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.effects = new Effects(this.scene, this.effectClock);
    this.bolts = new Bolts(this.scene);
    this.blasts = new Detonations(this.scene, this.effectClock, this.effects.marine);
    this.scene.background = new THREE.Color(0x08080a);
    this.scene.fog = new THREE.FogExp2(0x0a0908, 0.011);

    // image-based lighting so PBR materials have something to reflect
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();

    // guard the aspect too: a hidden/embedded document can report 0×0 at
    // boot, and 0/0 = NaN poisons the projection matrix → black frame forever
    this.camera = new THREE.PerspectiveCamera(
      37,
      Math.max(window.innerWidth, 1) / Math.max(window.innerHeight, 1),
      1,
      80,
    );
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(0, 0, -0.6);

    this.ambient = new THREE.AmbientLight(this.baseAmbColor, this.AMB_BASE);
    this.scene.add(this.ambient);
    this.hemi = new THREE.HemisphereLight(0x91bde5, 0x5e4435, 0.82);
    this.scene.add(this.hemi);

    // The main pass owns the shadow update. Lite and Mobile reuse it across the room.
    this.key = new THREE.DirectionalLight(0x9fb0cc, this.keyStrength);
    this.key.position.set(-13, 16, -3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.left = -19.5;
    this.key.shadow.camera.right = 19.5;
    this.key.shadow.camera.top = ARENA_D / 2 + 4;
    this.key.shadow.camera.bottom = -ARENA_D / 2 - 4;
    this.key.shadow.camera.far = 46;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.025;
    this.key.shadow.autoUpdate = false;
    this.scene.add(this.key);
    this.scene.add(this.key.target);

    // fixed pool of transient point lights (bolts, fires, ult glows).
    // The scene's light COUNT never changes mid-room — adding/removing lights
    // forces three.js to recompile every shader, which was the big freeze.
    // Kept SMALL on purpose: every pooled light costs a full per-fragment
    // evaluation on every lit pixel even while parked at intensity 0.
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 6, 2);
      l.position.set(0, -50, 0);
      l.userData.free = true;
      this.scene.add(l);
      this.lightPool.push(l);
    }

    this.muzzle = new THREE.PointLight(0xffb040, 0, 8, 2);
    this.muzzle.position.set(0, 1.2, 0);
    this.scene.add(this.muzzle);

    for (let i = 0; i < 12; i++) {
      const spare = new THREE.PointLight(0x000000, 0, 1);
      spare.position.set(0, -100, 0);
      this.parked.push(spare);
      this.scene.add(spare);
    }
    this.buildArena();
    this.initFog();

    this.beams = new Beams(this.scene);
    this.pipeline = new Pipeline(this.renderer, this.scene, this.camera, this.beams, this.effects.backdrop);
    this.ascension = new Ascension(this.scene, this.effectClock);
    this.salvo = new Salvo(this.scene);
    this.tagLightsForFx();

    window.addEventListener('resize', () => {
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      this.camera.aspect = w / h;
      if (this.playerCamera) this.playerCamera.resize();
      else this.camera.updateProjectionMatrix();
      this.setPreset(this.preset);
    });
  }

  private buildArena() {
    const g = new THREE.Group();

    // shared texture library — floors, walls, and props all draw from it
    const lib = getTexLib();
    this.floorSets = { deck: lib.deck, tile: lib.tile, ground: lib.ground };
    this.wallSets = { panel: lib.panel, rock: lib.rock };

    const deck = this.floorSets.deck;
    this.floorMat = new THREE.MeshStandardMaterial({
      map: deck.map,
      roughnessMap: deck.roughnessMap,
      normalMap: deck.normalMap,
      aoMap: deck.aoMap,
      normalScale: new THREE.Vector2(0.84, 0.84),
      color: 0x777a80,
      roughness: 1,
      metalness: 0.45,
    });
    this.surface.bind(this.floorMat);
    const floor = (this.floor = new THREE.Mesh(this.rectangularDeck, this.floorMat));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    const wallTex = this.wallSets.panel;
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      roughnessMap: wallTex.roughnessMap,
      normalMap: wallTex.normalMap,
      aoMap: wallTex.aoMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0x6e7076,
      roughness: 1,
      metalness: 0.5,
    });
    this.wallMat = wallMat;

    // The UVs of the outer shelf match the 24 x 30 floor at its rim.
    const gt = this.floorSets.ground;
    const skirtMaps = [gt.map.clone(), gt.roughnessMap.clone(), gt.normalMap.clone()];
    for (const t of skirtMaps) {
      t.repeat.set(9.6, 11.2);
      t.offset.set(0.8, 0.4);
      t.needsUpdate = true;
    }
    this.skirtMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: skirtMaps[0],
      roughnessMap: skirtMaps[1],
      normalMap: skirtMaps[2],
      color: 0x5c5044,
      roughness: 1,
      metalness: 0.05,
    });

    this.surface.bind(this.skirtMat);
    this.scene.add(g);
  }

  // ------------------------------------------------------------- room shell
  /**
   * Perimeter + door, themed per zone. Interiors get bulkhead walls; outdoor
   * rooms get open horizons bounded by rocks and dead trees, with the ship's
   * hull (and its airlock) as the far wall when the descent enters it.
   */
  private buildShell(zone: ReturnType<typeof zoneForRoom>, rng: Rng) {
    if (this.shellGroup) this.scene.remove(this.shellGroup);
    const g = new THREE.Group();
    this.shellGroup = g;
    this.scene.add(g);
    this.cornerLights = [];

    const t = 0.8;
    const doorW = 3.2;
    const HD = ARENA_D / 2;
    const HW = ARENA_W / 2;

    if (zone.outdoor) {
      this.skirtMat.normalScale.setScalar(0.61);
      this.skirtMat.color.setHex(zone.floorTint).multiplyScalar(1.32);
      const skirt = new THREE.Mesh(Stage.rifts[zone.doorStyle === 'airlock' ? 1 : 0], this.skirtMat);
      skirt.receiveShadow = true;
      g.add(skirt);

      const rockMat = texturedStd('rock', 0x4e7589, 0.95, 0.05, 1.2);
      const placeRock = (x: number, z: number, s: number) => {
        const rk = new THREE.Mesh(rockGeo(rng.int(0, 5)), rockMat);
        rk.scale.set(s * rng.range(0.8, 1.3), s * rng.range(0.6, 1.0), s * rng.range(0.8, 1.3));
        rk.position.set(x, s * 0.3, z);
        rk.rotation.set(rng.next() * 3, rng.next() * 3, rng.next() * 3);
        rk.castShadow = true;
        rk.receiveShadow = true;
        if (zone.doorStyle === 'airlock' || Math.abs(z) > 17.5) g.add(rk);
      };
      const placeTree = (x: number, z: number) => {
        const wood = texturedStd('rock', 0x2b2018, 0.95, 0, 2.5);
        const h = rng.range(2.6, 4.2);
        const trunk = new THREE.Mesh(spindleGeo(0.07, 0.18, h, 7), wood);
        trunk.position.set(x, h / 2, z);
        trunk.rotation.z = rng.range(-0.15, 0.15);
        trunk.castShadow = true;
        const keep = Math.abs(z) > 16.9 ||
          (zone.doorStyle === 'airlock' && Math.abs(z-Math.sign(x)*4.6)>4.32);
        if (keep) g.add(trunk);
        for (let b = 0; b < rng.int(2, 4); b++) {
          const bl = rng.range(0.7, 1.5);
          const branch = new THREE.Mesh(spindleGeo(0.025, 0.05, bl, 5), wood);
          // Root the branch on the tilted trunk. Preserve the layout seed.
          const azimuth = rng.range(-0.3, 0.3);
          const joint = h * rng.range(0, 0.4);
          const lean = rng.range(-0.15, 0.15);
          branch.rotation.set(rng.range(-0.6, 0.6), rng.next() * 6.28 + azimuth, rng.range(0.7, 1.32) + lean, 'YXZ');
          branch.position.set(0, joint, 0).applyQuaternion(trunk.quaternion).add(trunk.position);
          branch.translateY(bl / 2);
          branch.castShadow = true;
          if (keep) g.add(branch);
        }
      };
      // perimeter: rocks + the dead orchard, just outside the play bounds
      for (let i = 0; i < 22; i++) {
        const side = rng.int(0, 3);
        let x = 0;
        let z = 0;
        if (side === 0) {
          x = -HW - rng.range(3.6, 5.1);
          z = rng.range(-HD - 2, HD + 2);
        } else if (side === 1) {
          x = HW + rng.range(3.6, 5.1);
          z = rng.range(-HD - 2, HD + 2);
        } else if (side === 2) {
          z = HD + rng.range(3.6, 5.1);
          x = rng.range(-HW - 2, HW + 2);
        } else {
          z = -HD - rng.range(3.6, 4.8);
          x = rng.range(-HW - 2, HW + 2);
          if (Math.abs(x) < 3.4) continue;
        }
        placeRock(x, z, rng.range(0.7, 2.0));
      }
      for (let i = 0; i < 8; i++) {
        const side = rng.chance(0.5) ? -1 : 1;
        placeTree(side * (HW + rng.range(1.92, 4)), rng.range(-HD, HD));
      }
      for (let i = 0; i < 3; i++) placeTree(rng.range(-HW, HW), HD + rng.range(1.92, 4));

      // no artificial light fixtures outdoors — the burning wrecks and the
      // ship's glow carry the scene

      if (zone.doorStyle === 'airlock') this.buildAirlockDoor(g, rng, doorW);
      else this.buildCanyonPass(g, rng, doorW);
      return;
    }

    // -------- interior: bulkhead walls --------
    // every wall gets texels locked to WORLD scale (~one tile per 3m) — a
    // 24m bulkhead must never stretch a single texture across its length
    const mkWall = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(plateGeo(w, WALL_H, d), this.wallFitMat(Math.max(w, d)));
      m.position.set(x, WALL_H / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    };
    const hull = hullFor(this.rig.room);
    const north = hull?.north ?? -t, south = hull?.south ?? -t;
    const front = (ARENA_W - doorW) / 2 - north;
    for (const side of [-1, 1]) {
      mkWall(front, t, side * (doorW + front) / 2, -HD - t / 2);
      if (zone.hullBreach && side < 0) {
        mkWall(t, 9 + t, -HW - t / 2, -10.5 - t / 2);
        mkWall(t, 15 + t, -HW - t / 2, 7.5 + t / 2);
      } else mkWall(t, ARENA_D - north - south, side * (HW + t / 2), (north - south) / 2);
    }
    if (hull) {
      const shell = new THREE.Mesh(hull.wall, paintedCasting());
      shell.castShadow = shell.receiveShadow = true;
      g.add(shell);
    } else mkWall(ARENA_W + t * 2, t, 0, HD + t / 2);

    // corner work lights (mid-wall pair cut — four cover the room, and every
    // extra point light taxes every lit fragment on screen). Some zones kill
    // them entirely, as on the control deck with its ceiling diffusers.
    const inset = hull?.lampInset ?? 1.2;
    const corners: [number, number][] = zone.noCornerLights
      ? []
      : [
          [-HW + inset, -HD + inset],
          [HW - inset, -HD + inset],
          [-HW + inset, HD - inset],
          [HW - inset, HD - inset],
        ];
    for (let i = 0; i < corners.length; i++) {
      const [x, z] = corners[i];
      // Short bollards follow the reactor's cutaway sill at the camera end.
      const height = hull && z > 0 ? 1.05 : 2.4;
      // interiors run brighter: the work lights actually work
      const light = new THREE.PointLight(zone.accent, 25, 13, 1.7);
      light.position.set(x, height, z);
      g.add(light);
      const post = new THREE.Mesh(
        plateGeo(0.18, height, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x1a1b1f, roughness: 0.8, metalness: 0.6 }),
      );
      post.position.set(x, height / 2, z);
      post.castShadow = true;
      g.add(post);
      const lampMat = new THREE.MeshBasicMaterial({ color: zone.lamp });
      const lamp = new THREE.Mesh(plateGeo(0.3, 0.22, 0.3), lampMat);
      lamp.position.set(x, height + 0.05, z);
      g.add(lamp);
      this.cornerLights.push({ light, lamp: lampMat, base: 25, phase: i * 1.7 });
    }

    switch (zone.doorStyle) {
      case 'blast':
        this.buildBlastDoor(g, doorW);
        break;
      case 'containment':
        this.buildContainmentDoor(g, doorW);
        break;
      case 'crew':
        this.buildCrewDoor(g, doorW);
        break;
      default:
        this.buildBulkheadDoor(g, doorW);
        break;
    }
  }

  /** wall material clone with tiling fit to the wall's world length. Cached by
   * (texture, finish, tiling): the ~5 walls of a room round to only 3-4 distinct
   * lengths, and rooms sharing a wall set reuse the same materials. */
  private wallFitCache = new Map<string, THREE.MeshStandardMaterial>();
  private wallFitMat(length: number): THREE.MeshStandardMaterial {
    const rx = Math.max(1, Math.round(length / 3));
    const clean = [6, 7, 8, 13].includes(this.rig.room);
    const key = `${this.wallMat.map?.uuid}|${clean}|${rx}`;
    const hit = this.wallFitCache.get(key);
    if (hit) return hit;
    const m = this.wallMat.clone();
    for (const mkey of ['map', 'roughnessMap', 'normalMap', 'aoMap'] as const) {
      const src = this.wallMat[mkey];
      if (src) {
        const c = src.clone();
        c.repeat.set(rx, 1);
        c.needsUpdate = true;
        m[mkey] = c;
      }
    }
    m.metalness = clean ? 0.066 : 0.43;
    m.normalScale.setScalar(clean ? 0.08 : 0.23);
    this.surface.bindWall(m);
    this.wallFitCache.set(key, m);
    return m;
  }

  /** shared slab + glow wiring every door style needs */
  private doorCore(
    g: THREE.Group,
    doorW: number,
    slabMat: THREE.MeshStandardMaterial,
    slabH = WALL_H,
    slabD = 0.8,
  ) {
    this.doorFrameMat = slabMat;
    this.doorSlab = new THREE.Mesh(plateGeo(doorW, slabH, slabD), slabMat);
    this.doorSlab.position.set(0, slabH / 2, -ARENA_D / 2 - 0.4);
    this.doorSlab.castShadow = true;
    g.add(this.doorSlab);
    this.doorGlow = new THREE.PointLight(0x66ff88, 0, 8, 2);
    this.doorGlow.position.set(0, 1.6, -ARENA_D / 2 + 0.6);
    g.add(this.doorGlow);
    this.doorLampMat = new THREE.MeshBasicMaterial({ color: 0x5a1410 });
  }

  private buildBulkheadDoor(g: THREE.Group, doorW: number) {
    const HD = ARENA_D / 2;
    this.doorCore(
      g,
      doorW,
      new THREE.MeshStandardMaterial({ color: 0x2c2f36, roughness: 0.55, metalness: 0.7 }),
    );
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x383b42, roughness: 0.5, metalness: 0.75 });
    const hazardMat = new THREE.MeshStandardMaterial({ color: 0x9a7a1e, roughness: 0.6, metalness: 0.4 });
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(plateGeo(0.5, WALL_H + 0.5, 1.1), frameMat);
      col.position.set(sx * (doorW / 2 + 0.25), (WALL_H + 0.5) / 2, -HD - 0.4);
      col.castShadow = true;
      g.add(col);
      const stripe = new THREE.Mesh(plateGeo(0.52, 0.3, 1.12), hazardMat);
      stripe.position.set(sx * (doorW / 2 + 0.25), 0.6, -HD - 0.4);
      g.add(stripe);
    }
    // lintel is a hair deeper than the columns it crosses — coplanar overlap
    // between the two was the door z-fighting
    const lintel = new THREE.Mesh(plateGeo(doorW + 1.5, 0.45, 1.16), frameMat);
    lintel.position.set(0, WALL_H + 0.28, -HD - 0.4);
    lintel.castShadow = true;
    g.add(lintel);
    const doorLamp = new THREE.Mesh(plateGeo(0.5, 0.16, 0.16), this.doorLampMat);
    doorLamp.position.set(0, WALL_H + 0.28, -HD + 0.05);
    g.add(doorLamp);
  }

  /** heavy freight blast door — cargo bays, fire control, the foundry */
  private buildBlastDoor(g: THREE.Group, doorW: number) {
    const HD = ARENA_D / 2;
    const slabMat = new THREE.MeshStandardMaterial({ color: 0x3a352a, roughness: 0.5, metalness: 0.75 });
    this.doorCore(g, doorW, slabMat, WALL_H + 0.6, 1.0);
    const hazard = new THREE.MeshStandardMaterial({ color: 0x9a7a1e, roughness: 0.6, metalness: 0.4 });
    // horizontal armor ribs on the slab
    for (const ry of [0.5, 1.2, 1.9]) {
      const rib = new THREE.Mesh(plateGeo(doorW + 0.1, 0.18, 1.06), slabMat);
      rib.position.set(0, ry - this.doorSlab.position.y, 0);
      this.doorSlab.add(rib);
    }
    // wide chevron lintel + piston towers
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2e3138, roughness: 0.5, metalness: 0.8 });
    for (const sx of [-1, 1]) {
      const tower = new THREE.Mesh(plateGeo(0.9, WALL_H + 1.4, 1.3), frameMat);
      tower.position.set(sx * (doorW / 2 + 0.5), (WALL_H + 1.4) / 2, -HD - 0.4);
      tower.castShadow = true;
      g.add(tower);
      const piston = new THREE.Mesh(
        spindleGeo(0.09, 0.09, 1.1, 8),
        new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.35, metalness: 0.9 }),
      );
      piston.position.set(sx * (doorW / 2 + 0.5), WALL_H + 1.0, -HD + 0.2);
      piston.rotation.x = 0.9;
      g.add(piston);
    }
    // deeper than the piston towers it crosses — kills the z-fight
    const lintel = new THREE.Mesh(plateGeo(doorW + 2.2, 0.6, 1.36), hazard);
    lintel.position.set(0, WALL_H + 0.9, -HD - 0.4);
    lintel.castShadow = true;
    g.add(lintel);
    const doorLamp = new THREE.Mesh(plateGeo(0.7, 0.18, 0.18), this.doorLampMat);
    doorLamp.position.set(0, WALL_H + 0.9, -HD + 0.28);
    g.add(doorLamp);
  }

  /** sealed containment lock — coolant ducts, the reactor */
  private buildContainmentDoor(g: THREE.Group, doorW: number) {
    const HD = ARENA_D / 2;
    const slabMat = new THREE.MeshStandardMaterial({ color: 0x2e3a34, roughness: 0.45, metalness: 0.8 });
    this.doorCore(g, doorW, slabMat);
    // porthole in the slab
    const port = new THREE.Mesh(
      spindleGeo(0.32, 0.32, 0.85, 14),
      new THREE.MeshBasicMaterial({ color: 0x184a2a }),
    );
    port.rotation.x = Math.PI / 2;
    port.position.set(0, 1.25, -HD - 0.4);
    this.doorSlab.add(port);
    port.position.set(0, 1.25 - WALL_H / 2, 0);
    // rounded pylons + warning ring lamps
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x3a443e, roughness: 0.5, metalness: 0.75 });
    for (const sx of [-1, 1]) {
      const py = new THREE.Mesh(spindleGeo(0.42, 0.5, WALL_H + 0.8, 10), pylonMat);
      py.position.set(sx * (doorW / 2 + 0.4), (WALL_H + 0.8) / 2, -HD - 0.4);
      py.castShadow = true;
      g.add(py);
      const ring = new THREE.Mesh(raceGeo(0.44, 0.05), new THREE.MeshBasicMaterial({ color: 0x5adc9a }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(sx * (doorW / 2 + 0.4), WALL_H + 0.5, -HD - 0.4);
      g.add(ring);
    }
    const lintel = new THREE.Mesh(plateGeo(doorW + 1.8, 0.4, 1.0), pylonMat);
    lintel.position.set(0, WALL_H + 0.4, -HD - 0.4);
    g.add(lintel);
    const doorLamp = new THREE.Mesh(plateGeo(0.5, 0.16, 0.16), this.doorLampMat);
    doorLamp.position.set(0, WALL_H + 0.4, -HD + 0.05);
    g.add(doorLamp);
  }

  /** plain crew hatch — quarters, mess, hydroponics */
  private buildCrewDoor(g: THREE.Group, doorW: number) {
    const HD = ARENA_D / 2;
    const slabMat = new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.6, metalness: 0.5 });
    this.doorCore(g, doorW, slabMat);
    // window slit + handle wheel
    const slit = new THREE.Mesh(plateGeo(0.8, 0.18, 0.86), new THREE.MeshBasicMaterial({ color: 0x2a2416 }));
    slit.position.set(0, 1.45 - WALL_H / 2, 0);
    this.doorSlab.add(slit);
    const wheel = new THREE.Mesh(
      raceGeo(0.22, 0.045),
      new THREE.MeshStandardMaterial({ color: 0x6a3025, roughness: 0.5, metalness: 0.7 }),
    );
    wheel.position.set(0, 0.95 - WALL_H / 2, 0.46);
    this.doorSlab.add(wheel);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x54504a, roughness: 0.6, metalness: 0.55 });
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(plateGeo(0.35, WALL_H + 0.3, 1.0), frameMat);
      col.position.set(sx * (doorW / 2 + 0.18), (WALL_H + 0.3) / 2, -HD - 0.4);
      g.add(col);
    }
    const lintel = new THREE.Mesh(plateGeo(doorW + 1.0, 0.35, 1.06), frameMat);
    lintel.position.set(0, WALL_H + 0.15, -HD - 0.4);
    g.add(lintel);
    // a small home-made sign lamp, still warm
    const doorLamp = new THREE.Mesh(plateGeo(0.34, 0.14, 0.14), this.doorLampMat);
    doorLamp.position.set(0, WALL_H + 0.15, -HD + 0.02);
    g.add(doorLamp);
  }

  /** the ship's hull with its airlock — the entry the whole surface walk leads to */
  private buildAirlockDoor(g: THREE.Group, rng: Rng, doorW: number) {
    const HD = ARENA_D / 2;
    const hullMat = texturedStd('panel', 0x5c5348, 0.55, 0.7, 3, 2.2);
    // the hull towers over the north edge — plates, ribs, scorch
    for (const [w, h, x, tilt] of [
      [9.5, 6.5, -7.4, 0.06],
      [9.5, 7.5, 7.4, -0.05],
      [5, 5.6, -2.2, 0.02],
      [5, 6.2, 2.2, -0.03],
    ] as [number, number, number, number][]) {
      if (Math.abs(x) < doorW / 2 + 1 && h < 6) continue;
      const plate = new THREE.Mesh(plateGeo(w, h, 1.2), hullMat);
      plate.position.set(x, h / 2 - 0.3, -HD - 0.7);
      plate.rotation.z = tilt;
      plate.castShadow = true;
      plate.receiveShadow = true;
      g.add(plate);
    }
    // ribs
    for (let i = 0; i < 5; i++) {
      const rx = -10 + i * 5 + rng.range(-0.5, 0.5);
      if (Math.abs(rx) < doorW / 2 + 0.8) continue;
      const rib = new THREE.Mesh(plateGeo(0.5, 7.5, 1.5), hullMat);
      rib.position.set(rx, 3.3, -HD - 0.6);
      rib.castShadow = true;
      g.add(rib);
    }
    // the airlock: recessed frame, heavy hatch, orange guide strips
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a352c, roughness: 0.45, metalness: 0.8 });
    this.doorCore(
      g,
      doorW,
      new THREE.MeshStandardMaterial({ color: 0x33302a, roughness: 0.5, metalness: 0.75 }),
      WALL_H + 0.8,
      1.0,
    );
    for (const sx of [-1, 1]) {
      const jamb = new THREE.Mesh(plateGeo(0.7, WALL_H + 1.6, 1.4), frameMat);
      jamb.position.set(sx * (doorW / 2 + 0.4), (WALL_H + 1.6) / 2, -HD - 0.5);
      jamb.castShadow = true;
      g.add(jamb);
      const strip = new THREE.Mesh(
        plateGeo(0.12, WALL_H + 1.2, 0.1),
        new THREE.MeshBasicMaterial({ color: 0xff8a3a }),
      );
      strip.position.set(sx * (doorW / 2 + 0.12), (WALL_H + 1.2) / 2, -HD + 0.12);
      g.add(strip);
      this.pulseLights.push({
        light: (() => {
          const l = new THREE.PointLight(0xff8a3a, 22, 10, 1.8);
          l.position.set(sx * (doorW / 2 + 0.6), 1.8, -HD + 1.2);
          g.add(l);
          return l;
        })(),
        base: 22,
        amp: 5,
        speed: 1.1,
        phase: sx,
      });
    }
    const lintel = new THREE.Mesh(plateGeo(doorW + 2.4, 0.7, 1.5), frameMat);
    lintel.position.set(0, WALL_H + 1.15, -HD - 0.5);
    lintel.castShadow = true;
    g.add(lintel);
    const doorLamp = new THREE.Mesh(plateGeo(0.6, 0.18, 0.18), this.doorLampMat);
    doorLamp.position.set(0, WALL_H + 1.15, -HD + 0.3);
    g.add(doorLamp);
  }

  /** a canyon pass blocked by wreck debris — surface-to-surface transitions */
  private buildCanyonPass(g: THREE.Group, rng: Rng, doorW: number) {
    const HD = ARENA_D / 2;
    const rockMat = texturedStd('rock', 0x557683, 0.95, 0.05, 1.2);
    // outcrops flanking the pass — pushed apart so the gap reads WIDE
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const s = rng.range(1.6, 3.2) - i * 0.3;
        const rk = new THREE.Mesh(rockGeo(rng.int(0, 5)), rockMat);
        rk.scale.set(s, s * rng.range(0.8, 1.3), s);
        rk.position.set(sx * (doorW / 2 + 2.1 + i * 2.2), s * 0.45, -HD - s * 1.21 - rng.range(0.73, 1.4));
        rk.rotation.set(rng.next() * 3, rng.next() * 3, rng.next() * 3);
        rk.castShadow = true;
        rk.receiveShadow = true;
        g.add(rk);
      }
    }
    // the gate: a slab of fallen hull wedged across the (wider) gap
    const wreck = new THREE.MeshStandardMaterial({ color: 0x453d35, roughness: 0.6, metalness: 0.65 });
    this.doorCore(g, doorW + 1.6, wreck, WALL_H + 0.7, 0.5);
    this.doorSlab.rotation.z = 0.07;
    // salvage beacon bolted to it + fires burning at the outcrops' feet
    const doorLamp = new THREE.Mesh(plateGeo(0.3, 0.16, 0.16), this.doorLampMat);
    doorLamp.position.set(0.6, WALL_H - 0.4 - WALL_H / 2, 0.3);
    this.doorSlab.add(doorLamp);
    for (const sx of [-1, 1]) {
      const fl = new THREE.PointLight(0xff6a1c, 16, 9, 1.8);
      fl.position.set(sx * (doorW / 2 + 1.6), 1.0, -HD + 0.8);
      g.add(fl);
      this.pulseLights.push({ light: fl, base: 16, amp: 5, speed: 5.5, phase: sx * 2 });
      this.vents.push({
        pos: new THREE.Vector3(sx * (doorW / 2 + 1.6), 0.2, -HD + 0.4),
        kind: 'fire',
        rate: 5,
      });
    }
  }

  /**
   * Build the room for a given descent depth. The zone system (zones.ts) owns
   * what each room *is* — surfaces, palette, set dressing, animated lights,
   * ambient vents. Deliberate design, not random clutter.
   */
  buildRoom(random: Rng, opts: { boss: boolean; elite: boolean; room: number }, variant?: number): RoomBuild {
    // Rooms with a variable plan have two pre-built arrangements. Breakable
    // props, enemies and drops use the run seed independently on every visit.
    const count = layoutCount(opts.room);
    const key = opts.room + 16 * (variant ?? random.int(0, count - 1));
    const rng = new Rng(0x2d0b1 ^ (key * 5581));
    if (this.roomGroup) this.scene.remove(this.roomGroup);
    if (this.shellGroup) this.scene.remove(this.shellGroup);
    const zone = zoneForRoom(opts.room);
    const hull = hullFor(opts.room);
    this.floor.geometry = hull?.deck ?? this.rectangularDeck;

    // surfaces
    const fset = this.floorSets[zone.floorTex];
    this.floorMat.normalScale.setScalar(zone.outdoor ? 0.61 : 0.84);
    this.floorMat.map = fset.map;
    this.floorMat.roughnessMap = fset.roughnessMap;
    this.floorMat.normalMap = fset.normalMap;
    // texel density stays square on the 24×30 floor. Ground tiles at half
    // the old tile size — twice the texel density, no more blur (the noise
    // fields tile seamlessly now, so the repetition doesn't show).
    const repX = zone.floorTex === 'ground' ? 3.2 : 2.8;
    const repY = zone.floorTex === 'ground' ? 4.0 : 3.5;
    for (const t of [fset.map, fset.roughnessMap, fset.normalMap, fset.aoMap]) {
      if (t) t.repeat.set(repX, repY);
    }
    this.floorMat.aoMap = fset.aoMap ?? null;
    this.floorMat.aoMapIntensity = zone.outdoor ? 1 : zone.floorTex === 'tile' ? 0 : 0.18;
    this.floorMat.color
      .setHex(zone.floorTint)
      .multiplyScalar(zone.outdoor ? 1.32 : zone.floorTex === 'tile' ? 1.07 : 1.55);
    this.floorMat.metalness = zone.outdoor ? 0.05 : zone.floorTex === 'tile' ? 0.079 : 0.43;
    // per-zone floor finish: 1 = dead matte, lower = worn metal / waxed tile
    // (the roughness map still varies it per-texel — scratches shine first)
    this.floorMat.roughness = zone.floorGloss ?? 1;
    this.floorMat.envMapIntensity = (zone.floorGloss ?? 1) < 1 ? 1.7 : 1;
    this.floorMat.needsUpdate = true;
    this.zoneFloorTint = this.floorMat.color.getHex();

    this.lampColor.setHex(zone.lamp);
    this.rig = rigFor(opts.room);
    this.mist.uniforms.thickness.value = [8, 11, 12].includes(opts.room) ? 0.98 : 0.62;
    this.mist.uniforms.tint.value.setHex(this.rig.sky).multiplyScalar(this.rig.blackout ? 0.16 : 0.39);
    this.seedFog(rng, zone.fogSheets ?? (zone.floorTex === 'ground' ? 1.5 : 1));

    const wset = this.wallSets[zone.wallTex];
    this.wallMat.map = wset.map;
    this.wallMat.roughnessMap = wset.roughnessMap;
    this.wallMat.normalMap = wset.normalMap;
    this.wallMat.aoMap = wset.aoMap ?? null;
    this.wallMat.color.setHex(zone.wallTint);
    this.wallMat.metalness = zone.wallTex === 'rock' ? 0.05 : 0.5;
    this.wallMat.needsUpdate = true;

    // perimeter + themed door (open horizon outdoors, bulkheads indoors)
    this.skirtMat.color.setHex(zone.floorTint).multiplyScalar(1.32);

    this.beams.setRoom(this.rig);
    const { color, strength, fill, x, z } = this.rig;
    this.key.color.setHex(color);
    this.key.intensity = this.keyStrength = strength;
    this.key.position.set(x, 14, z);
    setAperture(opts.room, x, z);
    this.hemi.intensity = fill * 1.65;
    this.hemi.color.setHex(this.rig.sky);
    this.hemi.groundColor.setHex(this.rig.bounce);
    this.scene.environmentIntensity = fill;

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.setHex(this.rig.haze);
    fog.density = zone.fogDensity * 0.93;

    const cached = this.layouts.get(key);
    if (cached) {
      const build = cached();
      this.surface.stamp(opts.room, zone, build, key);
      if (hull) build.colliders.push(...hull.cover);
      return build;
    }
    this.roomGroup = new THREE.Group();
    this.scene.add(this.roomGroup);
    this.blinks = [];
    this.pulseLights = [];
    this.spins = [];
    this.sways = [];
    this.pistons = [];
    this.vents = [];
    this.buildShell(zone, rng);
    this.beams.mount(this.roomGroup);
    const fx: FxReg = {
      blink: (mat, on, off, speed, phase = 0) =>
        this.blinks.push({ mat, on: new THREE.Color(on), off: new THREE.Color(off), speed, phase }),
      pulseLight: (light, base, amp, speed, phase = 0) =>
        this.pulseLights.push({ light, base, amp, speed, phase }),
      spin: (o, axis, speed) => this.spins.push({ o, axis, speed }),
      sway: (o, amp, speed) => this.sways.push({ o, amp, speed }),
      piston: (o, amp, speed, phase = 0) => this.pistons.push({ o, baseY: o.position.y, amp, speed, phase }),
    };
    const build = zone.decorate(this.roomGroup, rng, fx);
    if (build.belts) fitConveyors(this.roomGroup, build.belts);
    this.details = detailRoom(this.roomGroup, zone, opts.room, build);
    this.surface.stamp(opts.room, zone, build, key);

    // elite rooms get a hunting strobe regardless of zone
    if (opts.elite) {
      const strobe = new THREE.PointLight(0xff2a1a, 0, 14, 1.8);
      strobe.position.set(0, 3, 0);
      this.roomGroup.add(strobe);
      this.pulseLights.push({ light: strobe, base: 6, amp: 6, speed: 2.6, phase: 0 });
    }

    build.reservations = reservations(this.roomGroup);
    this.freezeStaticMatrices(build);
    const restore = this.cacheLayout(build, key);
    this.layouts.set(key, restore);
    const active = restore();
    if (hull) active.colliders.push(...hull.cover);
    return active;
  }

  // Compose fixed transforms once. Animated parents still propagate their
  // world matrices to children whose local transforms stay frozen.
  private freezeStaticMatrices(build: RoomBuild) {
    const freeze = (o: THREE.Object3D) => {
      weatherParts(o);
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    };
    this.roomGroup?.traverse(freeze);
    this.shellGroup?.traverse(freeze);
    for (const s of this.spins) s.o.matrixAutoUpdate = true;
    for (const s of this.sways) s.o.matrixAutoUpdate = true;
    for (const p of this.pistons) p.o.matrixAutoUpdate = true;

    // An unmoving child of a piston, opening door or breakable rack is
    // still dynamic. Only cache entire branches that stay fixed until exit.
    const mark = (o: THREE.Object3D) => {
      if (o.matrixAutoUpdate || o === this.doorSlab || build.explosives?.some((e) => e.mesh === o)) return;
      if (o.castShadow) this.fixedCasters.add(o);
      for (const child of o.children) mark(child);
    };
    if (this.roomGroup) mark(this.roomGroup);
    if (this.shellGroup) mark(this.shellGroup);
  }

  private initFog() {
    this.fogMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.mist, 22);
    this.fogMesh.layers.set(FX_LAYER);
    this.fogMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fogMesh.frustumCulled = false;
    this.fogMesh.renderOrder = 1;
    this.scene.add(this.fogMesh);
  }

  private seedFog(rng: Rng, density: number) {
    this.fogData = [];
    this.fogFrame = 1;
    const n = Math.min(22, Math.round(16 * density));
    for (let i = 0; i < n; i++) {
      this.fogData.push({
        x: rng.range(-11, 11),
        z: rng.range(-ARENA_D / 2 + 1, ARENA_D / 2 - 1),
        y: rng.range(0.4, 1.5),
        s: rng.range(3.6, 7.4),
        phase: rng.range(0, Math.PI * 2),
      });
    }
    this.fogMesh.count = n;
  }

  setDoorOpen(open: boolean) {
    if (!this.doorSlab) return; // shell not built yet (first loadRoom)
    this.gateOpen = open;
    if (!open) {
      this.doorTravel = 0;
      this.doorSlab.position.y = this.doorY;
      this.doorSlab.visible = true;
    }
    this.doorGlow.intensity = open ? 14 : 0;
    this.doorFrameMat.emissive.setHex(open ? 0x1a4a26 : 0x000000);
    this.doorLampMat.color.setHex(open ? 0x38e05a : 0x5a1410);
  }

  setScorched(on: boolean) {
    this.floorMat.color.setHex(on ? 0x35302a : this.zoneFloorTint);
  }

  addShake(amount: number) {
    // A volley may land dozens of times in a tick. Preserve a heavy blast
    // without pinning camera shake at maximum throughout sustained fire.
    this.trauma = Math.min(1, Math.max(this.trauma, amount) + 0.18 * Math.min(this.trauma, amount));
  }

  /** GTAO controls in the F4 lighting panel. */
  setGtao(p: { intensity?: number; radius?: number; thickness?: number; scale?: number }) {
    if (p.intensity !== undefined) this.gtao.blendIntensity = p.intensity;
    const mat: Record<string, number> = {};
    if (p.radius !== undefined) mat.radius = p.radius;
    if (p.thickness !== undefined) mat.thickness = p.thickness;
    if (p.scale !== undefined) mat.scale = p.scale;
    if (Object.keys(mat).length > 0) this.gtao.updateGtaoMaterial(mat);
  }

  /** the FX overlay renders with the camera on FX_LAYER only — every light
   * must be enabled there too, so the lit haze still catches the practicals */
  private tagLightsForFx() {
    this.scene.traverse((o) => {
      if ((o as THREE.Light).isLight) o.layers.enable(FX_LAYER);
    });
  }

  /** brief warm flash at the player's weapon — every shot has a light source */
  muzzleFlash(x: number, z: number) {
    this.muzzle.position.set(x, 1.1, z);
    this.muzzleT = 0.06;
  }

  /** borrow a pooled light (returns null when the pool is dry — degrade gracefully) */
  lendLight(color: number, intensity: number, range: number): THREE.PointLight | null {
    for (const l of this.lightPool) {
      if (l.userData.free) {
        l.userData.free = false;
        l.color.setHex(color);
        l.intensity = intensity;
        l.distance = range;
        return l;
      }
    }
    return null;
  }

  releaseLight(l: THREE.PointLight | null) {
    if (!l) return;
    l.intensity = 0;
    l.position.set(0, -50, 0);
    l.userData.free = true;
    l.userData.life = 0;
    l.userData.flare = false;
  }

  releaseAllLights() {
    for (const l of this.lightPool) this.releaseLight(l);
  }

  setMood(color: number, ambScale: number, dur: number) {
    this.mood = { color: new THREE.Color(color), amb: ambScale, t: dur };
  }

  private static readonly rifts = [rift(false), rift(true)];

  burn(zones: Parameters<Effects['burn']>[0]) {
    this.effects.burn(zones);
  }
  zap(...args: Parameters<Effects['arc']>) {
    this.effects.arc(...args);
  }
  ring(...args: Parameters<Effects['pulse']>) {
    this.effects.pulse(...args);
  }

  detonate(pos: THREE.Vector3, size: number) {
    this.blasts.ignite(pos, size, this.elapsed);
    const flash = this.lendLight(0xff923d, 62 * size, 7 * size);
    if (!flash) return;
    flash.position.set(pos.x, pos.y + 0.9 * size, pos.z);
    flash.userData.life = 0.44;
    flash.userData.flare = true;
  }

  shockField(at: THREE.Vector3, radius: number) {
    this.effects.storm(at, radius);
    this.ring(at, radius, 0x479cff, 0.23);
    const flash = this.lendLight(0x509cff, 76, radius * 1.36);
    if (!flash) return;
    flash.position.copy(at).setY(1.7);
    flash.userData.life = 0.46;
    flash.userData.flare = true;
  }

  levelRing(at: THREE.Vector3) {
    return this.ascension.rise(at, this.elapsed, this.lendLight(0x3695ff, 0, 7.5));
  }

  resetEffects() {
    this.ascension.clear();
    this.salvo.clear();
    this.blasts.clear();
    this.effects.clear();
    this.trauma = this.camLift = this.camLiftTarget = this.muzzleT = this.muzzle.intensity = 0;
    this.mood = null;
    this.ambient.color.copy(this.baseAmbColor);
    this.ambient.intensity = this.AMB_BASE;
    this.key.intensity = this.keyStrength;
    this.releaseAllLights();
  }

  update(dt: number, playerX: number, playerZ = 0) {
    if (this.gateOpen && this.doorTravel < 1) {
      this.doorTravel = Math.min(1, this.doorTravel + dt * 1.72);
      const t = this.doorTravel;
      this.doorSlab.position.y = this.doorY - 4.1 * t * t * (3 - 2 * t);
      this.doorSlab.visible = t < 1;
    }
    this.details?.update(dt);
    this.effects.marine.value.set(playerX, 0.93, playerZ);
    if (this.rig.room === 8) gardenPlayer.value.copy(this.effects.marine.value);
    const now = (this.elapsed += dt);
    instrumentClock.value += dt;
    this.effects.update(dt);
    this.blasts.update(now);
    this.ascension.update(now);
    for (const l of this.lightPool) {
      if (l.userData.flare) l.intensity *= Math.exp(-dt * 11);
      if (l.userData.life > 0 && (l.userData.life -= dt) <= 0) this.releaseLight(l);
    }
    // The damaged work lights dim independently. Each fixture and its pool fade
    // together, keeping the rest of the room steady during a power dip.
    for (const c of this.cornerLights) {
      const power = supply(now, c.phase + this.rig.room);
      c.light.intensity = c.base * power * (this.rig.blackout ? 0.39 : 1);
      c.lamp.color.copy(this.lampColor).multiplyScalar(power);
    }
    for (let i = 0; i < this.parked.length; i++) {
      const light = this.parked[i];
      if (light.visible && light.userData.watts) {
        const feed = supply(now, this.rig.room * 1.4 + i * 2.8);
        light.intensity = light.userData.watts * (0.25 + 0.75 * feed);
      }
    }
    // zone set dressing: blinking indicators, pulsing lights, machinery motion
    for (const b of this.blinks) {
      const s = Math.sin(now * b.speed * Math.PI * 2 + b.phase);
      if (b.speed < 1) {
        // slow entries breathe instead of switching
        b.mat.color.copy(b.off).lerp(b.on, 0.5 + 0.5 * s);
      } else {
        b.mat.color.copy(s > -0.2 ? b.on : b.off);
      }
    }
    for (const pl of this.pulseLights) {
      const watts = Math.max(0, pl.base + Math.sin(now * pl.speed + pl.phase) * pl.amp);
      pl.light.intensity = this.rig.blackout ? watts * 0.49 : watts;
    }
    for (const sp of this.spins) {
      const angle = sp.speed * dt;
      if (sp.axis === 'y') sp.o.rotateY(angle);
      else if (sp.axis === 'x') sp.o.rotateX(angle);
      else sp.o.rotateZ(angle);
    }
    for (const sw of this.sways) {
      sw.o.rotation.z = Math.sin(now * sw.speed) * sw.amp;
      sw.o.rotation.x = Math.sin(now * sw.speed * 0.7 + 1) * sw.amp * 0.6;
    }
    for (const pi of this.pistons) {
      pi.o.position.y = pi.baseY + Math.abs(Math.sin(now * pi.speed + pi.phase)) * pi.amp;
    }

    // ground mist: horizontal sheets drifting just above the floor. The drift
    // is a slow sin — recompute every OTHER frame (imperceptible) and only the
    // active slots.
    this.fogFrame ^= 1;
    if (this.fogData.length > 0 && this.fogFrame === 0) {
      for (let i = 0; i < this.fogData.length; i++) {
        const f = this.fogData[i];
        fogPos.set(
          f.x + Math.sin(now * 0.06 + f.phase) * 1.6,
          0.25 + (f.y - 0.4) * 0.35 + Math.sin(now * 0.1 + f.phase * 2) * 0.06,
          f.z + Math.cos(now * 0.05 + f.phase) * 1.1,
        );
        fogQ.setFromEuler(fogEuler.set(-Math.PI / 2, 0, f.phase + now * 0.015));
        fogM.compose(fogPos, fogQ, fogScl.set(f.s * 1.3, f.s * 1.1, 1));
        this.fogMesh.setMatrixAt(i, fogM);
      }
      this.fogMesh.instanceMatrix.needsUpdate = true;
    }

    // muzzle flash decay
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    this.muzzle.intensity = this.muzzleT > 0 ? 55 : 0;

    // mood: tint ambient AND pull the key down so set pieces own the screen
    if (this.mood) {
      this.mood.t -= dt;
      this.ambient.color.copy(this.mood.color);
      this.ambient.intensity = this.mood.amb;
      this.key.intensity += (this.keyStrength * 0.3 - this.key.intensity) * Math.min(1, dt * 6);
      if (this.mood.t <= 0) this.mood = null;
    } else {
      this.ambient.color.lerp(this.baseAmbColor, Math.min(1, dt * 3));
      this.ambient.intensity += (this.AMB_BASE - this.ambient.intensity) * Math.min(1, dt * 3);
      this.key.intensity += (this.keyStrength - this.key.intensity) * Math.min(1, dt * 3);
    }

    // menu close-up: dolly in on the crusader, ignore the arena rig
    if (this.hangar.root.parent) {
      this.hangar.update(dt, this.camera);
      return;
    }

    // Follow the player's feet, keeping the same viewing angle and field of view.
    // Ease off horizontally only near the hull, where there is no more deck.
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    const sh = this.trauma * 0.19;
    const t = this.elapsed;
    if (this.playerCamera) return this.playerCamera.update(dt, playerX, playerZ, sh * Math.cos(t * 72));
    const edge = playerX / (ARENA_W / 2);
    const width = THREE.MathUtils.clamp((this.camera.aspect - 0.6) * 0.19, 0, 0.32);
    const camX = playerX * (0.985 - width * edge * edge);
    // Give narrow phone screens extra sight past the thumb and lower HUD.
    const height = touchDevice && this.camera.aspect < 1 ? this.camBase.y * 1.12 : this.camBase.y;
    const target = this.focusFor(playerZ);
    // Keep sudden reversals and fast movement inside the same short leash.
    this.camFocusZ =
      target + THREE.MathUtils.clamp((this.camFocusZ - target) * Math.exp(-dt * 13), -0.65, 0.65);
    this.camLift += (this.camLiftTarget - this.camLift) * Math.min(1, dt * 3);
    this.camera.position.set(
      this.camBase.x + camX + sh * (0.61 * Math.sin(t * 61) + 0.39 * Math.sin(t * 85)),
      height + this.camLift + sh * 0.75 * Math.cos(t * 72),
      this.camBase.z + this.camFocusZ + sh * 0.51 * Math.sin(t * 52),
    );
    this.camera.lookAt(tmpV.set(camX, 0, this.camFocusZ));
  }

  /** Tear down the room and return to the hangar lighting. */
  clearRoom() {
    this.details = undefined;
    this.belts = undefined;
    this.gateOpen = false;
    this.resetEffects();
    this.fogMesh.count = 0;
    setAperture(0);
    this.beams.setRoom();
    this.hemi.color.setHex(0x91bde5);
    this.hemi.groundColor.setHex(0x5e4435);
    this.scene.environmentIntensity = 0.27;
    this.key.intensity = this.keyStrength = 3.2;
    this.key.position.set(-13, 16, -3);
    this.hemi.intensity = 0.82;
    this.key.color.setHex(0xb6d5f7);
    if (this.roomGroup) {
      this.scene.remove(this.roomGroup);
      this.roomGroup = null;
    }
    if (this.shellGroup) {
      this.scene.remove(this.shellGroup);
      this.shellGroup = null;
    }
    this.blinks = [];
    this.pulseLights = [];
    this.spins = [];
    this.sways = [];
    this.pistons = [];
    this.vents = [];
    this.fogData = [];
    this.cornerLights = [];
    this.releaseAllLights();
    this.key.shadow.needsUpdate = true;
  }

  /** world → screen-space pixels (for DOM targeting overlays) */
  toScreen(x: number, y: number, z: number): { x: number; y: number } {
    tmpV.set(x, y, z).project(this.camera);
    // Targets behind the camera would otherwise mirror onto the forward view.
    if (this.playerCamera && !(tmpV.z >= -1 && tmpV.z <= 1)) return { x: -innerWidth, y: -innerHeight };
    return {
      x: (tmpV.x * 0.5 + 0.5) * window.innerWidth,
      y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  private focusFor(z: number) {
    return THREE.MathUtils.clamp(z - 1.55, -ARENA_D / 2 + 2.6, ARENA_D / 2 - 4.3);
  }

  snapCamera(playerZ: number, cover?: RoomBuild['colliders']) {
    this.playerCamera?.reset(cover);
    this.camFocusZ = this.focusFor(playerZ);
  }

  // Use the same light count and offscreen color space as the real draw.
  // Compiling against the canvas would create a second set of tone-mapped shaders.
  compileWorld() {
    this.matchLights();
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.worldSize);
    try {
      return this.renderer.compileAsync(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(previous);
    }
  }

  render(delay = 0) {
    this.effectClock.value = this.elapsed - delay;
    this.salvo.sample(delay);
    if (this.belts) for (const belt of this.belts) belt.draw(delay);
    this.matchLights();
    applyDepthLighting(this.key, this.hemi, this.scene, this.roomGroup ? this.rig : null);
    this.beams.sample(this.effectClock.value);
    if (this.suitLight) {
      const { x, z } = this.effects.marine.value;
      this.suitLight.position.set(x - 0.39, 2.62, z + 0.54);
    }
    this.scene.updateMatrixWorld();
    this.bolts.draw(this.camera);
    this.renderer.info.reset();
    const shadow = this.key.shadow;
    if (this.hangar.root.parent) shadow.needsUpdate = false;
    else if (!this.staticShadows && this.roomGroup)
      return this.sceneryShadows.render(
        this.renderer, this.key, this.roomGroup, this.fixedCasters, () => this.drawLit(),
      );
    else if (!this.staticShadows) shadow.needsUpdate = true;
    if (!shadow.needsUpdate || !this.staticShadows) return this.drawLit();

    // Bake only the fixed scenery on entry to Lite/Mobile or a different layout.
    // Actors retain their contact sprites. Restore all caster flags for
    // pooled objects and for a switch back to live shadows in the same room.
    const omitted: THREE.Mesh[] = [];
    this.scene.traverseVisible((o) => {
      if (o instanceof THREE.Mesh && o.castShadow && !this.fixedCasters.has(o)) {
        omitted.push(o);
        o.castShadow = false;
      }
    });
    try {
      this.drawLit();
    } finally {
      for (const mesh of omitted) mesh.castShadow = true;
    }
  }

  private drawLit() {
    // Mood pulses integrate the ungraded intensities across ticks. Never
    // feed a preview multiplier back into the next simulation step.
    const key = this.key.intensity,
      ambient = this.ambient.intensity;
    const look = activeLook();
    this.key.intensity *= look.direct;
    this.ambient.intensity *= look.ambient;
    try {
      this.pipeline.render(this.trauma);
    } finally {
      this.key.intensity = key;
      this.ambient.intensity = ambient;
    }
  }
}
