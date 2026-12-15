import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DECAL_LAYER } from './instances';

/**
 * Effect sprites (particles, fog, rings, zaps) live on this layer. They are
 * excluded from the main render AND from GTAO's depth/normal prepass, then
 * drawn by FxOverlayPass AFTER the AO composite — so ambient occlusion can
 * never darken their edges (the old "dark smudge around effects" artifact).
 */
export const FX_LAYER = 1;

// The depth and normal prepass only needs solids. In particular, treating
// transparent splats as opaque rectangles adds false shadows on every hit.
// The levels use meshes, with billboards and decals on dedicated layers.
class HalfResGTAOPass extends GTAOPass {
  private mask = 0;
  resolutionScale = 0.5;
  overrideVisibility() {
    this.mask = this.camera.layers.mask;
    this.camera.layers.disable(DECAL_LAYER);
  }
  restoreVisibility() {
    this.camera.layers.mask = this.mask;
  }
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

// Resolve the multisampled world once. Combine the denoised AO with scene
// color and transfer depth to the single-sample target in the same draw.
// FX can then depth-test against the world without a second MSAA buffer.
class FxOverlayPass extends Pass {
  private quad: FullScreenQuad;
  private uniforms = {
    world: { value: null as THREE.Texture | null },
    depth: { value: null as THREE.Texture | null },
    ao: { value: null as THREE.Texture | null },
    intensity: { value: 1 },
  };

  constructor(
    private sceneRef: THREE.Scene,
    private cameraRef: THREE.Camera,
    private gtao: GTAOPass,
    private backdrop?: THREE.IUniform<THREE.Texture | null>,
  ) {
    super();
    cameraRef.layers.enable(DECAL_LAYER);
    // Keep the GTAO computation and skip its separate copy and blend passes.
    gtao.output = GTAOPass.OUTPUT.Off;
    gtao.needsSwap = false;
    this.quad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0., 1.);
        }`,
        fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D world, depth, ao;
        uniform float intensity;
        void main() {
          vec4 scene = texture2D(world, vUv);
          scene.rgb *= mix(vec3(1.), texture2D(ao, vUv).rgb, intensity);
          gl_FragColor = scene;
          gl_FragDepth = texture2D(depth, vUv).x;
        }`,
        blending: THREE.NoBlending,
        depthFunc: THREE.AlwaysDepth,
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
    renderer.autoClear = false;
    this.sceneRef.background = null;
    this.uniforms.world.value = readBuffer.texture;
    this.uniforms.depth.value = readBuffer.depthTexture;
    this.uniforms.ao.value = this.gtao.gtaoMap;
    this.uniforms.intensity.value = this.gtao.blendIntensity;
    renderer.setRenderTarget(writeBuffer);
    this.quad.render(renderer);

    if (this.backdrop) this.backdrop.value = readBuffer.texture;
    this.cameraRef.layers.set(FX_LAYER);
    renderer.render(this.sceneRef, this.cameraRef);

    this.cameraRef.layers.mask = oldMask;
    this.sceneRef.background = oldBackground;
    renderer.autoClear = oldAutoClear;
  }

  dispose() {
    (this.quad.material as THREE.ShaderMaterial).dispose();
    this.quad.dispose();
  }
}

// Fold the film curve, edge falloff and impact aberration into the final
// output pass. UI text is composed separately and remains pixel sharp.
export class Pipeline {
  readonly gtao: GTAOPass;
  private composer: EffectComposer;
  private impact = { value: 0 };
  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    backdrop: THREE.IUniform<THREE.Texture | null>,
  ) {
    const { x: w, y: h } = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    const composer = (this.composer = new EffectComposer(renderer, rt));
    // FX and the final screen pass each swap once, so the next world
    // always starts in this buffer. Bloom stays on the single-sample side.
    composer.readBuffer.samples = 4;
    composer.readBuffer.depthTexture = new THREE.DepthTexture(w, h);
    composer.addPass(new RenderPass(scene, camera));
    this.gtao = new HalfResGTAOPass(scene, camera, w, h);
    composer.addPass(this.gtao);
    composer.addPass(new FxOverlayPass(scene, camera, this.gtao, backdrop));
    composer.addPass(new HalfResBloomPass(new THREE.Vector2(w, h), 0.285, 0.49, 1.08));
    const film = new OutputPass();
    film.material.uniforms.impact = this.impact;
    film.material.fragmentShader = film.material.fragmentShader
      .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse; uniform float impact;')
      .replace(
        '// tone mapping',
        `
        vec2 delta=vUv-.5;
        float radius=dot(delta,delta);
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
    this.composer.setSize(w, h);
  }

  render(impact: number) {
    this.impact.value = impact;
    this.composer.render();
  }
}
