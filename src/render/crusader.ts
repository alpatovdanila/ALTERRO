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
        vec3 coat=abs(plating.z-1.)<.1?enamel:diffuseColor.rgb;
        float dirt=smoothstep(.07,.53,noise+.12*g);
        diffuseColor.rgb=mix(coat*mix(.36,1.12,dirt)*(.64+.32*g+.32*flake),vec3(.39,.376,.355),nick*.72);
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
        roughnessFactor=clamp(plating.x+(g-.49)*.33+.14*(1.-dirt)-.12*flake,.225,.84);
      `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        metalnessFactor=mix(plating.y,.85,min(1.,nick));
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
        normal=normalize(normal+(t*bevel.x+b*bevel.y)*scale+vec3(roughEdge,.0)*.16);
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
  const relicMat = new T.MeshBasicMaterial({
    color: new T.Color(relicColor).multiplyScalar(5),
    transparent: true,
    opacity: 0.27,
  });
  const paint = { Enamel: metal(accent, 0.42, 0.55), Plasma: light(relicColor, 2.1), Power: relicMat };
  const pack = model('Reactor', paint);
  pack.position.set(0, 0.34, -0.277);
  spine.add(pack);
  const emitter = group(spine);
  const limbs = [-1, 1].map((side) => {
    const tag = side < 0 ? 'L' : 'R';
    if (side < 0 || trait === 'twinbarrel') {
      const pod = model('Projector', paint);
      pod.position.set(side * 0.343, 0.742, -0.063);
      pod.scale.setScalar(0.796);
      emitter.add(pod);
    }
    return {
      side,
      arm: at('Arm' + tag),
      fist: at('Fist' + tag),
      guard: at('Guard' + tag),
      thigh: at('Thigh' + tag),
      shank: at('Shank' + tag),
      boot: at('Boot' + tag),
    };
  });
  contact(root, 2.39);
  let gait = 0,
    phase = 0,
    time = 0;
  function pose({ moving, dt, sprint, recoil, windup }: Pose) {
    gait = T.MathUtils.damp(gait, moving ? 1 : 0, 13, dt);
    time += dt;
    phase += dt * 10.44 * Math.sqrt(sprint) * gait;
    const breath = Math.sin(time * 2.7) * (1 - gait),
      brace = Math.min(1, windup * 5);
    const stride = Math.sin(phase) * gait;
    body.position.y = 0.877 - gait * (0.047 + 0.038 * Math.cos(phase * 2)) - 0.041 * brace;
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
    emitter.rotation.x = -0.051 - 0.19 * gait;
    for (const limb of limbs) {
      const { side, arm, fist, guard, thigh, shank, boot } = limb;
      const swing = side * stride;
      const lift = Math.max(0, side * Math.cos(phase)) * gait;
      guard.rotation.z = side * (0.04 + gait * 0.04 - 0.02 * breath);
      arm.rotation.set(
        0.161 + 0.46 * swing + 0.139 * gait + 0.04 * breath,
        side * 0.075,
        side * (0.124 + 0.023 * breath + 0.213 * brace),
      );
      fist.rotation.set(-0.614 - 0.57 * gait - 0.172 * swing - 0.39 * brace, side * 0.23, -side * 0.132);
      thigh.rotation.set(
        -0.116 - 0.52 * swing - 0.53 * lift + 0.094 * side * (1 - gait),
        0,
        side * (0.098 - 0.069 * gait),
      );
      shank.rotation.x = 0.212 + 0.94 * lift + 0.24 * brace;
      boot.rotation.set(-thigh.rotation.x - shank.rotation.x + 0.46 * lift, side * 0.21, -thigh.rotation.z);
    }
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
      root.removeFromParent();
      relicMat.dispose();
    },
  };
}
