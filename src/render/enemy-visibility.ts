import { Box3, Color, type MeshStandardMaterial, type Object3D } from 'three';

// 0 disables the outline, 1 traces the full silhouette, 2 fades up from the feet.
export const enemyLook = { value: 2 };
export const enemyOpacity = { value: 0.48 };
export const outlineColors = {
  green: new Color(0.115, 0.34, 0.071),
  red: new Color(0.66, 0.034, 0.025),
};
export const defaultOutlineColor = 'red';
export const enemyTint = { value: outlineColors[defaultOutlineColor] };

// Measure the scaled rig once, before attaching halos or projectile effects.
// Its origin follows spawn and conveyor motion, even on interpolated frames.
export function markEnemy(paint: MeshStandardMaterial, body: Object3D, root: Object3D) {
  const height = new Box3().setFromObject(body).max.y;
  const weather = paint.onBeforeCompile;
  paint.customProgramCacheKey = () => 'enemy-visibility';
  paint.onBeforeCompile = (shader, renderer) => {
    weather.call(paint, shader, renderer);
    shader.uniforms.enemyLook = enemyLook;
    shader.uniforms.enemyOrigin = { value: root.position };
    shader.uniforms.invHeight = { value: 1 / height };
    shader.vertexShader =
      'uniform vec3 enemyOrigin; uniform float invHeight; varying float enemyHeight;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         float worldY = (modelMatrix * vec4(transformed, 1.)).y;
         enemyHeight = (worldY - enemyOrigin.y) * invHeight;`,
      );
    shader.fragmentShader =
      'uniform int enemyLook; varying float enemyHeight;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
         if (enemyLook != 0) {
           float h = enemyLook == 2 ? clamp(enemyHeight, 0., 1.) : 0.;
           gl_FragColor.a = -3. - .25 * h;
         }`,
      );
  };
}

// Trace the inside of the silhouette in the existing world composite, before
// particles and fog. Only tagged pixels need neighbours. Restore opaque alpha.
export const enemyOutline = `
    if (scene.a < -.125) {
      vec2 size = vec2(textureSize(world, 0));
      vec2 d = max(1.35, .002 * min(size.x, size.y)) / size;
      vec4 taps = vec4(
        texture2D(world, vUv + d).a, texture2D(world, vUv - d).a,
        texture2D(world, vUv + vec2(d.x, -d.y)).a, texture2D(world, vUv - vec2(d.x, -d.y)).a
      );
      float outside = dot(clamp((taps + 3.) * .25, 0., 1.), vec4(.25));
      float rim = smoothstep(.03, .37, outside);
      // The signed alpha tag resolves to 1 - coverage * (4 + .25 * height).
      // With up to 4x MSAA, rounding isolates coverage even on thin limbs.
      float tag = 1. - scene.a;
      float height = 16. * (tag / round(tag) - 1.);
      float fade = 1. - smoothstep(.10, .76, height);
      scene.rgb = mix(scene.rgb, enemyTint, rim * fade * enemyOpacity);
    }
    if (scene.a < 0.) scene.a = 1.;
  `;
