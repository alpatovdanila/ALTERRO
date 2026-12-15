import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';

/**
 * Effect sprites (particles, fog, rings, zaps) live on this layer. They are
 * excluded from the main render AND from GTAO's depth/normal prepass, then
 * drawn by FxOverlayPass AFTER the AO composite — so ambient occlusion can
 * never darken their edges (the old "dark smudge around effects" artifact).
 */
export const FX_LAYER = 1;

/** GTAO with its internal targets at half resolution. EffectComposer forces
 * pass.setSize(fullW, fullH) on add and on every resize, so the scale must
 * live in the override — constructor args alone do not survive. */
class HalfResGTAOPass extends GTAOPass {
  resolutionScale = 0.5;
  setSize(width: number, height: number) {
    super.setSize(
      Math.max(1, Math.round(width * this.resolutionScale)),
      Math.max(1, Math.round(height * this.resolutionScale)),
    );
  }
}

/** bloom with its mip chain one octave lower — bloom is blur by definition */
class HalfResBloomPass extends UnrealBloomPass {
  setSize(width: number, height: number) {
    super.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
  }
}

/**
 * Copies the AO-composited image into writeBuffer (whose depth attachment
 * still holds the world depth from RenderPass — GTAO never touches it), then
 * renders the FX layer on top with that depth. Effects stay occluded by
 * walls/props but are untouched by AO, and they draw over floor decals.
 */
class FxOverlayPass extends Pass {
  private copyQuad: FullScreenQuad;

  constructor(
    private sceneRef: THREE.Scene,
    private cameraRef: THREE.Camera,
  ) {
    super();
    this.needsSwap = true;
    this.copyQuad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
        vertexShader: CopyShader.vertexShader,
        fragmentShader: CopyShader.fragmentShader,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ) {
    const oldAutoClear = renderer.autoClear;
    const oldMask = this.cameraRef.layers.mask;
    const oldBackground = this.sceneRef.background;
    // BEFORE the copy: any renderer.render() clears the bound target while
    // autoClear is on, which would wipe the world depth we depend on
    renderer.autoClear = false;
    // a Color background force-clears even with autoClear off
    this.sceneRef.background = null;

    (this.copyQuad.material as THREE.ShaderMaterial).uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(writeBuffer);
    this.copyQuad.render(renderer);

    this.cameraRef.layers.set(FX_LAYER);
    renderer.render(this.sceneRef, this.cameraRef);

    this.cameraRef.layers.mask = oldMask;
    this.sceneRef.background = oldBackground;
    renderer.autoClear = oldAutoClear;
  }

  dispose() {
    (this.copyQuad.material as THREE.ShaderMaterial).dispose();
    this.copyQuad.dispose();
  }
}

// Fold the film curve, edge falloff and impact aberration into the final
// output pass. UI text is composed separately and remains pixel sharp.
export class Pipeline {
  readonly gtao: GTAOPass;
  private composer: EffectComposer;
  private impact = { value: 0 };
  private zones = Array.from({ length: 10 }, () => new THREE.Vector4());
  private heatCount = { value: 0 };
  private heatTime = { value: 0 };
  private viewport = { value: new THREE.Vector2(1, 1) };
  private heatSources: THREE.Vector3[] = [];
  private position = new THREE.Vector3();

  setHeat(sources: THREE.Vector3[]) {
    this.heatSources = sources.slice(0, this.zones.length);
  }

  private projectHeat(camera: THREE.PerspectiveCamera, clock: number) {
    this.heatTime.value = clock;
    let used = 0;
    for (const source of this.heatSources) {
      const p = this.position.copy(source);
      p.y += 1.36;
      const scale = (1.47 * camera.projectionMatrix.elements[5]) / p.distanceTo(camera.position);
      p.project(camera);
      if (Math.abs(p.x) > 1 + scale || Math.abs(p.y) > 1 + scale || p.z > 1) continue;
      this.zones[used++].set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, (camera.aspect * 2.85) / scale, 1.71 / scale);
    }
    this.heatCount.value = used;
  }

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const { x: w, y: h } = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType });
    const composer = (this.composer = new EffectComposer(renderer, rt));
    composer.addPass(new RenderPass(scene, camera));
    this.gtao = new HalfResGTAOPass(scene, camera, w, h);
    composer.addPass(this.gtao);
    composer.addPass(new FxOverlayPass(scene, camera));
    composer.addPass(new HalfResBloomPass(new THREE.Vector2(w, h), 0.285, 0.49, 1.08));
    const film = new OutputPass();
    Object.assign(film.material.uniforms, {
      impact: this.impact,
      heat: { value: this.zones },
      hot: this.heatCount,
      heatTime: this.heatTime,
      resolution: this.viewport,
    });
    film.material.fragmentShader = film.material.fragmentShader
      .replace(
        'uniform sampler2D tDiffuse;',
        'uniform sampler2D tDiffuse; uniform float impact; uniform vec4 heat[10]; uniform int hot; uniform float heatTime; uniform vec2 resolution;',
      )
      .replace(
        '// tone mapping',
        `
        vec2 delta=vUv-.5;
        float radius=dot(delta,delta);
        float convection=0.;
        for(int i=0;i<10;++i){
          if(i>=hot)break;
          vec2 pos=(vUv-heat[i].xy)*heat[i].zw;
          convection=max(convection,1.-dot(pos,pos));
        }
        if(convection>0.){
          vec2 pixel=vUv*resolution;
          float w=sin(pixel.y*.21-heatTime*8.+sin(pixel.x*.09+heatTime*2.));
          float v=sin(pixel.y*.07+pixel.x*.17-heatTime*4.5);
          gl_FragColor.rgb=texture2D(tDiffuse,vUv+vec2(w+v,v*.51)*convection*convection*1.72/resolution).rgb;
        }
        if(impact>.05){
          vec2 offset=delta*radius*impact*.008;
          gl_FragColor.r=texture2D(tDiffuse,vUv+offset).r;
          gl_FragColor.b=texture2D(tDiffuse,vUv-offset).b;
        }
        vec3 c=gl_FragColor.rgb;
        float l=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(l),c,.81+.12*smoothstep(.21,1.2,l));
        c+=vec3(.0014,.0029,.0038)*(1.-smoothstep(.0,.3,l));
        gl_FragColor.rgb=c*(1.-.38*smoothstep(.106,.48,radius));
      `,
      )
      .replace(
        '// color space',
        `
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
        gl_FragColor.rgb=max(vec3(0.),gl_FragColor.rgb*1.008+.0018+grain*.0047);
      `,
      );
    composer.addPass(film);
    this.resize(w, h);
  }

  resize(w: number, h: number) {
    this.viewport.value.set(w, h);
    this.composer.setSize(w, h);
  }

  render(impact: number, camera: THREE.PerspectiveCamera, clock: number) {
    if (this.heatSources.length) camera.updateMatrixWorld();
    this.projectHeat(camera, clock);
    this.impact.value = impact;
    this.composer.render();
  }
}
