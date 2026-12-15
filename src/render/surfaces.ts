import * as T from 'three';
import { Rng } from '../core/rng';
import type { RoomBuild, ZoneDef } from './zones';
import { getTexLib } from './textures';

// A single room-sized paint mask. Unlike a floating decal it receives
// the floor's normal map, occlusion, lighting, shadows and weathering.
export class Surfaces {
  private canvas = document.createElement('canvas');
  private paint = new T.CanvasTexture(this.canvas);
  private outside = { value: 0 };
  private accent = { value: new T.Color() };
  private clock = { value: 0 };
  constructor() {
    this.canvas.width = 1152;
    this.canvas.height = 1440;
    this.paint.colorSpace = T.SRGBColorSpace;
    this.paint.anisotropy = 4;
  }

  bind(material: T.MeshStandardMaterial) {
    const lib = getTexLib();
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        paint: { value: this.paint },
        grit: { value: lib.grit },
        ash: { value: lib.ash },
        outside: this.outside,
        accent: this.accent,
        surfaceTime: this.clock,
      });
      shader.vertexShader =
        'varying vec2 worldXZ;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n worldXZ=(modelMatrix*vec4(position,1.)).xz;',
        );
      shader.fragmentShader =
        `
        varying vec2 worldXZ;
        uniform sampler2D paint, grit, ash;
        uniform float outside, surfaceTime;
        uniform vec3 accent;
      ` +
        shader.fragmentShader
          .replace(
            '#include <map_fragment>',
            `
          #include <map_fragment>
          vec2 coords = worldXZ*vec2(1./24.,-1./30.)+.5;
          vec4 ink=texture2D(paint,coords);
          ink.a*=1.-step(.5,max(abs(coords.x-.5),abs(coords.y-.5)));
          vec3 grain=texture2D(grit,worldXZ*.195).rgb;
          float wear=smoothstep(.02,.23,grain.r);
          vec3 crust=texture2D(ash,worldXZ*.079).rgb;
          float shade = smoothstep(.02,.25,texture2D(grit,worldXZ*.037).r);
          if(outside>.5){
            vec3 soil = mix(diffuseColor.rgb * vec3(.7,.82,.98), grain*vec3(.43,.39,.33),.17+.54*shade);
            float luma = dot(soil,vec3(.25,.65,.1));
            float hot = crust.r-1.42*crust.b;
            float heat = smoothstep(.25,.68,hot)*(1.-smoothstep(.59,.83,hot));
            heat *= smoothstep(.24,.62,grain.r);
            diffuseColor.rgb=mix(vec3(luma)*vec3(.63,.78,1.12),soil,.24) * (.49+.85*shade);
            totalEmissiveRadiance += vec3(1.,.165,.019)*heat*(.22+shade*.94)*(.74+.22*sin(surfaceTime*2.+worldXZ.x));
          } else {
            diffuseColor.rgb*=vec3(.85,1.,1.15)*(.67+.34*shade);
            float strip=exp(-abs(abs(worldXZ.x)-9.65)*1.3);
            totalEmissiveRadiance += strip*accent*.037*(.4+wear);
          }
          diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a*(.42+.58*wear));
        `,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `
          #include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor+.18*shade-.11*wear, .36, 1.);
        `,
          );
    };
  }
  update(dt: number) {
    this.clock.value += dt;
  }
  stamp(room: number, zone: ZoneDef, build: RoomBuild) {
    this.outside.value = zone.outdoor ? 1 : 0;
    this.accent.value.setHex(zone.accent);
    const c = this.canvas.getContext('2d')!;
    c.setTransform(48, 0, 0, 48, 576, 720);
    c.clearRect(-12, -15, 24, 30);
    const rng = new Rng(room * 8191);
    const stain = (x: number, z: number, r: number, strength: number) => {
      const s = c.createRadialGradient(x, z, 0, x, z, r);
      s.addColorStop(0, 'rgba(3,5,7,' + strength + ')');
      s.addColorStop(0.52, 'rgba(9,8,7,' + strength * 0.67 + ')');
      s.addColorStop(1, 'transparent');
      c.fillStyle = s;
      c.fillRect(x - r, z - r, 2 * r, 2 * r);
    };
    if (zone.outdoor) {
      // Two charred skid trails fan away from the crash.
      for (let i = 0; i < 580; i++) {
        const z = rng.range(-15, 15);
        const x = rng.pick([-1, 1]) * 2.4 + Math.sin(z * 0.11) * 2 + rng.range(-0.55, 0.55);
        c.fillStyle = 'rgba(12,9,10,' + rng.range(0.08, 0.38) + ')';
        c.save();
        c.translate(x, z);
        c.rotate(0.21 * Math.cos(z * 0.11));
        c.fillRect(0, 0, rng.range(0.02, 0.14), rng.range(0.18, 1.36));
        c.restore();
      }
    } else {
      const color = '#' + new T.Color(zone.lamp).getHexString() + '8c';
      c.lineWidth = 0.055;
      c.strokeStyle = color;
      c.fillStyle = color;
      for (const sign of [-1, 1]) {
        c.fillRect(sign * 9.85, -15, 0.08, 30);
        c.fillRect(sign * 9.63, -15, 0.032, 30);
        for (let i = -14; i < 15; i += 0.58) {
          c.save();
          c.translate(sign * 10.15, i);
          c.rotate(0.45 * sign);
          c.fillRect(-0.14, -0.045, 0.4, 0.14);
          c.restore();
        }
        for (const z of [-10, -4, 2, 8, 14]) {
          c.fillRect(sign * 2.35, z - 1, 0.066, 1.53);
          c.fillRect(sign * 2.35, z - 1, sign * 0.55, 0.066);
          c.fillRect(sign * 2.35, z + 0.45, sign * 0.55, 0.066);
        }
      }
      const code = String(room).padStart(2, '0');
      c.textAlign = 'center';
      {
        const z = room === 11 ? 10.7 : 8.8;
        c.fillStyle = '#c4d2da6e';
        c.font = '900 2.45px Arial';
        c.fillText(code, 0, z);
        c.font = 'bold .38px Arial';
        c.fillText(zone.name.toUpperCase(), 0, z + 0.55, 4);
        c.fillStyle = color;
        c.fillRect(-1.3, z - 2.11, 2.6, 0.09);
      }
      c.lineWidth = 0.115;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.moveTo(-1, -12.7 - i * 0.59);
        c.lineTo(0, -13.1 - i * 0.59);
        c.lineTo(1, -12.7 - i * 0.59);
        c.stroke();
      }
      if (room === 15 || room === 12) {
        c.save();
        if (room === 12) {
          c.translate(0, -7);
          c.scale(0.69, 0.69);
        }
        for (const r of [4.1, 4.32, 7.36]) {
          c.beginPath();
          c.arc(0, 0, r, 0, Math.PI * 2);
          c.stroke();
        }
        for (let i = 0; i < 96; i++) {
          c.save();
          c.rotate((i * Math.PI) / 48);
          c.fillRect(0, 4.54, 0.065, i % 4 ? 0.19 : 0.45);
          c.restore();
        }
        c.restore();
      }
    }
    for (const o of build.colliders) stain(o.x, o.z, o.r * 1.87, 0.94);
    for (const fire of build.vents) if (fire.kind === 'fire') stain(fire.pos.x, fire.pos.z, 1.87, 0.96);
    for (let i = 0; i < 38; i++)
      stain(rng.range(-12, 12), rng.range(-15, 15), rng.range(0.5, 2.65), rng.range(0.08, 0.36));
    this.paint.needsUpdate = true;
  }
}
