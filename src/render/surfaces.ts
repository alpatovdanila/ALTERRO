import { projectSkylight } from './skylight';
import * as T from 'three';
import { Rng } from '../core/rng';
import type { RoomBuild, ZoneDef } from './zones';
import { getTexLib } from './textures';

// A single room-sized paint mask. Unlike a floating decal it receives
// the floor's normal map, occlusion, lighting, shadows and weathering.
export class Surfaces {
  // One mask per prewarmed layout. Swapping the live sampler avoids repainting
  // and uploading a full deck on a room transition or checkpoint retry.
  private masks = new Map<number, T.CanvasTexture>();
  private paint = { value: null as T.CanvasTexture | null };
  private tile = { value: 0 };
  private outside = { value: 0 };

  bind(material: T.MeshStandardMaterial) {
    const lib = getTexLib();
    material.onBeforeCompile = (shader) => {
      projectSkylight(shader);
      Object.assign(shader.uniforms, {
        paint: this.paint,
        grit: { value: lib.grit.map },
        gritNormal: { value: lib.grit.normalMap },
        gritFinish: { value: lib.grit.roughnessMap },
        oxide: { value: lib.rust },
        wornSteel: { value: lib.steel.map },
        steelFinish: { value: lib.steel.roughnessMap },
        steelNormal: { value: lib.steel.normalMap },
        outside: this.outside,
        tile: this.tile,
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
        uniform sampler2D paint, grit, gritNormal, gritFinish, oxide, wornSteel, steelFinish, steelNormal;
        uniform float outside,tile;
      ` +
        shader.fragmentShader
          .replace(
            '#include <map_fragment>',
            `
          #include <map_fragment>
          vec2 coords = worldXZ*vec2(1./24.,-1./30.)+.5;
          vec4 ink=texture2D(paint,coords);
          ink.a*=1.-step(.5,max(abs(coords.x-.5),abs(coords.y-.5)));

          // Project wear independently of the plate layout. Avoid phase
          // locking the dirt to either the deck seams or the soil outside.
          vec2 gritUV=mat2(.84,-.54,.54,.84)*worldXZ*.193;
          vec2 plateUV=worldXZ*vec2(.107,-.107)+vec2(.31,.14);
          vec3 gritColor=texture2D(grit,gritUV).rgb;
          vec2 relief=texture2D(gritNormal,gritUV).rg*2.-1.;
          vec3 pitting=texture2D(oxide,worldXZ*.087+relief*.019).rgb;
          float cloud=texture2D(grit,worldXZ*.037+relief*.017).r;
          float wet=1.-smoothstep(.085,.146,cloud+gritColor.g*.16);
          float scour=smoothstep(.063,.31,gritColor.r);
          float chips=smoothstep(.12,.33,pitting.g);
          float sediment=smoothstep(.21,.36,cloud+scour*.062);
          // Feet and trolley wheels polish the traffic lane. Dirt pockets in
          // the cabins survive along the walls and in isolated damp patches.
          float traffic=1.-smoothstep(.85,5.2,abs(worldXZ.x+.78*sin(.49*worldXZ.y)));
          float deposit=texture2D(grit,worldXZ.yx*.018+vec2(.416,.2)).g;
          float clean=tile*clamp(.24+.27*traffic+.48*smoothstep(.058,.225,deposit),.18,.89);
          wet*=1.-.77*clean;
          chips=mix(chips,.42,clean);
          sediment*=1.-clean;
          scour=mix(scour,.42,clean*.73);
          float shadow=1.-.56*smoothstep(.64,1.08,max(abs(worldXZ.x)/12.,abs(worldXZ.y)/15.));
          vec2 slope;
          float polish;
          if(outside>.5){
            vec3 soil=diffuseColor.rgb;
            float ash=dot(soil,vec3(.29,.62,.09));
            vec2 gritAR=texture2D(gritFinish,gritUV).rg;
            diffuseColor.rgb=mix(vec3(ash)*vec3(.89,1.,1.09),soil,.41);
            diffuseColor.rgb*=mix(.51,1.49,scour)*(.68+.74*sediment+.19*chips)*gritAR.r;
            polish=gritAR.g;
            slope=relief*.44;
          }else{
            vec3 scab=texture2D(wornSteel,plateUV).rgb;
            float steel=dot(scab,vec3(.36,.58,.06));
            vec2 steelAR=texture2D(steelFinish,plateUV).rg;
            vec3 base=diffuseColor.rgb*vec3(.91,.995,1.06);
            base=mix(base,vec3(dot(base,vec3(.25,.65,.1)))*vec3(.87,.935,.96),clean*.81);
            base*=clamp((.36+6.9*steel)*(.53+.81*scour)*steelAR.r,.19,2.4);
            vec3 rust=base*vec3(1.38,.83,.57);
            base=mix(base,rust,sediment*(1.-chips)*.91);
            diffuseColor.rgb=base*(.81+.24*chips+.21*scour);
            slope=(1.-.51*clean)*(texture2D(steelNormal,plateUV).rg*2.-1.)*1.86+relief*(.35+.76*sediment);
            polish=steelAR.g;
          }
          // Painted lines wear away along broken metal and aggregate.
          float paintValue=dot(ink.rgb,vec3(.33));
          float legibility=mix(.96,.43+.57*scour,smoothstep(.01,.13,paintValue));
          diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb*(.34+.57*scour),ink.a*legibility);
          diffuseColor.rgb*=shadow*(1.-.36*wet);
        `,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `
          #include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor*.55+polish*.35+.089+outside*.086+.127*clean+.12*sediment-.095*chips,.31,.93);
          roughnessFactor=mix(roughnessFactor,.206+.092*scour,(.88-.23*outside)*wet);
        `,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
          #include <normal_fragment_maps>
          vec3 up=mat3(viewMatrix)*vec3(0.,1.,0.);
          vec3 grainNormal=mat3(viewMatrix)*vec3(slope.x,0.,-slope.y);
          normal=normalize(mix(normal+grainNormal,up,wet*.77));
        `,
          );
    };
  }
  stamp(room: number, zone: ZoneDef, build: RoomBuild, key: number) {
    this.outside.value = zone.outdoor ? 1 : 0;
    this.tile.value = zone.floorTex === 'tile' ? 1 : 0;
    const saved = this.masks.get(key);
    if (saved) {
      this.paint.value = saved;
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 1152;
    canvas.height = 1440;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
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
      const color = '#' + new T.Color(zone.lamp).lerp(new T.Color(0xaf9671), 0.72).getHexString() + '8c';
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
    // The impact tore fixtures along the ship's axis. The leading edge cuts
    // through the paint, leaving a scuff with bright exposed-metal catches.
    for (const o of build.colliders) {
      stain(o.x, o.z, o.r * 1.87, 0.94);
      if (o.r < 0.52 || rng.next() < 0.31) continue;
      c.save();
      c.translate(o.x, o.z);
      c.rotate(rng.range(-0.39, 0.42));
      const length = rng.range(0.45, 2.4) + o.r;
      for (let j = 0; j < 20; j++) {
        const dx = rng.pick([-1, 1]) * rng.range(0.32, 0.75) * o.r;
        c.fillStyle = j % 4 ? '#13101374' : '#93836e42';
        c.fillRect(dx, rng.range(-0.2, 0.23), rng.range(0.011, 0.063), rng.range(0.36, length));
      }
      c.restore();
    }
    if (!zone.outdoor) {
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 34; i++)
          stain(sign * rng.range(10.43, 12), rng.range(-15, 15), rng.range(0.8, 2.17), rng.range(0.27, 0.75));
        for (let i = 0; i < 18; i++) stain(rng.range(-12, 12), sign * 14.77, rng.range(0.6, 2.35), 0.63);
      }
    }
    for (const fire of build.vents) if (fire.kind === 'fire') stain(fire.pos.x, fire.pos.z, 1.87, 0.96);
    for (let i = 0; i < 38; i++)
      stain(rng.range(-12, 12), rng.range(-15, 15), rng.range(0.5, 2.65), rng.range(0.08, 0.36));
    const mask = new T.CanvasTexture(canvas);
    mask.colorSpace = T.SRGBColorSpace;
    mask.anisotropy = 4;
    this.masks.set(key, mask);
    this.paint.value = mask;
  }
}
