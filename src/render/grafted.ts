import { weather } from './patina';
import { getTexLib } from './textures';
import { projectSkylight } from './skylight';
import { markEnemy } from './enemy-visibility';
import * as T from 'three';
import { loadModel } from './models';
import { FOREMEN, type EnemyDef } from '../data/enemies';
import { buildGlob } from './plasma';
import { contact, halo } from './kit';

export interface AnimRig {
  legL?: T.Object3D;
  legR?: T.Object3D;
  legL2?: T.Object3D;
  legR2?: T.Object3D;
  armL?: T.Object3D;
  armR?: T.Object3D;
  torso?: T.Object3D;
  head?: T.Object3D;
  extra?: T.Object3D;
  charge?: T.Object3D;
}

export interface BuiltMesh {
  root: T.Group;
  flashMats: T.MeshStandardMaterial[];
  eyeMats: T.MeshBasicMaterial[];
  rig: AnimRig;
}

const prototypes = new Map<string, T.Object3D>();
// Blender bakes occlusion into RGB and packs metalness and roughness into
// the alpha byte. Material borders split vertices. A single moving joint
// can carry wet tissue, dull bone, enamel and polished shock coils.
function paintedSkin() {
  const mat = new T.MeshStandardMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    projectSkylight(shader);
    const lib = getTexLib();
    shader.uniforms.pitting = { value: lib.oxideNormal };
    shader.uniforms.pigment = { value: lib.rust };
    shader.uniforms.marble = { value: lib.grit.map };
    const link = 'varying vec3 jointPoint;\n';
    shader.vertexShader =
      link +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n jointPoint=position;',
      );
    shader.fragmentShader =
      link +
      'uniform sampler2D pitting, pigment, marble;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          float finishCode=floor(diffuseColor.a*255.+.5);
          if(finishCode==255.) finishCode=40.;
          diffuseColor.a=1.;
          float metal=floor(finishCode/16.)/15.;
          float finishRough=mod(finishCode,16.)/15.;
          float forged=smoothstep(.08,.31,metal);
          // Tight reflections pick out wet sacs and exposed sinews
          // between the dry, fibrous plates. Keep titanium less pitted.
          float wet=(1.-forged)*(1.-smoothstep(.27,.33,finishRough));
          float polish=smoothstep(.69,.84,metal);
          // Cross two projections where the surface turns edge-on, so
          // scratches do not stretch into stripes along the jaw or tracks.
          vec2 st=(jointPoint.xy+vec2(.63,-.82)*jointPoint.z)*.36;
          vec2 crossUv=(jointPoint.xy-vec2(.63,-.82)*jointPoint.z)*.36;
          vec3 axis=normalize(cross(dFdx(jointPoint),dFdy(jointPoint)));
          float blend=1.-smoothstep(.15,.55,abs(dot(axis,vec3(-.44,.57,.7))));
          vec3 grain=mix(texture2D(pigment,st).rgb,texture2D(pigment,crossUv).rgb,blend);
          vec2 veinUv=vec2(1.37*st.x,.37*st.y)+.027*grain.gb;
          float vein=mix(texture2D(marble,veinUv).g,texture2D(marble,crossUv*.84).g,blend);
          float flake=smoothstep(.19,.34,grain.g+.1*vein);
          float fibre=smoothstep(.06,.26,vein);
          vec3 horn=diffuseColor.rgb*(.51+.65*fibre+.75*grain.g);
          horn=mix(horn,diffuseColor.rgb*(.52+.58*fibre+.28*grain.g),wet);
          vec3 casting=mix(diffuseColor.rgb*(.55+.45*fibre+.92*grain.g),vec3(.39,.364,.326),(.46-.29*polish)*flake);
          diffuseColor.rgb=mix(horn,casting,forged);
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor=clamp(finishRough+.24*(grain.g-.08)+.19*(.6-fibre)-.08*flake,.23,.91);
           roughnessFactor=mix(roughnessFactor,.15+.08*(1.-fibre),wet);
           roughnessFactor=mix(roughnessFactor,.22+.15*grain.g,polish);`,
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mix(metal,.83,forged*flake);')
        .replace(
          '#include <normal_fragment_maps>',
          `
          vec2 slope=texture2D(pitting,st).rg*2.-1.;
          vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
          vec2 du=dFdx(st), dv=dFdy(st);
          vec3 t=dx*dv.y-dy*du.y, b=dy*du.x-dx*dv.x;
          float scale=sign(du.x*dv.y-du.y*dv.x)*inversesqrt(max(1.e-14,max(dot(t,t),dot(b,b))));
          normal=normalize(normal+(t*slope.x+b*slope.y)*scale*(.49+.3*forged-.31*wet-.46*polish));
          `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
          float rim=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
          outgoingLight+=(vec3(.068,.084,.111)+diffuseColor.rgb*.14)*rim*rim*(.52+.48*normal.y);
          #include <opaque_fragment>
          `,
        );
  };
  return mat;
}
const skin = paintedSkin();
const uniform = weather(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.08, roughness: 0.74 }));
const eye = new T.MeshBasicMaterial();
const deadLens = new T.MeshBasicMaterial({ color: 0x30150e });

// A severed joint no longer receives the actor's fading hit flash. Use the
// shared vertex-painted skin until the rig resets.
export function detachSkin(joint: T.Object3D) {
  joint.traverse((part) => {
    if (part instanceof T.Sprite) part.visible = false;
    if (part instanceof T.Mesh)
      part.material = part.material instanceof T.MeshBasicMaterial ? deadLens : skin;
  });
}

const joints = new Set(['head', 'torso', 'legL', 'legR', 'legL2', 'legR2', 'armL', 'armR', 'extra']);

export const graftedReady = loadModel('grafted').then(({ scene }) => {
  for (const body of scene.children) {
    const surface = body.name.startsWith('crew') ? uniform : skin;
    body.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      o.material = o.material.name === 'Iris' ? eye : surface;
      o.castShadow = o.receiveShadow = true;
    });
    prototypes.set(body.name, body);
  }
});

export function fallenCrew(variant: number) {
  return prototypes.get('crew' + (variant % 3))!.clone();
}

// Joint names and bind offsets come from the Blender file. The same hierarchy
// drives walking, attack anticipation and detachable limbs in the physics sim.
function assembleEnemy(def: EnemyDef) {
  const root = new T.Group();
  const body = prototypes.get(def.fireTrail ? 'ram' : def.id)!.clone();
  body.scale.setScalar(def.behavior === 'boss' ? 1 : def.scale * (def.behavior === 'swarm' ? 1.18 : 1));
  root.add(body);
  contact(root, def.radius * 4.3);
  const rig: AnimRig = {};
  const paint = paintedSkin();
  markEnemy(paint, body, root);
  const lens = eye.clone();
  lens.color.setHex(def.eyeColor).multiplyScalar(1.95);
  body.traverse((o) => {
    const joint = o.name.split('_').pop()!;
    if (joint === 'sac') root.userData.sac = o;
    if (joints.has(joint)) rig[joint as keyof AnimRig] = o;
    if (o instanceof T.Mesh) {
      if (o.material === skin) o.material = paint;
      if (o.material === eye) o.material = lens;
    }
  });
  if (def.behavior === 'artillery') halo(rig.head!, def.eyeColor, 0, 0.69, 0, 1.46, 0.63);
  else if (rig.head) halo(rig.head, def.eyeColor, 0, 0.074, 0.34, 0.59, 0.31);
  if (def.behavior === 'boss') {
    paint.color.setHex(def === FOREMEN[1] ? 0x94c9ff : 0xffc97d);
    root.userData.stackL = new T.Vector3(-0.71, 3.06, -0.67);
    root.userData.stackR = new T.Vector3(0.71, 3.06, -0.67);
    halo(rig.torso!, def.eyeColor, 0, 1.21, 1.12, 2.4, 0.51);
  }
  if (def.fireTrail && rig.extra) {
    // Shared casting, distinct enamel and hot exhaust grilles. Their halos
    // are attached to the animated engine block, not to the deck.
    paint.color.setHex(def.bodyColor);
    for (const side of [-1, 1]) halo(rig.extra, 0xff6214, side * 0.164, 0.38, -0.045, 0.56, 0.95, 1.9);
  }
  if (def.behavior === 'ranged') {
    rig.charge = buildGlob();
    rig.charge.visible = false;
    root.add(rig.charge);
  }
  // Save bind transforms once. A detached joint may spend the rest of the
  // room in the physics world, so recycle the rig only after debris clears.
  const neutral = { ...rig };
  const bind = [...Object.values(rig), root.userData.sac as T.Object3D | undefined]
    .filter((o): o is T.Object3D => !!o)
    .map((o) => ({
      o,
      parent: o.parent!,
      position: o.position.clone(),
      quaternion: o.quaternion.clone(),
      scale: o.scale.clone(),
    }));
  return {
    root,
    rig,
    flashMats: [paint],
    eyeMats: [lens],
    release() {
      root.removeFromParent();
      root.rotation.set(0, 0, 0);
      root.scale.setScalar(1);
      root.visible = true;
      paint.emissive.set(0);
      lens.color.setHex(def.eyeColor).multiplyScalar(1.95);
      for (const b of bind) {
        if (b.o.parent !== b.parent) {
          b.parent.add(b.o);
          b.o.traverse((part) => {
            if (part instanceof T.Sprite) part.visible = true;
            if (part instanceof T.Mesh) part.material = part.material === deadLens ? lens : paint;
          });
        }
        b.o.position.copy(b.position);
        b.o.quaternion.copy(b.quaternion);
        b.o.scale.copy(b.scale);
      }
      Object.assign(rig, neutral);
      if (rig.charge) rig.charge.visible = false;
      pool(def).push(this);
    },
  };
}

// The same model id can have different armour and shared halo materials.
const rigs = new Map<EnemyDef, ReturnType<typeof assembleEnemy>[]>();
function pool(def: EnemyDef): ReturnType<typeof assembleEnemy>[] {
  let available = rigs.get(def);
  if (!available) rigs.set(def, (available = []));
  return available;
}

export function buildEnemy(def: EnemyDef) {
  return pool(def).pop() ?? assembleEnemy(def);
}
