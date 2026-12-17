import * as T from 'three';
import { Rng } from '../core/rng';

// One tile per location. The projection is parallel to the directional key,
// so a moving arm or piston catches the same slit of light as the deck under
// it. Local work lamps, warning signals and weapon effects stay independent.
const size = 512;
const atlas = document.createElement('canvas');
atlas.width = atlas.height = size * 4;
const c = atlas.getContext('2d', { willReadFrequently: true })!;
c.fillStyle = '#fff';
c.fillRect(0, 0, atlas.width, atlas.height);
const tau = Math.PI * 2;

function cut(x: number, z: number, w: number, h: number, depth: number, penumbra: number) {
  const g = c.createLinearGradient(x, 0, x + w, 0);
  const edge = Math.min(0.48, penumbra / w);
  g.addColorStop(0, 'transparent');
  g.addColorStop(edge, '#000');
  g.addColorStop(1 - edge, '#000');
  g.addColorStop(1, 'transparent');
  c.fillStyle = g;
  c.globalAlpha = depth;
  c.fillRect(x, z, w, h);
}

function ring(r: number, width: number, depth: number) {
  c.beginPath();
  c.arc(0, 0, r, 0, tau);
  c.strokeStyle = '#000';
  c.globalAlpha = depth;
  c.lineWidth = width;
  c.stroke();
}

function iris() {
  // A diffuser at the centre, two banks of glass petals and a toothed
  // retaining ring. The same transmittance tile is used by the shaft pass.
  c.translate(-0.9, 1.65);
  c.scale(1, 1.13);
  const falloff = c.createRadialGradient(0, 0, 0, 0, 0, 13);
  falloff.addColorStop(0, '#fff');
  falloff.addColorStop(0.38, '#ebebeb');
  falloff.addColorStop(0.69, '#b8b8b8');
  falloff.addColorStop(0.76, '#939393');
  falloff.addColorStop(0.84, '#333');
  falloff.addColorStop(1, '#080808');
  c.fillStyle = falloff;
  c.fillRect(-28, -28, 56, 56);
  c.rotate(0.33);
  for (let j = 0; j < 24; j++) {
    cut(-0.15, j % 2 ? 5.77 : 2.45, 0.3, 10.1, 0.97, 0.08);
    if (j % 3 === 0) cut(0.24, 5.77, 0.13, 4.64, 0.84, 0.05);
    for (let i = 0; i < 3; i++) {
      cut(-0.096, 9.83, 0.19, 0.77, 0.79, 0.05);
      c.rotate(tau / 72);
    }
  }
  for (const radius of [2.41, 5.77, 9.72, 10.61]) {
    ring(radius, 0.24, 0.97);
    ring(radius - 0.23, 0.08, 0.82);
  }
  ring(2.1, 0.14, 0.95);
  for (let j = 0; j < 12; j++) {
    cut(-0.078, 2.09, 0.156, 0.26, 0.92, 0.04);
    c.rotate(tau / 12);
  }
}

// Engine-room extractor. Blades have a constant clearance to the shroud
// and a wider inlet at the tip. Feathering projects a slight penumbra
// without a second shadow render or a texture upload each tick.
function extractor() {
  const falloff = c.createRadialGradient(0, 0, 5.2, 0, 0, 16);
  falloff.addColorStop(0, '#fff');
  falloff.addColorStop(0.13, '#fafafa');
  falloff.addColorStop(0.18, '#666');
  falloff.addColorStop(0.44, '#565656');
  falloff.addColorStop(1, '#222');
  c.fillStyle = falloff;
  c.fillRect(-28, -28, 56, 56);
  c.filter = 'blur(1.25px)';
  ring(6.41, 0.26, 0.98);
  ring(6.77, 0.13, 0.96);
  c.fillStyle = '#080808';
  for (let j = 0; j < 5; j++) {
    c.beginPath();
    c.moveTo(0.65, -0.23);
    c.bezierCurveTo(2.58, -0.49, 4.77, -1.02, 5.37, -2.72);
    c.arc(0, 0, 6.05, -0.468, 0.041);
    c.bezierCurveTo(4.75, 1.16, 2.64, 0.93, 0.6, 0.35);
    c.closePath();
    c.fill();
    c.rotate(tau / 5);
  }
  c.beginPath();
  c.arc(0, 0, 1.04, 0, tau);
  c.fill();
  c.filter = 'none';
  ring(1.19, 0.099, 0.93);
}

function shutters(room: number) {
  const rand = new Rng(room * 4819);
  if (room <= 2) {
    // Broad broken banks of smoke oppose the angle of the wreck's scar.
    c.rotate(room === 1 ? -0.6 : 1.03);
    for (const x of [-14, -3, 9]) {
      for (let i = 0; i < 4; i++) {
        const w = rand.range(5.5, 10);
        cut(x + rand.range(-2.2, 0.8), -31, w, 62, rand.range(0.12, 0.47), w / 2);
      }
    }
    return;
  }
  if (room === 8) return iris();
  if (room === 9) return extractor();
  if (room === 12) {
    // Power buses and the two concentric maintenance bridges over the core.
    c.translate(0, -2);
    for (const r of [4.23, 7.72]) {
      ring(r, 1.14, 0.48);
      ring(r - 0.33, 0.19, 0.71);
      ring(r + 0.33, 0.19, 0.71);
    }
    for (let i = 0; i < 8; i++) {
      cut(-0.66, 2, 1.32, 25, 0.74, 0.28);
      cut(0.74, 2, 0.16, 25, 0.57, 0.08);
      c.rotate(tau / 8);
    }
    return;
  }
  if (room === 13) {
    // Dusk penetrates the bridge through narrow tilted viewports.
    c.rotate(0.66);
    for (let i = -7; i <= 7; i++) {
      cut(i * 3.98, -31, 2.92, 62, 0.91, 0.48);
      cut(i * 3.98 + 3.27, -31, 0.17, 62, 0.7, 0.083);
    }
    return;
  }
  if (room === 11 || room === 14) {
    // Frosted fins diffuse the light. The launch rails cast precise slits.
    const frost = room === 11;
    c.rotate(frost ? 1.23 : -0.11);
    for (let i = -5; i <= 5; i++) {
      const x = i * 6.46;
      cut(x - 1.6, -31, 3.2, 62, frost ? 0.67 : 0.86, frost ? 1.21 : 0.27);
      for (const s of [-1, 1]) cut(x + 1.84 * s - 0.18, -31, 0.36, 62, 0.81, frost ? 0.2 : 0.11);
    }
    return;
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
  cut(beam, -31, rand.range(1.37, 3.8), 62, 0.76, 0.29);
  cut(beam - 0.65, -31, 0.43, 62, 0.62, 0.18);
  for (const s of [-1, 1]) {
    const x = beam + s * rand.range(6.7, 9.3);
    cut(x, -31, 4.1, 62, 0.37, 1.51);
    for (let i = 0; i < 5; i++) cut(x + i * 0.82, -31, 0.42, 62, 0.61, 0.139);
    cut(s * 13 - 5.3, -31, 10.6, 62, 0.56, 4.9);
  }
  c.rotate(Math.PI / 2);
  for (const z of [-14, -7, 4, 12]) {
    const w = rand.range(0.83, 2.1);
    cut(z, -31, w, 62, 0.56, 0.27);
    cut(z + w + 0.23, -31, 0.47, 62, 0.38, 0.16);
  }
}

for (let room = 1; room <= 15; room++) {
  c.save();
  c.translate(((room % 4) + 0.5) * size, (Math.floor(room / 4) + 0.5) * size);
  c.beginPath();
  c.rect(-size / 2, -size / 2, size, size);
  c.clip();
  c.scale(size / 40, size / 40);
  shutters(room);
  c.restore();
}

// All three consumers read only transmittance in .r. Preserve the authored
// 2048² pattern and its mips without storing three unused channels on phones.
function uploadMask() {
  const { width, height } = atlas;
  const data = new Uint8Array(width * height);
  // Read in strips to bound the temporary RGBA allocation during startup.
  for (let y = 0; y < height; y += 256) {
    const strip = c.getImageData(0, y, width, Math.min(256, height - y)).data;
    for (let i = 0, j = y * width; i < strip.length; i += 4, j++) data[j] = strip[i];
  }
  atlas.width = atlas.height = 1;
  const map = new T.DataTexture(data, width, height, T.RedFormat);
  map.flipY = true;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}
export const mask = uploadMask();
export const origin = new T.Vector4(0, 0, 0.125, 0.125);
export const rotor = new T.Vector4(1, 0, 0, 0);
// Projected shadow strength, extra occlusion of bounced light, highlight gain.
export const depthLight = { value: new T.Vector3(1, 0, 1) };

export function turnExtractor(time: number) {
  const angle = 0.325 * time;
  rotor.set(Math.cos(angle), Math.sin(angle), -3.25, 1.35);
}

export function setAperture(room: number, x = 0, z = 0) {
  origin.set(x / 14, z / 14, ((room % 4) + 0.5) * 0.25, (Math.floor(room / 4) + 0.5) * 0.25);
  rotor.set(1, 0, 0, 0);
}

// Sample the same rotating projection for both opaque surfaces and the
// backlit opening visible to a deck-level camera.
export const apertureUV = `
  uniform vec4 aperture,rotor;
  vec2 lightUV(vec3 p) {
    vec2 offset=p.xz-p.y*aperture.xy-rotor.zw;
    vec2 projected=mat2(rotor.x,-rotor.y,rotor.y,rotor.x)*offset;
    vec2 uv=aperture.zw+clamp(projected,-19.5,19.5)*.00625;
    return vec2(uv.x,1.-uv.y);
  }
`;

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
    /getSpotLightInfo\( spotLight,[\s\S]*?RE_Direct\([^;]+;/,
    (evaluate) => `if (spotLight.color != vec3(0.)) { ${evaluate} }`,
  )
  .replace(
    getKey,
    getKey +
      `
  keyTransmission=mix(1.,texture2D(skylight,lightCoord).r,depthLight.x);
  directLight.color*=keyTransmission;
`,
  )
  // Reuse the directional PCF result to attenuate the bounce only under
  // the existing cast shadow, including its filtered penumbra.
  .replace(
    /directLight\.color \*= ([^;]*getShadow\( directionalShadowMap[^;]+);/,
    `{
      float castTransmission = $1;
      keyTransmission*=castTransmission;
      directLight.color*=castTransmission;
    }`,
  );

export function projectSkylight(s: T.WebGLProgramParametersWithUniforms) {
  s.uniforms.skylight = { value: mask };
  s.uniforms.aperture = { value: origin };
  s.uniforms.rotor = { value: rotor };
  s.uniforms.depthLight = depthLight;
  s.vertexShader =
    apertureUV +
    'varying vec2 lightCoord;\n' +
    s.vertexShader.replace(
      '#include <project_vertex>',
      `
    #include <project_vertex>
    vec3 surfacePoint=cameraPosition+mvPosition.xyz*mat3(viewMatrix);
    lightCoord=lightUV(surfacePoint);
    `,
    );
  s.fragmentShader =
    'uniform sampler2D skylight; uniform vec3 depthLight; varying vec2 lightCoord;\n' +
    s.fragmentShader
      .replace('#include <lights_fragment_begin>', 'float keyTransmission=1.;\n' + lights)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float bounceGain=1.-depthLight.y*(1.-keyTransmission);
        reflectedLight.indirectDiffuse*=bounceGain;
        reflectedLight.indirectSpecular*=bounceGain;`,
      )
      .replace(
        '#include <transmission_fragment>',
        'totalSpecular*=depthLight.z;\n#include <transmission_fragment>',
      );
}
