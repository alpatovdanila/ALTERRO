import { onLanguage } from '../i18n';
import { stencilHold } from './freight';
import { projectSkylight } from './skylight';
import * as T from 'three';
import { Rng } from '../core/rng';
import type { RoomBuild, ZoneDef } from './zones';
import { getTexLib } from './textures';
import { paintTraces } from './traces';
import { grainSource } from './grain';
import { streetSurface } from './street';
import { bearingPlot, channels, hotDeck, plottingDeck } from './systems';
import { instrumentClock } from './instruments';

const period = [0, 5.1, 6.8, 5.4, 4.6, 5.6, 4.8, 4.1, 4.6, 5.25, 4.8, 4.6, 6.22, 5.1, 4.84, 5.8];
const wear = [0, 1, 1, 1, 0.79, 0.96, 0.29, 0.34, 0.43, 0.89, 0.97, 0.47, 0.72, 0.08, 0.61, 0.98];

// Each material cell has a wrapped gutter. Explicit gradients keep
// anisotropic sampling continuous across the repeating coordinates.
const finishSource =
  grainSource +
  `
  uniform vec4 lining;
  uniform sampler2D finishColor,finishRelief;
  void sampleFinish(vec2 p,bool wall,out vec3 tint,out vec3 detail) {
    vec2 span=vec2(480.,wall?224.:480.);
    vec2 dims=vec2(textureSize(finishColor,0));
    vec2 origin=lining.xy+vec2(16.,wall?528.:16.);
    vec2 st=(origin+fract(p)*span)/dims;
    st.y=1.-st.y;
    vec2 scale=span*vec2(1.,-1.)/dims;
    vec2 dx=dFdx(p)*scale,dy=dFdy(p)*scale;
    tint=textureGrad(finishColor,st,dx,dy).rgb;
    detail=textureGrad(finishRelief,st,dx,dy).rgb;
    detail.rg=detail.rg*2.-1.;
  }
`;

// A single room-sized paint mask. Unlike a floating decal it receives
// the floor's normal map, occlusion, lighting, shadows and weathering.
export class Surfaces {
  // One mask per prewarmed layout. Swapping the live sampler avoids repainting
  // and uploading a full deck on a room transition or checkpoint retry.
  private masks = new Map<number, { color: T.CanvasTexture; response: T.DataTexture }>();
  private paint = { value: null as T.CanvasTexture | null };
  private response = { value: null as T.DataTexture | null };
  private labels = new Map<number, () => void>();
  private pixelsPerUnit = 48;
  private current?: { room: number; zone: ZoneDef; build: RoomBuild; key: number };
  private tile = { value: 0 };
  private outside = { value: 0 };
  private lining = { value: new T.Vector4() };
  private theme = { value: 0 };
  private returns = { value: channels(0) };

  constructor() {
    // Keep one listener for the lifetime of the stage. Old label closures
    // must not retain canvases after the player changes texture quality.
    onLanguage(() => {
      for (const refresh of this.labels.values()) refresh();
    });
  }

  setLite(lite: boolean) {
    const density = lite ? 24 : 48;
    if (this.pixelsPerUnit === density) return;
    this.pixelsPerUnit = density;
    for (const mask of this.masks.values()) {
      mask.color.dispose();
      mask.response.dispose();
    }
    this.masks.clear();
    this.labels.clear();
    // Only the current room needs repainting now. Subsequent layouts are
    // cached on first entry after a manual switch, including on retries.
    if (this.current) {
      const { room, zone, build, key } = this.current;
      this.stamp(room, zone, build, key);
    }
  }

  private finishMaps() {
    const lib = getTexLib();
    return {
      lining: this.lining,
      finishColor: { value: lib.finishes },
      finishRelief: { value: lib.relief },
      microstructure: { value: lib.microstructure },
      theme: this.theme,
    };
  }

  bindWall(material: T.MeshStandardMaterial) {
    material.color.setHex(0xffffff);
    material.roughness = 1;
    material.onBeforeCompile = (s) => {
      projectSkylight(s);
      Object.assign(s.uniforms, this.finishMaps());
      s.vertexShader =
        'varying vec3 bulkhead;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n bulkhead=(modelMatrix*vec4(position,1.)).xyz;',
        );
      s.fragmentShader =
        'varying vec3 bulkhead; uniform float theme;\n' +
        finishSource +
        s.fragmentShader
          .replace(
            '#include <map_fragment>',
            `
          bool side=abs(bulkhead.x)>11.9&&abs(bulkhead.z)<14.99;
          vec2 uvWall=vec2((side?bulkhead.z:bulkhead.x)/4.92,clamp(bulkhead.y/2.2,.005,.995));
          vec3 tone, finish;
          sampleFinish(uvWall,true,tone,finish);
          vec2 metric=vec2(side?bulkhead.z:bulkhead.x,bulkhead.y);
          float kind=theme==6.?(bulkhead.y<.78?2.:3.):theme==7.||theme==8.||theme==13.?6.:1.;
          vec3 grain=grainAt(kind,metric);
          tone*=max(.35,1.+grain.b*(kind==2.?1.28:.67));
          finish.rg+=grain.rg*.72;
          finish.b-=grain.b*.27;
          vec3 under=texture2D(map,vMapUv).rgb;
          float wear=dot(under,vec3(.3,.56,.14));
          diffuseColor.rgb=tone*mix(1.,.61+.84*wear,lining.w);
          // Vertical runoff collects under fittings and dries in a line at
          // the kick plate. The drips taper before the mineral tide mark.
          float streak=texture2D(map,uvWall*vec2(4.5,.34)).r;
          float damp=(1.-smoothstep(.06,.27,streak))*(.36+.64*lining.w);
          float line=abs(bulkhead.y-.28-.18*streak);
          float scale=1.-smoothstep(.011,.052,line);
          diffuseColor.rgb*=1.-damp*.38;
          diffuseColor.rgb+=scale*vec3(.057,.041,.027);
          finish.b=clamp(finish.b-.18*damp+.17*scale,.24,.98);
          diffuseColor.rgb*=.72+.35*smoothstep(.04,1.64,bulkhead.y);
        `,
          )
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=finish.b;')
          .replace(
            '#include <normal_fragment_maps>',
            `
          #include <normal_fragment_maps>
          vec3 face=side?vec3(0.,finish.g,finish.r):vec3(finish.r,finish.g,0.);
          normal=normalize(normal+mat3(viewMatrix)*face*.81);
        `,
          );
    };
  }

  bind(material: T.MeshStandardMaterial) {
    const lib = getTexLib();
    material.onBeforeCompile = (shader) => {
      projectSkylight(shader);
      Object.assign(shader.uniforms, {
        ...this.finishMaps(),
        paint: this.paint,
        workClock: instrumentClock,
        returnRuns: this.returns,
        response: this.response,
        grit: { value: lib.grit.map },
        gritNormal: { value: lib.grit.normalMap },
        gritFinish: { value: lib.grit.roughnessMap },
        oxide: { value: lib.rust },

        outside: this.outside,
        tile: this.tile,
      });
      shader.vertexShader =
        'varying vec2 worldXZ, surfaceXZ;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
            #include <begin_vertex>
            worldXZ=(modelMatrix*vec4(position,1.)).xz;
            #ifdef USE_COLOR
              surfaceXZ=(uv-.5)*vec2(72.,-84.);
            #else
              surfaceXZ=worldXZ;
            #endif
          `,
        );
      shader.fragmentShader =
        `
        varying vec2 worldXZ, surfaceXZ;
        uniform sampler2D paint, response, grit, gritNormal, gritFinish, oxide;
        ${finishSource}
        uniform float theme;
        uniform float outside,tile,workClock;
        uniform vec4 returnRuns[3];
        ${bearingPlot}
        ${streetSurface}
      ` +
        shader.fragmentShader
          .replace(
            '#include <map_fragment>',
            `
          #include <map_fragment>
          if(theme==9.){
            for(int i=0;i<3;i++){
              vec4 run=returnRuns[i];
              vec2 p=worldXZ-run.xy;
              float span=length(run.zw);
              if(abs(dot(p,run.zw))<span*span && abs(dot(p,vec2(-run.w,run.z)))<span*.46) discard;
            }
          }
          if(theme==10. && (length(vec2(abs(worldXZ.x)-3.82,worldXZ.y-2.78))<1.92 ||
               length(worldXZ-vec2(0.,-7.3))<1.92)) discard;
          vec2 coords = worldXZ*vec2(1./24.,-1./30.)+.5;
          vec4 ink=texture2D(paint,coords);
          ink.a*=1.-step(.5,max(abs(coords.x-.5),abs(coords.y-.5)));

          // Project wear independently of the plate layout. Avoid phase
          // locking the dirt to either the deck seams or the soil outside.
          vec2 gritUV=mat2(.84,-.54,.54,.84)*surfaceXZ*.193;
          vec3 coating,profile;
          vec2 origin = vec2(.5);
          // Keep the main traffic lane between parallel slotted drains.
          if(theme==4. || theme==8. || theme==9.) origin.x=.25;
          if(theme==3. || theme==5. || theme==10.) origin.y=.25;
          sampleFinish(surfaceXZ/lining.z+origin,false,coating,profile);
          float kind=outside>.5?5.:theme==6.?(abs(worldXZ.x)<1.72?3.:2.):
                     theme==7.||theme==8.||theme==13.?6.:theme==11.||theme==12.?0.:1.;
          vec3 grain=grainAt(kind,surfaceXZ);
          vec3 gritColor=texture2D(grit,gritUV).rgb;
          vec2 relief=texture2D(gritNormal,gritUV).rg*2.-1.;
          vec3 pitting=texture2D(oxide,surfaceXZ*.087+relief*.019).rgb;
          float cloud=texture2D(grit,surfaceXZ*.037+relief*.017).r;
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
            diffuseColor.rgb*=mix(vec3(1.),coating*3.1,theme==1.?.32:.56);
            polish=gritAR.g;
            slope=relief*.44+profile.rg*.58;
            // Blackened soil just inside the drop. Leave a broad intact
            // strip on the way to the airlock.
            float bridge=step(worldXZ.y,-11.)*(1.-smoothstep(1.6,2.4,abs(worldXZ.x)));
            float rim=min(12.-abs(worldXZ.x),15.-abs(worldXZ.y));
            if(theme==1.){
              float grime=clamp(.24*sediment+.27*chips+.49*scour,0.,1.);
              street(worldXZ,grime,wet,diffuseColor.rgb,slope,polish);
              slope+=relief*.115;
              wet*=.35;
              rim=15.-abs(worldXZ.y);
            }
            float ashBand=(1.-bridge)*(1.-smoothstep(.0,.68,rim+.21*(scour-.5)));
            diffuseColor.rgb*=1.-ashBand*.58;
            totalEmissiveRadiance+=vec3(.118,.028,.004)*ashBand*scour;

          }else{
            float weathering=lining.w;
            wet*=weathering;
            float abrasion=clamp(scour*.57+.45*chips,.0,1.);
            float variation=clamp(dot(diffuseColor.rgb,vec3(.33))*3.5,.0,1.);
            vec3 scrub=mix(vec3(.50,.45,.4),vec3(1.37),abrasion);
            vec3 base=coating*mix(vec3(1.),scrub*(.94+.28*variation),weathering);
            if(theme==13.) base*=.57;
            if(theme==8.) {base*=.84;profile.b=max(profile.b,.53);}
            base=mix(base,base*vec3(1.34,.78,.45),weathering*sediment*(1.-chips)*.67);
            if(theme==6.){
              // A woven runner between the bunks, with braided brass borders.
              float distanceToEdge=1.72-abs(worldXZ.x);
              float cloth=smoothstep(.0,.018,distanceToEdge);
              float cord=abs(distanceToEdge-.15);
              float stitch=step(cord,.042)+step(abs(cord-.095),.014);
              vec3 weave=mix(vec3(.117,.024,.021),vec3(.51,.28,.085),clamp(stitch,0.,1.));
              float weavePattern=sin(worldXZ.y*6.)*cos(worldXZ.x*6.);
              weave*=.77+.47*scour+.095*weavePattern;
              base=mix(base,weave,cloth);
              profile=mix(profile,vec3(relief*.17,.94),cloth);
            }
            diffuseColor.rgb=base;
            slope=profile.rg*.92+relief*(.065+.36*weathering);
            polish=profile.b;
          }
          // Flat inset for the large muster stencil where the raised grates
          // would otherwise cut through it. Keep the substrate's fine grain.
          if(theme==4. || theme==8. || theme==9. || theme==10. || theme==15.){
            vec2 q=abs(worldXZ-vec2(0.,8.))-vec2(2.07,1.63);
            float edge=max(max(q.x,q.y),(q.x+q.y+.21)*.707);
            float plate=1.-smoothstep(-.02,.016,edge);
            float trim=1.-smoothstep(.026,.052,abs(edge+.096));
            vec3 alloy=theme==8.?vec3(.31,.235,.159):theme==4.?vec3(.204,.191,.15):vec3(.104,.086,.073);
            alloy*=.66+.66*scour+.17*chips;
            diffuseColor.rgb=mix(diffuseColor.rgb,alloy*mix(1.,.24,trim),plate);
            slope=mix(slope,relief*.19,plate);
            polish=mix(polish,.56,plate);
          }
          // Painted lines wear away along broken metal and aggregate.
          float paintValue=dot(ink.rgb,vec3(.33));
          float legibility=mix(.96,.43+.57*scour,smoothstep(.01,.13,paintValue));
          float bright=theme==13.?1.:0.;
          vec3 marks=ink.rgb*(.46+.47*scour);
          diffuseColor.rgb=mix(diffuseColor.rgb,marks,ink.a*mix(legibility,1.,bright));
          float trace=texture2D(response,coords).r-.502;
          trace*=1.-step(.5,max(abs(coords.x-.5),abs(coords.y-.5)));
          float liquid=smoothstep(.04,.44,trace);
          float split=smoothstep(.03,.38,-trace);
          wet=max(wet,liquid)*(1.-split);
          // Thin films on oil shift hue at grazing angles. A crack scatters
          // the highlight while standing water smooths out the base normal.
          if(theme==1. || theme==2. || theme==4. || theme==9. || theme==10.) {
            vec3 sheen=.5+.5*cos(vec3(.2,2.3,4.4)+14.*cloud+6.*gritColor.g+9.*normalize(vViewPosition).z);
            diffuseColor.rgb+=liquid*sheen*vec3(.022,.016,.034);
          }
          diffuseColor.rgb*=1.-.49*split;
          slope+=relief*split*.72;
          // Keep the detail pitch independent of the plate dimensions and
          // the paint mask. Even painted markings retain the grain beneath.
          float amplitude=kind==2.?1.31:kind==6.?.87:.69;
          diffuseColor.rgb*=max(.31,1.+amplitude*grain.b*(1.-.75*liquid));
          slope+=grain.rg*(kind==5.?.42:kind==3.?.52:.74);
          polish-=grain.b*.34;
            ${plottingDeck}
            ${hotDeck}
          diffuseColor.rgb*=shadow*(1.-.36*wet);
        `,
          )
          .replace(
            '#include <color_fragment>',
            `
            #ifdef USE_COLOR
              // Only the outdoor skirt has vertex data. Broken ribs and
              // pockets of clinker occlude the hot material below the shelf.
              float fire=vColor.r*(.19+scour*.58+.33*chips);
              float ember=vColor.b*smoothstep(.03,.24,gritColor.g+.13*relief.x);
              diffuseColor.rgb*=vColor.g;
              wet*=1.-vColor.b;
              totalEmissiveRadiance+=fire*vec3(.87,.098,.008)+
                  ember*fire*vec3(2.45,.49,.032);
            #endif
          `,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `
          #include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor*.55+polish*.35+.089+outside*.086+.127*clean+.12*sediment-.095*chips,.31,.93);
          if(theme==1.)roughnessFactor=clamp(polish,.32,.94);
          if(outside<.5)roughnessFactor=clamp(polish+.13*lining.w*(roughnessFactor-.4),.28,.96);
          roughnessFactor=mix(roughnessFactor,.206+.092*scour,(.88-.23*outside)*wet);
          roughnessFactor=mix(mix(roughnessFactor,.115+.09*scour,liquid),.94,split);
        `,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
          #include <normal_fragment_maps>
          vec3 up=mat3(viewMatrix)*vec3(0.,1.,0.);
          vec3 grainNormal=mat3(viewMatrix)*vec3(slope.x,0.,slope.y);
          vec3 micro=mix(up,normal,theme==1.?.076:outside>.5?1.:.09*lining.w);
          normal=normalize(mix(micro+grainNormal,up,wet*.77));
        `,
          );
    };
  }
  stamp(room: number, zone: ZoneDef, build: RoomBuild, key: number) {
    // The game appends loose cover to its own collider list after stamping.
    this.current = { room, zone, build: { ...build, colliders: build.colliders.slice() }, key };
    this.theme.value = room;
    if (room === 9) this.returns.value = channels(build.colliders.find((o) => o.r === 1.25)!.x);
    this.lining.value.set(((room - 1) % 3) * 512, Math.floor((room - 1) / 3) * 768, period[room], wear[room]);
    this.outside.value = zone.outdoor ? 1 : 0;
    this.tile.value = zone.floorTex === 'tile' ? 1 : 0;
    const saved = this.masks.get(key);
    if (saved) {
      this.paint.value = saved.color;
      this.response.value = saved.response;
      return;
    }
    const canvas = document.createElement('canvas');
    const scale = this.pixelsPerUnit;
    canvas.width = 24 * scale;
    canvas.height = 30 * scale;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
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
      const lightFloor = [4, 7, 8, 11, 13].includes(room);
      const color = lightFloor
        ? '#2138449d'
        : '#' + new T.Color(zone.lamp).lerp(new T.Color(0xaf9671), 0.72).getHexString() + '8c';
      c.lineWidth = 0.055;
      c.strokeStyle = color;
      c.fillStyle = color;
      for (const sign of [-1, 1]) {
        if (room === 13) {
          // Blue inlaid lines flank the bank of navigation consoles.
          c.fillStyle = '#255173b9';
          c.fillRect(sign * 3.48, -15, sign * 0.138, 30);
          c.fillRect(sign * 3.74, -15, sign * 0.044, 30);
          for (let z = -14; z < 15; z += 1.275) c.fillRect(sign * 3.85, z, sign * 0.28, 0.076);
          c.fillStyle = color;
          continue;
        }
        if (room >= 6 && room <= 8) continue;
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
        c.fillStyle = lightFloor ? '#142938ba' : room === 6 ? '#dfb87b91' : '#c4d2da6e';
        c.font = '900 2.45px Arial';
        c.fillText(code, 0, z);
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
    stencilHold(c, room);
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
    const response = paintTraces(c, room, build, scale);
    const mask = new T.CanvasTexture(canvas);
    // Each cached floor owns one label. Preserve grime underneath when the
    // player switches language without rebuilding the room or its collision.
    if (!zone.outdoor) {
      const y = (room === 11 ? 10.7 : 8.8) + 0.55;
      const left = canvas.width / 2 - 2.125 * scale;
      const top = Math.floor(canvas.height / 2 + scale * (y - 0.5));
      const under = c.getImageData(left, top, 4.25 * scale, 0.75 * scale);
      const refresh = () => {
        c.putImageData(under, left, top);
        c.save();
        c.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
        c.font = 'bold .38px Arial';
        c.textAlign = 'center';
        c.fillStyle = [4, 7, 8, 11, 13].includes(room) ? '#142938ba' : room === 6 ? '#dfb87b91' : '#c4d2da6e';
        c.fillText(zone.name.toUpperCase(), 0, y, 4);
        c.restore();
        mask.needsUpdate = true;
      };
      this.labels.set(key, refresh);
      refresh();
    }
    mask.colorSpace = T.SRGBColorSpace;
    mask.anisotropy = 4;
    this.masks.set(key, { color: mask, response });
    this.paint.value = mask;
    this.response.value = response;
  }
}
