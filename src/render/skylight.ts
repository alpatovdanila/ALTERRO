import * as T from 'three';
import { Rng } from '../core/rng';

// One tile per location. The projection is parallel to the directional key,
// so a moving arm or piston catches the same slit of light as the deck under
// it. Local work lamps, warning signals and weapon effects stay independent.
const size = 384;
const atlas = document.createElement('canvas');
atlas.width = atlas.height = size * 4;
const c = atlas.getContext('2d')!;
c.fillStyle = '#fff';
c.fillRect(0, 0, atlas.width, atlas.height);
for (let room = 3; room <= 15; room++) {
  const rand = new Rng(room * 4819);
  c.save();
  c.translate(((room % 4) + 0.5) * size, (Math.floor(room / 4) + 0.5) * size);
  c.beginPath();
  c.rect(-size / 2, -size / 2, size, size);
  c.clip();
  c.scale(size / 40, size / 40);
  const cut = (x: number, z: number, w: number, h: number, depth: number, penumbra: number) => {
    const g = c.createLinearGradient(x, 0, x + w, 0);
    const edge = Math.min(0.48, penumbra / w);
    g.addColorStop(0, 'transparent');
    g.addColorStop(edge, '#000');
    g.addColorStop(1 - edge, '#000');
    g.addColorStop(1, 'transparent');
    c.fillStyle = g;
    c.globalAlpha = depth;
    c.fillRect(x, z, w, h);
  };
  if (room === 8 || room === 13) {
    // Conservatory glazing casts a raked grid. Broad diffusers leave
    // softer and more gradual changes in brightness on the bridge.
    const glass = room === 8;
    if (glass) c.rotate(-0.52);
    for (const period of [4.85, 5.64]) {
      for (let i = -6; i <= 6; i++) {
        cut(i * period, -31, glass ? 0.26 : 1.8, 62, glass ? 0.72 : 0.17, glass ? 0.09 : 0.85);
        if (glass && i % 3 === 1) cut(i * period + 0.51, -31, 0.19, 62, 0.48, 0.07);
      }
      c.rotate(Math.PI / 2);
    }
    c.restore();
    continue;
  }
  // Broken ceiling banks over the cargo hoist, bunks and overturned table.
  if (room === 4 || room === 6 || room === 7) {
    c.save();
    c.translate(room === 7 ? 5.3 : -5.5, room === 4 ? -9.2 : room === 7 ? -5 : -3);
    c.rotate(room === 4 ? -0.24 : 0.15);
    cut(-4, -5, 8, 10, 0.81, 2.4);
    c.restore();
  }
  c.rotate(rand.range(-0.68, 0.74) + (room % 4 === 0 ? 1.57 : 0));
  const beam = rand.range(-5.4, 6.1);
  cut(beam, -31, rand.range(1.37, 3.8), 62, 0.67, 0.29);
  cut(beam - 0.65, -31, 0.43, 62, 0.42, 0.18);
  for (const s of [-1, 1]) {
    const x = beam + s * rand.range(6.7, 9.3);
    cut(x, -31, 4.1, 62, 0.37, 1.51);
    for (let i = 0; i < 5; i++) cut(x + i * 0.82, -31, 0.42, 62, 0.47, 0.139);
    cut(s * 13 - 5.3, -31, 10.6, 62, 0.56, 4.9);
  }
  c.rotate(Math.PI / 2);
  for (const z of [-14, -7, 4, 12]) {
    const w = rand.range(0.83, 2.1);
    cut(z, -31, w, 62, 0.56, 0.27);
    cut(z + w + 0.23, -31, 0.47, 62, 0.38, 0.16);
  }
  c.restore();
}
const mask = new T.CanvasTexture(atlas);
const origin = new T.Vector4(0, 0, 0.125, 0.125);

export function setAperture(room: number, x = 0, z = 0) {
  origin.set(x / 14, z / 14, ((room % 4) + 0.5) * 0.25, (Math.floor(room / 4) + 0.5) * 0.25);
}

const getKey = 'getDirectionalLightInfo( directionalLight, directLight );';
// Keep Three's fixed light count and shader cache. An idle emitter or a
// fragment outside its radius contributes exactly zero. Reject these before
// normalizing, computing falloff and evaluating the physical material.
const lights = T.ShaderChunk.lights_fragment_begin
  .replace(
    /getPointLightInfo\( pointLight,[\s\S]*?RE_Direct\([^;]+;/,
    (evaluate) => `
    {
      vec3 toLamp = pointLight.position - geometryPosition;
      if (pointLight.color != vec3(0.) && (pointLight.distance <= 0. ||
           dot(toLamp,toLamp) < pointLight.distance * pointLight.distance)) {
        ${evaluate}
      }
    }
  `,
  )
  .replace(
    getKey,
    getKey +
      `
  directLight.color*=texture2D(skylight,lightCoord).r;
`,
  );

export function projectSkylight(s: T.WebGLProgramParametersWithUniforms) {
  s.uniforms.skylight = { value: mask };
  s.uniforms.aperture = { value: origin };
  s.vertexShader =
    'uniform vec4 aperture; varying vec2 lightCoord;\n' +
    s.vertexShader.replace(
      '#include <project_vertex>',
      `
    #include <project_vertex>
    vec3 surfacePoint=cameraPosition+mvPosition.xyz*mat3(viewMatrix);
    vec2 projected=surfacePoint.xz-surfacePoint.y*aperture.xy;
    lightCoord=(aperture.zw+clamp(projected,-19.5,19.5)*.00625)*vec2(1.,-1.)+vec2(0.,1.);
    `,
    );
  s.fragmentShader =
    'uniform sampler2D skylight; varying vec2 lightCoord;\n' +
    s.fragmentShader.replace('#include <lights_fragment_begin>', lights);
}
