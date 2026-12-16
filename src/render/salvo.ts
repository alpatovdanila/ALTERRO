import * as T from 'three';
import type { Game } from '../game/game';
import { FX_LAYER } from './pipeline';

// Only the outbound visual is batched. The strike still resolves every target
// present at lock time, including enemies that surfaced during the launch.
const CAPACITY = 16;
const UP = new T.Vector3(0, 1, 0);
const EXHAUST = { size: 0.62, rise: 1.7, life: 0.67 };

// Bake small painted bands into one linear strip, shared by every launch.
// Sampling along the height keeps those bands sharp on the tapered profile.
function shellPaint() {
  const keys = [
    [0, 0xffb565],
    [0.075, 0x271e1e],
    [0.115, 0x7d7772],
    [0.24, 0x392c2a],
    [0.28, 0xff6623],
    [0.31, 0xe9bc89],
    [0.36, 0x483e38],
    [0.4, 0x808689],
    [0.63, 0xadc2c6],
    [0.66, 0x382e2b],
    [0.69, 0xe38b36],
    [0.74, 0xf6ab47],
    [0.77, 0x362a26],
    [0.83, 0x83746e],
    [0.96, 0x342622],
    [1.01, 0xffecd4],
  ];
  const size = 128,
    data = new Uint8Array(4 * size);
  const c = new T.Color(),
    end = new T.Color();
  let j = 1;
  for (let i = 0; i < size; i++) {
    const y = ((i + 0.5) * 1.01) / size;
    while (keys[j][0] < y) j++;
    const [y0, a] = keys[j - 1],
      [y1, b] = keys[j];
    c.setHex(a).lerp(end.setHex(b), (y - y0) / (y1 - y0));
    data.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4);
  }
  const map = new T.DataTexture(data, 1, size);
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// A tapered shell with swept tail vanes. The origin is at the exhaust so the
// body and its plume can use the same moving attachment point.
function shell() {
  const pos: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const uv: number[] = [];
  const bands = [
    [0, 0.086],
    [0.075, 0.066],
    [0.115, 0.101],
    [0.28, 0.103],
    [0.77, 0.085],
    [0.96, 0.033],
    [1.01, 0.005],
  ];
  const sides = 8;
  const color = new T.Color();
  for (const [j, [height, radius]] of bands.entries()) {
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      pos.push(Math.cos(a) * radius, height, Math.sin(a) * radius);
      const shade = 0.74 + 0.52 * Math.cos(2 * a + 0.55) + 0.21 * Math.sin(a + 1.2);
      colors.push(shade, shade, shade);
      uv.push(0.5, height / 1.01);
      const n = j * sides + i,
        next = j * sides + ((i + 1) % sides);
      if (j) indices.push(n - sides, n, next, next, next - sides, n - sides);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = 0.45 + (i * Math.PI) / 2,
      base = pos.length / 3;
    for (const [r, h] of [
      [0.08, 0.07],
      [0.197, 0.02],
      [0.189, 0.119],
      [0.084, 0.345],
    ]) {
      pos.push(r * Math.cos(a), h, r * Math.sin(a));
      uv.push(0.5, 1);
      color.setHex(h > 0.1 ? 0x9c9284 : 0x53271b).toArray(colors, colors.length);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  return new T.InstancedMesh(
    geo,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, map: shellPaint() }),
    CAPACITY,
  );
}

function jets() {
  const geo = new T.BufferGeometry();
  geo.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -0.09, 0, 1, -0.09, 0, -1, 1, 0, 1, 1, 0], 3),
  );
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    vertexShader: `
      varying vec2 coord;
      void main(){
        coord=position.xy;
        mat4 pose=modelViewMatrix*instanceMatrix;
        vec3 side=normalize(vec3(pose[1].y,-pose[1].x,0.));
        vec3 center=pose[3].xyz-3.85*position.y*pose[1].xyz;
        gl_Position=projectionMatrix*vec4(center+side*position.x*.48,1.);
      }
    `,
    fragmentShader: `
      varying vec2 coord;
      void main(){
        float t=coord.y;
        float falloff=smoothstep(-.09,.025,t)*(1.-smoothstep(.06,1.,t));
        float r=abs(coord.x)*(1.+2.5*max(0.,t));
        float core=exp(-r*r*50.)*falloff;
        float flame=exp(-r*r*9.)*falloff;
        vec3 heat=vec3(3.9,3.2,1.8)*core*falloff+vec3(1.7,.32,.021)*flame;
        gl_FragColor=vec4(heat,1.);
      }
    `,
  });
  material.forceSinglePass = true;
  const mesh = new T.InstancedMesh(geo, material, CAPACITY);
  mesh.layers.set(FX_LAYER);
  return mesh;
}

export class Salvo {
  private shells = shell();
  private plumes = jets();
  private origins = Array.from({ length: CAPACITY }, () => new T.Vector3());
  private paths = Array.from({ length: CAPACITY }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const fan = (Math.floor(i / 2) * 0.618) % 1;
    const slope = new T.Vector3(side * (0.21 - 0.18 * fan), 1, -0.04 - 0.105 * fan);
    const rotation = new T.Quaternion().setFromUnitVectors(UP, slope.clone().normalize());
    return { side, slope, rotation };
  });
  private matrix = new T.Matrix4();
  private position = new T.Vector3();
  private scale = new T.Vector3();
  private spacing = 0;
  private count = 0;
  private elapsed = 0;
  private launched = 0;

  constructor(scene: T.Scene) {
    for (const mesh of [this.shells, this.plumes]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      scene.add(mesh);
    }
    this.clear();
  }

  warm() {
    this.shells.setMatrixAt(0, this.matrix);
    this.plumes.setMatrixAt(0, this.matrix);
    this.draw(1);
  }

  private draw(n: number) {
    this.shells.count = this.plumes.count = n;
    this.shells.visible = this.plumes.visible = n > 0;
    if (n) this.shells.instanceMatrix.needsUpdate = this.plumes.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.count = this.launched = 0;
    this.elapsed = 0;
    this.draw(0);
  }

  begin(targets: number) {
    this.clear();
    this.count = Math.min(targets, CAPACITY);
    this.spacing = Math.min(0.09, 0.29 / Math.max(1, this.count - 1));
  }

  // Called immediately after posing the marine. Once a shell leaves the
  // animated backpack it stays in world space, even if the player turns.
  update(g: Game, dt: number, launchPoint: (side: number, out: T.Vector3) => T.Vector3) {
    if (!this.count) return;
    this.elapsed += dt;
    for (let i = 0; i < this.count; i++) {
      const age = this.elapsed - i * this.spacing;
      if (age < 0) break;
      const origin = this.origins[i];
      if (i >= this.launched) {
        this.launched++;
        launchPoint(this.paths[i].side, origin);
        g.particles.sparks(origin, 3, UP, 0.45, true);
        g.particles.puff(origin, 1, EXHAUST);
        g.stage.muzzleFlash(origin.x, origin.z);
      }
      if (age < 0.18 && Math.floor(age * 24) > Math.floor(Math.max(0, age - dt) * 24)) {
        this.position.copy(origin).addScaledVector(this.paths[i].slope, this.height(age));
        g.particles.puff(this.position, 1, EXHAUST);
      }
    }
  }

  private height(age: number) {
    return age * (6 + 166 * age);
  }

  // Sample the continuous paths at the same time as the camera. Smoke and
  // launch events above run only once per tick, independent of display Hz.
  sample(delay: number) {
    if (!this.count) return;
    let live = 0;
    for (let i = 0; i < this.launched; i++) {
      const age = this.elapsed - delay - i * this.spacing;
      if (age <= 0) break;
      if (age > 0.39) continue;
      const rise = this.height(age);
      const { slope, rotation } = this.paths[i];
      this.position.copy(this.origins[i]).addScaledVector(slope, rise);
      this.scale.setScalar(0.47 + 0.53 * T.MathUtils.smoothstep(age, 0, 0.104));
      this.shells.setMatrixAt(live, this.matrix.compose(this.position, rotation, this.scale));
      this.scale.y = Math.min(1, rise / 3.85) * (0.94 + 0.06 * Math.cos(age * 134 + i));
      this.plumes.setMatrixAt(live++, this.matrix.compose(this.position, rotation, this.scale));
    }
    this.draw(live);
  }
}
