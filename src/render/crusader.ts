import { projectSkylight } from './skylight';
import { getTexLib, trimAtlas, trimReady } from './textures';
import * as T from 'three';
import { loadModel } from './models';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TraitId } from '../data/traits';
import { contact, group, light, metal } from './kit';
import { model } from './forge';
import { fbmField } from './noise';

// Bake the surface properties into the geometry once. All of the independent
// pivots use the same material and can share both the shadow and color shader.
let armor: T.Object3D;
export const suitReady = Promise.all([loadModel('marine'), trimReady]).then(([{ scene }]) => {
  armor = scene.getObjectByName('Pelvis')!;
  const joints: T.Group[] = [];
  armor.traverse((o) => {
    if (o instanceof T.Group) joints.push(o);
  });
  for (const joint of joints) {
    const sections: T.BufferGeometry[] = [];
    for (const o of [...joint.children]) {
      if (!(o instanceof T.Mesh)) continue;
      const m = o.material as T.MeshStandardMaterial;
      const geo = o.geometry as T.BufferGeometry;
      const count = geo.attributes.position.count;
      const c = new T.BufferAttribute(new Float32Array(count * 3), 3);
      const finish = new T.BufferAttribute(new Float32Array(count * 3), 3);
      const tag = m.name === 'Division' ? 1 : m.name === 'Optics' ? 2 : m.name === 'Telemetry' ? 3 : 0;
      for (let i = 0; i < count; i++) {
        c.setXYZ(i, m.color.r, m.color.g, m.color.b);
        finish.setXYZ(i, m.roughness, m.metalness, tag);
      }
      geo.setAttribute('color', c);
      geo.setAttribute('finish', finish);
      sections.push(geo);
      o.removeFromParent();
    }
    if (!sections.length) continue;
    const plate = new T.Mesh(mergeGeometries(sections), base);
    plate.castShadow = plate.receiveShadow = true;
    joint.add(plate);
  }
  if (!joints.length) throw Error('Missing marine joints');
});
const base = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
const wear = new T.DataTexture(
  Uint8Array.from(fbmField(512, 12, 7, 931), (v) => v * 255),
  512,
  512,
  T.RedFormat,
);
wear.wrapS = wear.wrapT = T.RepeatWrapping;
wear.generateMipmaps = true;
wear.magFilter = T.LinearFilter;
wear.minFilter = T.LinearMipmapLinearFilter;
wear.needsUpdate = true;

const coatings = new Map<string, T.MeshStandardMaterial>();
function finishArmor(accent: number, energy: number) {
  const key = accent + '/' + energy;
  const cached = coatings.get(key);
  if (cached) return cached;
  const m = base.clone();
  m.onBeforeCompile = (s) => {
    projectSkylight(s);
    s.uniforms.enamel = { value: new T.Color(accent) };
    s.uniforms.relay = { value: new T.Color(energy) };
    s.uniforms.trimAtlas = { value: trimAtlas };
    s.uniforms.wear = { value: wear };
    s.uniforms.scratch = { value: getTexLib().rust };
    s.uniforms.pitting = { value: getTexLib().oxideNormal };
    const varyings = 'varying vec3 plating, localPoint; varying vec2 trimUv;\n';
    s.vertexShader =
      varyings +
      'attribute vec3 finish;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      plating=finish;
      trimUv=uv;
      localPoint=position;
    `,
      );
    s.fragmentShader =
      varyings +
      'uniform sampler2D wear,scratch,pitting,trimAtlas; uniform vec3 enamel, relay;\n' +
      s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec2 st=localPoint.xy+vec2(.73,.38)*localPoint.z;
        float g=texture2D(wear,st*3.).r;
        float noise=texture2D(wear,st*.83).r;
        float lines=texture2D(wear,vec2(st.x*.68,st.y*19.+st.x*5.)).r;
        vec2 patchUv=st*1.14;
        vec3 rust=texture2D(scratch,patchUv).rgb;
        float flake=smoothstep(.042,.32,rust.g);
        float nick=smoothstep(.53,.71,.46*g+.36*lines+.18*flake);
        nick+=smoothstep(.38,.57,rust.g)*.55;
        // Soft seals flex and collect grime. Only the hard plates chip
        // through to bare metal. Leave the inset optics polished.
        float seal=smoothstep(.55,.65,plating.x);
        float glass=step(1.5,plating.z);
        float hard=1.-max(seal,glass);
        nick=min(1.,nick)*hard;
        vec3 coat=abs(plating.z-1.)<.1?enamel:diffuseColor.rgb;
        float dirt=smoothstep(.07,.53,noise+.12*g);
        diffuseColor.rgb=mix(coat*mix(.36,1.12,dirt)*(.64+.32*g+.32*flake),vec3(.39,.376,.355),nick*.72);
        diffuseColor.rgb=mix(diffuseColor.rgb,coat*(.68+.72*lines),seal);
        diffuseColor.rgb=mix(diffuseColor.rgb,coat,glass);
        vec3 relief=texture2D(trimAtlas,trimUv).rgb;
        diffuseColor.rgb*=relief.b*1.25;
        if(abs(plating.z-2.)<.1) totalEmissiveRadiance+=vec3(4.,.55,.055);
        if(abs(plating.z-3.)<.1) totalEmissiveRadiance+=relay*3.;
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(plating.x+hard*((g-.49)*.33+.14*(1.-dirt)-.12*flake)+.19*lines*seal,.18,.84);
      `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        metalnessFactor=mix(plating.y*(1.-.86*seal),.85,nick);
      `,
        );
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `
        #include <normal_fragment_maps>
        vec2 roughEdge=texture2D(pitting,patchUv).rg*2.-1.;
        vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
        vec2 du=dFdx(trimUv), dv=dFdy(trimUv);
        vec3 t=dx*dv.y-dy*du.y, b=dy*du.x-dx*dv.x;
        float scale=sign(du.x*dv.y-du.y*dv.x)*inversesqrt(max(1.e-14,max(dot(t,t),dot(b,b))));
        vec2 bevel=(relief.rg-.502)*1.78;
        normal+=(t*bevel.x+b*bevel.y)*scale;
        // Pits are projected in plate space. Rotate their slope with the
        // joint even on the reverse of a plate where trim UVs collapse.
        du=dFdx(patchUv); dv=dFdy(patchUv);
        t=dx*dv.y-dy*du.y; b=dy*du.x-dx*dv.x;
        scale=sign(du.x*dv.y-du.y*dv.x)*inversesqrt(max(1.e-14,max(dot(t,t),dot(b,b))));
        normal=normalize(normal+(t*roughEdge.x+b*roughEdge.y)*scale*(.29*hard+.05*seal));
    `,
    );
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
        float fresnel=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
        outgoingLight+=vec3(.118,.192,.237)*fresnel*(.46+.56*normal.y);
        #include <opaque_fragment>
    `,
    );
  };
  coatings.set(key, m);
  return m;
}

export interface Pose {
  moving: boolean;
  recoil: number;
  windup: number;
  dt: number;
  sprint: number;
}

// Keep the transparent Power program resident after the loading pass.
// Charge opacity is mutable, so only reuse a material after its suit exits.
const powerCells = new Map<number, T.MeshBasicMaterial>();

export function buildPlayer(relicColor: number, trait?: TraitId, accent = 0x456880) {
  const root = new T.Group();
  const body = armor.clone();
  const suit = finishArmor(accent, relicColor);
  body.traverse((o) => {
    if (o instanceof T.Mesh) o.material = suit;
  });
  root.add(body);
  const at = (name: string) => body.getObjectByName(name)!;
  const spine = at('Cuirass'),
    helm = at('Helm');
  const relicMat =
    powerCells.get(relicColor) ??
    new T.MeshBasicMaterial({ color: new T.Color(relicColor).multiplyScalar(5), transparent: true });
  powerCells.delete(relicColor);
  relicMat.opacity = 0.27;
  let released = false;
  const paint = { Enamel: metal(accent, 0.42, 0.55), Plasma: light(relicColor, 2.1), Power: relicMat };
  const pack = model('Reactor', paint);
  pack.position.set(0, 0.34, -0.277);
  spine.add(pack);
  const emitter = group(spine);
  // Pitch the guns on their trunnions. Tilting the whole mount around
  // the waist drove the barrels into the helmet during a sprint.
  emitter.position.y = 0.798;
  const limbs = [-1, 1].map((side) => {
    const tag = side < 0 ? 'L' : 'R';
    if (side < 0 || trait === 'twinbarrel') {
      const pod = model('Projector', paint);
      pod.position.set(side * 0.389, 0, -0.063);
      pod.scale.setScalar(0.796);
      emitter.add(pod);
    }
    const boot = at('Boot' + tag);
    const pos = (boot.children[0] as T.Mesh).geometry.attributes.position;
    const sole = [];
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < -0.1019) sole.push(new T.Vector3().fromBufferAttribute(pos, i));
    }
    return {
      side,
      arm: at('Arm' + tag),
      fist: at('Fist' + tag),
      guard: at('Guard' + tag),
      thigh: at('Thigh' + tag),
      shank: at('Shank' + tag),
      boot,
      sole,
    };
  });
  contact(root, 2.39);
  const ankle = new T.Matrix4();
  let gait = 0,
    phase = 0,
    time = 0;
  function pose({ moving, dt, sprint, recoil, windup }: Pose) {
    gait = T.MathUtils.damp(gait, moving ? 1 : 0, 13, dt);
    time += dt;
    phase += dt * 10.44 * Math.sqrt(sprint) * gait;
    // Blend into the planted brace as movement settles. Stacking a full
    // crouch on the running pose folds the forearms into the pauldrons.
    const breath = Math.sin(time * 2.7) * (1 - gait),
      brace = Math.min(1, windup * 5) * (1 - gait);
    const stride = Math.sin(phase) * gait;
    body.rotation.y = stride * 0.162;
    spine.position.y = 0.09 + 0.008 * breath;
    spine.rotation.set(
      0.061 + 0.246 * gait + 0.012 * breath - 0.56 * recoil + 0.17 * brace,
      -0.36 * stride,
      0.045 * stride,
    );
    helm.rotation.set(
      -0.018 - 0.184 * gait + 0.26 * recoil,
      0.141 * stride - 0.09 * Math.sin(time * 0.967),
      -0.032 * stride,
    );
    emitter.position.z = -0.66 * recoil;
    emitter.rotation.x = -0.051 - 0.13 * gait;
    let reach = 0;
    for (const limb of limbs) {
      const { side, arm, fist, guard, thigh, shank, boot } = limb;
      const swing = side * stride;
      const lift = Math.max(0, side * Math.cos(phase)) * gait;
      guard.rotation.z = side * (0.04 + gait * 0.04 - 0.02 * breath);
      arm.rotation.set(
        0.161 + 0.46 * swing + 0.139 * gait + 0.04 * breath,
        side * 0.075,
        side * (0.124 + 0.023 * breath + 0.155 * brace + 0.075 * gait + 0.14 * Math.max(0, swing)),
      );
      fist.rotation.set(-0.614 - 0.54 * gait - 0.1 * swing - 0.22 * brace, side * 0.17, -side * 0.104);
      thigh.rotation.set(
        -0.116 - 0.52 * swing - 0.53 * lift + 0.094 * side * (1 - gait) - 0.19 * brace,
        0,
        side * (0.098 - 0.069 * gait),
      );
      shank.rotation.x = 0.212 + 0.94 * lift + 0.42 * brace;
      boot.rotation.set(-thigh.rotation.x - shank.rotation.x + 0.46 * lift, side * 0.21, -thigh.rotation.z);
      // Ground the supporting foot using the actual rolled sole. Both
      // world yaw and the pelvis swivel leave the vertical axis intact.
      thigh.updateMatrix();
      shank.updateMatrix();
      boot.updateMatrix();
      const m = ankle.multiplyMatrices(thigh.matrix, shank.matrix).multiply(boot.matrix).elements;
      for (const p of limb.sole) {
        reach = Math.max(reach, -(m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13]));
      }
    }
    body.position.y = reach + 0.003;
  }
  pose({ moving: false, dt: 0, sprint: 1, recoil: 0, windup: 0 });
  return {
    root,
    relicMat,
    pose,
    launchPoint(side: number, out: T.Vector3) {
      // Centers of the two recessed vents in build_forge.py, in glTF axes.
      return pack.localToWorld(out.set(side * 0.188, 0.309, -0.042));
    },
    dispose() {
      if (released) return;
      released = true;
      root.removeFromParent();
      if (powerCells.has(relicColor)) relicMat.dispose();
      else powerCells.set(relicColor, relicMat);
    },
  };
}
