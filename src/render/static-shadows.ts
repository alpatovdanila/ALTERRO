import {
  PCFShadowMap,
  PCFSoftShadowMap,
  type Camera,
  type DirectionalLight,
  type Object3D,
  type Scene,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';

// Three stores PCF depth twice. Shading reads packed RGBA8 and the rasterizer
// compares against a depth renderbuffer. Both must survive the copy or a
// moving caster behind a wall can overwrite the nearer wall's shadow.
function framebuffer(renderer: WebGLRenderer, map: WebGLRenderTarget | null) {
  if (!map || map.samples || !map.depthBuffer || map.depthTexture || map.stencilBuffer) return;
  const props = renderer.properties.get(map) as {
    __webglFramebuffer?: WebGLFramebuffer;
    __webglDepthbuffer?: WebGLRenderbuffer;
  };
  if (props.__webglDepthbuffer && !Array.isArray(props.__webglFramebuffer)) return props.__webglFramebuffer;
}

// Single cache for the active desktop layout. Lite/Mobile own a different
// path that renders fixed casters straight to the light's only shadow map.
export class StaticShadows {
  enabled = true;
  private cache: WebGLRenderTarget | null = null;
  private layout: Object3D | null = null;
  private readonly fixed: Object3D[] = [];

  dispose() {
    this.cache?.dispose();
    this.cache = null;
    this.layout = null;
    this.fixed.length = 0;
  }

  render(
    renderer: WebGLRenderer,
    key: DirectionalLight,
    layout: Object3D,
    fixedCasters: WeakSet<Object3D>,
    draw: () => void,
  ) {
    const maps = renderer.shadowMap;
    const shadow = key.shadow;
    const dirty = shadow.needsUpdate || layout !== this.layout;
    shadow.needsUpdate = true;
    if (
      !this.enabled ||
      !maps.enabled ||
      !maps.autoUpdate ||
      shadow.autoUpdate ||
      (maps.type !== PCFSoftShadowMap && maps.type !== PCFShadowMap)
    ) {
      if (this.cache) this.dispose();
      return draw();
    }
    const gl = renderer.getContext();
    if (!('blitFramebuffer' in gl)) {
      this.dispose();
      this.enabled = false;
      return draw();
    }

    // Run inside the renderer's first world shadow pass. Calling Three's
    // depth renderer outside render() would have no current render state.
    const render = maps.render;
    maps.render = (lights, scene, camera) => {
      if (!lights.includes(key) || !maps.enabled) return render.call(maps, lights, scene, camera);
      maps.render = render;
      const { x: w, y: h } = shadow.mapSize;
      if (this.cache && (this.cache.width !== w || this.cache.height !== h)) this.dispose();
      let source = framebuffer(renderer, this.cache);
      if (dirty || !source) {
        this.bake(renderer, key, scene, camera, fixedCasters);
        this.layout = layout;
        source = framebuffer(renderer, this.cache);
      }

      const update = shadow.updateMatrices;
      // Three invokes updateMatrices after binding and clearing the live
      // target, before walking any casters. Restore immediately afterward.
      shadow.updateMatrices = (light) => {
        update.call(shadow, light);
        const live = shadow.map;
        const dest = framebuffer(renderer, live);
        if (
          !source ||
          !dest ||
          source === dest ||
          renderer.getRenderTarget() !== live ||
          live?.width !== w ||
          live.height !== h
        ) {
          // A different target layout can still use the stock shadow pass.
          this.enabled = false;
          return;
        }
        // The live target is bound for both READ and DRAW. Restore READ so
        // Three's framebuffer state remains valid without a synchronous query.
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
        try {
          gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        } finally {
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, dest);
        }
        for (const mesh of this.fixed) mesh.castShadow = false;
      };
      try {
        render.call(maps, lights, scene, camera);
      } finally {
        shadow.updateMatrices = update;
        for (const mesh of this.fixed) mesh.castShadow = true;
        if (!this.enabled) this.dispose();
      }
    };
    try {
      draw();
    } finally {
      maps.render = render;
    }
  }

  private bake(
    renderer: WebGLRenderer,
    key: DirectionalLight,
    scene: Scene,
    camera: Camera,
    fixedCasters: WeakSet<Object3D>,
  ) {
    const shadow = key.shadow;
    const live = shadow.map;
    const moving: Object3D[] = [];
    this.fixed.length = 0;
    scene.traverseVisible((mesh) => {
      if (!mesh.castShadow || mesh === key) return;
      if (fixedCasters.has(mesh)) this.fixed.push(mesh);
      else moving.push(mesh);
    });
    for (const mesh of moving) mesh.castShadow = false;
    // Let Three allocate an identical target, including the precise depth format.
    shadow.map = this.cache;
    try {
      renderer.shadowMap.render([key], scene, camera);
      this.cache = shadow.map;
    } finally {
      shadow.map = live;
      shadow.needsUpdate = true;
      for (const mesh of moving) mesh.castShadow = true;
    }
  }
}
