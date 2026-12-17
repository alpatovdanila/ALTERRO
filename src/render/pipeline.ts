import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DECAL_LAYER } from './instances';
import { enemyOpacity, enemyOutline, enemyTint } from './enemy-visibility';
import { type Beams, shafts } from './beams';
import { activeLook } from './depth-look';

/**
 * Effect sprites (particles, fog, rings, zaps) live on this layer. They are
 * excluded from the main render AND from GTAO's depth/normal prepass, then
 * drawn by FxOverlayPass AFTER the AO composite — so ambient occlusion can
 * never darken their edges (the old "dark smudge around effects" artifact).
 */
export const FX_LAYER = 1;
// Volumes integrate only up to the nearest opaque surface. Bind the resolved
// depth during this overlay only, so isolated effects draws have no stale mask.
export const fxDepth = { value: null as THREE.Texture | null };
export const fxBackdrop = { value: null as THREE.Texture | null };

// Build the half-resolution AO input from the resolved opaque depth. The
// previous normal-material pass submitted every visible mesh a second time.
// Reconstruct once here, so all 16 denoising taps share the same normals.
class HalfResGTAOPass extends GTAOPass {
  private normals: THREE.ShaderMaterial;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    w: number,
    h: number,
    depth: THREE.DepthTexture,
  ) {
    super(scene, camera, w, h);
    // Only the normal reconstruction writes depth. Both AO draws read it
    // from a separate texture and overwrite every pixel of their outputs.
    this.gtaoRenderTarget.depthBuffer = this.pdRenderTarget.depthBuffer = false;
    this.normals = new THREE.ShaderMaterial({
      depthFunc: THREE.AlwaysDepth,
      blending: THREE.NoBlending,
      uniforms: {
        worldDepth: { value: depth },
        inverseProjection: { value: camera.projectionMatrixInverse },
      },
      vertexShader: `
        varying vec2 coord;
        void main() {
          coord = uv;
          gl_Position = vec4(position.xy, 0., 1.);
        }`,
      fragmentShader: `
        varying vec2 coord;
        uniform highp sampler2D worldDepth;
        uniform mat4 inverseProjection;
        float readZ(ivec2 p) { return texelFetch(worldDepth,p,0).x; }
        vec3 view(ivec2 p,float z,vec2 size) {
          vec4 v=inverseProjection*vec4((vec2(p)+.5)*2./size-1.,z*2.-1.,1.);
          return v.xyz/v.w;
        }
        // Choose the neighbour on the same surface at silhouettes.
        vec3 tangentAt(ivec2 p,ivec2 d,float z,vec3 centre,vec2 size) {
          float left=readZ(p-d), right=readZ(p+d);
          float dl=abs(2.*left-readZ(p-2*d)-z);
          float dr=abs(2.*right-readZ(p+2*d)-z);
          return dl<dr ? centre-view(p-d,left,size) : view(p+d,right,size)-centre;
        }
        void main() {
          ivec2 size=textureSize(worldDepth,0);
          ivec2 pixel=ivec2(coord*vec2(size));
          float z=readZ(pixel);
          gl_FragDepth=z;
          vec3 n=vec3(0.,0.,1.);
          if(z<1. && all(greaterThanEqual(pixel,ivec2(2))) && all(lessThan(pixel,size-2))) {
            vec3 c=view(pixel,z,vec2(size));
            vec3 dx=tangentAt(pixel,ivec2(1,0),z,c,vec2(size));
            vec3 dy=tangentAt(pixel,ivec2(0,1),z,c,vec2(size));
            n=normalize(cross(dx,dy));
          }
          gl_FragColor=vec4(n*.5+.5,1.);
        }`,
    });
  }

  // This pass reads no scene objects. The world depth already excludes
  // non-depth-writing splats and the separate FX layer.
  overrideVisibility() {}
  restoreVisibility() {}
  renderOverride(
    renderer: THREE.WebGLRenderer,
    _material: THREE.MeshNormalMaterial,
    target: THREE.WebGLRenderTarget | null,
  ) {
    this.renderPass(renderer, this.normals, target);
  }
  dispose() {
    this.normals.dispose();
    super.dispose();
  }
  setSize(width: number, height: number) {
    super.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
  }
}

/** bloom with its mip chain one octave lower — bloom is blur by definition */
class HalfResBloomPass extends UnrealBloomPass {
  constructor(resolution: THREE.Vector2, strength: number, radius: number, threshold: number) {
    super(resolution, strength, radius, threshold);
    // The bright pass and all ten blur targets only need color.
    this.renderTargetBright.depthBuffer = false;
    for (const target of [...this.renderTargetsHorizontal, ...this.renderTargetsVertical]) {
      target.depthBuffer = false;
    }
  }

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
    enemyOpacity,
    enemyTint,
  };

  constructor(
    private sceneRef: THREE.Scene,
    private cameraRef: THREE.Camera,
    private gtao: GTAOPass,
    beams: Beams,
    private backdrop?: THREE.IUniform<THREE.Texture | null>,
  ) {
    super();
    cameraRef.layers.enable(DECAL_LAYER);
    // Keep the GTAO computation and skip its separate copy and blend passes.
    gtao.output = GTAOPass.OUTPUT.Off;
    gtao.needsSwap = false;
    this.quad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: {
          ...this.uniforms,
          ...beams.uniforms,
          worldFromView: { value: cameraRef.matrixWorld },
          viewFromClip: { value: cameraRef.projectionMatrixInverse },
        },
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
        uniform float enemyOpacity;
        uniform vec3 enemyTint;
        ${shafts}
        void main() {
          vec4 scene = texture2D(world, vUv);
          scene.rgb *= mix(vec3(1.), texture2D(ao, vUv).rgb, intensity);
          float opaqueDepth = texture2D(depth, vUv).x;
          scene.rgb = gradeAndScatter(scene.rgb, vUv, opaqueDepth);
          ${enemyOutline}
          gl_FragColor = scene;
          gl_FragDepth = opaqueDepth;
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
    this.uniforms.ao.value = this.gtao.enabled ? this.gtao.gtaoMap : null;
    this.uniforms.intensity.value = this.gtao.enabled ? this.gtao.blendIntensity : 0;
    renderer.setRenderTarget(writeBuffer);
    this.quad.render(renderer);

    if (this.backdrop) this.backdrop.value = readBuffer.texture;
    fxBackdrop.value = readBuffer.texture;
    fxDepth.value = readBuffer.depthTexture;
    this.cameraRef.layers.set(FX_LAYER);
    renderer.render(this.sceneRef, this.cameraRef);
    fxDepth.value = null;
    fxBackdrop.value = null;

    this.cameraRef.layers.mask = oldMask;
    this.sceneRef.background = oldBackground;
    renderer.autoClear = oldAutoClear;
  }

  dispose() {
    (this.quad.material as THREE.ShaderMaterial).dispose();
    this.quad.dispose();
  }
}

export type AntiAlias = 'off' | 'fxaa' | 'msaa2' | 'msaa4';

export function availableAA(gl: WebGL2RenderingContext): AntiAlias[] {
  // Avoid asking for 2 samples when the driver would round that up to 4.
  const supports = (format: number) =>
    Array.from<number>(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? []);
  const color = supports(gl.RGBA16F),
    depth = supports(gl.DEPTH_COMPONENT24);
  const modes: AntiAlias[] = ['off', 'fxaa'];
  for (const n of [2, 4]) if (color.includes(n) && depth.includes(n)) modes.push(n === 2 ? 'msaa2' : 'msaa4');
  return modes;
}

// Directional FXAA in the output pass. Estimate perceptual contrast in
// bounded HDR space, but retain the scene's linear colour until tonemapping.
const edgeFilter = `
  float edgeLuma(vec3 c){
    float y=max(0.,dot(c,vec3(.2126,.7152,.0722)));
    return sqrt(y/(1.+y));
  }
  vec3 fxaa(sampler2D source,vec2 coord,vec2 px,vec3 center){
    vec2 d=px*.75;
    float a=edgeLuma(texture2D(source,coord-d).rgb);
    float b=edgeLuma(texture2D(source,coord+vec2(d.x,-d.y)).rgb);
    float c=edgeLuma(texture2D(source,coord+vec2(-d.x,d.y)).rgb);
    float e=edgeLuma(texture2D(source,coord+d).rgb);
    float l=edgeLuma(center);
    float low=min(l,min(min(a,b),min(c,e)));
    float high=max(l,max(max(a,b),max(c,e)));
    if(high-low<max(.04,.125*high)) return center;
    vec2 slope=vec2(c+e-a-b,a+c-b-e);
    float limit=max(.0078125,(a+b+c+e)*.03125);
    vec2 stepUV=clamp(slope/(min(abs(slope.x),abs(slope.y))+limit),-6.,6.)*px;
    vec3 inner=.5*(texture2D(source,coord+stepUV/6.).rgb+texture2D(source,coord-stepUV/6.).rgb);
    vec3 outer=.5*inner+.25*(texture2D(source,coord+.5*stepUV).rgb+texture2D(source,coord-.5*stepUV).rgb);
    float probe=edgeLuma(outer);
    return probe<low || probe>high ? inner : outer;
  }
`;

// Fold the film curve, edge falloff and impact aberration into the final
// output pass. UI text is composed separately and remains pixel sharp.
export class Pipeline {
  readonly gtao: GTAOPass;
  private composer: EffectComposer;
  private impact = { value: 0 };
  private edge = { value: new THREE.Vector4() };
  private viewport = { value: new THREE.Vector2() };
  private texel = { value: new THREE.Vector4() };
  private bloom: HalfResBloomPass;
  private grade = { value: new THREE.Vector3(1, 1, 1) };

  get worldSize() {
    return this.composer.readBuffer;
  }

  // Blend the health and ready pulses in the existing output draw instead
  // of animating two full-resolution shadow layers above the canvas.
  setWarning(ready: boolean, low: boolean, color: THREE.Color, time: number) {
    const glow = ready ? 0.32 + 0.105 * Math.cos(time * 3.927) : 0;
    const red = low ? 0.52 + 0.19 * Math.cos(time * 6.283) : 0;
    this.edge.value.set(
      color.r * glow + 0.75 * red,
      color.g * glow + 0.063 * red,
      color.b * glow + 0.04 * red,
      Math.min(0.84, red + glow),
    );
  }
  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    beams: Beams,
    backdrop: THREE.IUniform<THREE.Texture | null>,
  ) {
    const { x: w, y: h } = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    const composer = (this.composer = new EffectComposer(renderer, rt));
    // Use explicit physical sizes for all targets, including fractional DPR.
    composer.setPixelRatio(1);
    // FX and the final screen pass each swap once, so the next world
    // always starts in this buffer. Bloom stays on the single-sample side.
    composer.readBuffer.depthTexture = new THREE.DepthTexture(w, h);
    composer.addPass(new RenderPass(scene, camera));
    this.gtao = new HalfResGTAOPass(scene, camera, w, h, composer.readBuffer.depthTexture);
    composer.addPass(this.gtao);
    composer.addPass(new FxOverlayPass(scene, camera, this.gtao, beams, backdrop));
    this.bloom = new HalfResBloomPass(new THREE.Vector2(w, h), 0.285, 0.49, 1.08);
    composer.addPass(this.bloom);
    const film = new OutputPass();
    film.material.uniforms.gradeControls = this.grade;
    film.material.uniforms.impact = this.impact;
    film.material.uniforms.edgePulse = this.edge;
    film.material.uniforms.viewportSize = this.viewport;
    film.material.uniforms.texel = this.texel;
    film.material.fragmentShader = film.material.fragmentShader
      .replace(
        'uniform sampler2D tDiffuse;',
        'uniform sampler2D tDiffuse; uniform float impact; uniform vec4 edgePulse; uniform vec2 viewportSize; uniform vec4 texel; uniform vec3 gradeControls;\n' +
          edgeFilter,
      )
      .replace(
        '// tone mapping',
        `
        // Bounded detail recovery when upsampling the performance preset.
        if (texel.z > 0.) {
          gl_FragColor.rgb=fxaa(tDiffuse,vUv,texel.zw,gl_FragColor.rgb);
        } else if (texel.x > 0.) {
          vec3 adjacent=texture2D(tDiffuse,vUv+texel.xy).rgb+texture2D(tDiffuse,vUv-texel.xy).rgb
            +texture2D(tDiffuse,vUv+vec2(texel.x,-texel.y)).rgb+texture2D(tDiffuse,vUv-vec2(texel.x,-texel.y)).rgb;
          vec3 detail=gl_FragColor.rgb-.25*adjacent;
          gl_FragColor.rgb+=.4*clamp(detail,-gl_FragColor.rgb,.6*gl_FragColor.rgb);
        }
        vec2 delta=vUv-.5;
        float radius=dot(delta,delta);
        if(impact>.05){
          vec2 offset=delta*radius*impact*.008;
          gl_FragColor.r=texture2D(tDiffuse,vUv+offset).r;
          gl_FragColor.b=texture2D(tDiffuse,vUv-offset).b;
        }
        vec3 c=gl_FragColor.rgb;
        float l=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(l),c,gradeControls.y*(.81+.12*smoothstep(.21,1.2,l)));
        c+=vec3(.0014,.0029,.0038)*(1.-smoothstep(.0,.3,l));
        // Pivot at middle grey in scene-linear space. Adjust luminance
        // together so a contrast change does not shift the hue of a light.
        float contrast=1.+1.6*(gradeControls.x-1.)*(l-.18)/(max(l,0.)+.18);
        gl_FragColor.rgb=max(vec3(0.),c)*contrast*(1.-.38*gradeControls.z*smoothstep(.106,.48,radius));
      `,
      )
      .replace(
        '// color space',
        `
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
        gl_FragColor.rgb=max(vec3(0.),gl_FragColor.rgb*1.008+.0018+grain*.0047);
      `,
      );
    // Apply after the output color transfer, using the HUD's sRGB colors.
    film.material.fragmentShader = film.material.fragmentShader.replace(
      /}\s*$/,
      `
        vec2 border=min(vUv,1.-vUv)*viewportSize;
        float falloff=1.-smoothstep(-26.,108.,min(border.x,border.y));
        gl_FragColor.rgb=gl_FragColor.rgb*(1.-edgePulse.a*falloff)+edgePulse.rgb*falloff;
      }`,
    );
    composer.addPass(film);
    this.resize(w, h);
  }

  resize(w: number, h: number, budget = Infinity, antialias: AntiAlias = 'off', occlusion = true) {
    this.gtao.enabled = occlusion;
    const target = this.composer.readBuffer;
    const samples = antialias === 'msaa4' ? 4 : antialias === 'msaa2' ? 2 : 0;
    if (target.samples !== samples) {
      // Changing only MSAA does not resize the target. Release the old
      // framebuffer too, so Three rebuilds it with the requested layout.
      target.dispose();
      target.samples = samples;
    }
    this.viewport.value.set(w, h);
    const { width, height } = this.renderer.domElement;
    const scale = Math.min(1, Math.sqrt(budget / (width * height)));
    const x = Math.max(1, Math.round(width * scale)),
      y = Math.max(1, Math.round(height * scale));
    const edge = antialias === 'fxaa';
    this.texel.value.set(
      scale < 1 ? 0.64 / x : 0,
      scale < 1 ? 0.64 / y : 0,
      edge ? 1 / x : 0,
      edge ? 1 / y : 0,
    );
    this.composer.setSize(x, y);
  }

  render(impact: number) {
    const look = activeLook();
    this.bloom.strength = 0.285 * look.bloom;
    this.grade.value.set(look.contrast, look.saturation, look.vignette);
    this.renderer.toneMappingExposure = 1.32 * 2 ** look.exposure;
    this.impact.value = impact;
    this.composer.render();
  }
}
