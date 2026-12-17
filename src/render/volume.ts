import * as T from 'three';
import { Rng } from '../core/rng';

// Bake one small, seamless volume during loading. Linear 3D sampling lets
// the folds advect through the cloud without frame or viewing-angle steps.
function densityTexture() {
  const fade = (x: number) => x * x * (3 - 2 * x);
  const size = 64;
  const sum = new Float32Array(size ** 3);
  const rng = new Rng(4321);
  for (let n = 4; n <= size; n *= 2) {
    const grid = Float32Array.from({ length: n ** 3 }, () => rng.next());
    const mask = n - 1;
    const stride = n / size;
    const weight = 2.064 / n;
    let i = 0;
    for (let z = 0; z < size; z++) {
      const w = z * stride,
        iz = Math.floor(w),
        fz = fade(w - iz);
      const back = iz * n * n,
        front = ((iz + 1) & mask) * n * n;
      for (let y = 0; y < size; y++) {
        const v = y * stride,
          iy = Math.floor(v),
          fy = fade(v - iy);
        const low = iy * n,
          high = ((iy + 1) & mask) * n;
        for (let x = 0; x < size; x++) {
          const u = x * stride,
            a = Math.floor(u),
            b = (a + 1) & mask,
            fx = fade(u - a);
          const p = grid[back + low + a] * (1 - fx) + grid[back + low + b] * fx;
          const q = grid[back + high + a] * (1 - fx) + grid[back + high + b] * fx;
          const r = grid[front + low + a] * (1 - fx) + grid[front + low + b] * fx;
          const s = grid[front + high + a] * (1 - fx) + grid[front + high + b] * fx;
          sum[i++] += weight * (((1 - fy) * p + fy * q) * (1 - fz) + ((1 - fy) * r + fy * s) * fz);
        }
      }
    }
  }
  // R is the turbulent field, BA are offset copies for vector warping, and G
  // holds overlapping rounded lobes. Splat only the neighbourhood of each
  // lobe, wrapping all three axes for a continuous rolling edge.
  const data = new Uint8Array(4 * sum.length);
  const mask = size - 1;
  const offset = (x: number, y: number, z: number) => ((z & mask) * size + (y & mask)) * size + (x & mask);
  for (let i = 0; i < sum.length; i++) data[i * 4] = Math.round(sum[i] * 255);
  for (let i = 0; i < sum.length; i++) {
    const x = i % size, y = Math.floor(i / size) % size, z = Math.floor(i / (size * size));
    data[i * 4 + 2] = data[offset(x + 29, y + 17, z + 20) * 4];
    data[i * 4 + 3] = data[offset(x + 52, y + 40, z + 35) * 4];
  }
  for (let i = 0; i < 128; i++) {
    const x = rng.next() * size, y = rng.next() * size, z = rng.next() * size;
    const r = rng.range(7, 11);
    for (let c = Math.ceil(z - r); c <= z + r; c++)
      for (let b = Math.ceil(y - r); b <= y + r; b++)
        for (let a = Math.ceil(x - r); a <= x + r; a++) {
          const d = ((c - z) ** 2 + (b - y) ** 2 + (a - x) ** 2) / (r * r);
          if (d >= 1) continue;
          const j = 4 * offset(a, b, c) + 1;
          data[j] = Math.max(data[j], 255 * (1 - d));
        }
  }
  const tex = new T.Data3DTexture(data, size, size, size);
  tex.wrapR = tex.wrapT = tex.wrapS = T.RepeatWrapping;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export const density = { value: densityTexture() };

const box = new T.BoxGeometry(2, 2, 2);

export function volumeGeometry() {
  const geo = new T.InstancedBufferGeometry();
  geo.setAttribute('position', box.getAttribute('position'));
  geo.setIndex(box.index);
  geo.instanceCount = 0;
  return geo;
}

// Rasterize the far sides of each world-space box. Clip the integration
// interval to opaque depth, including when a camera is inside a plume.
// Isolated FX draws (no depth attachment) get the 1x1 empty texture.
export const volumeBounds = `
  varying vec3 center, extent, exitPoint;
`;

export const volumeRay = `
  ${volumeBounds}
  uniform mat4 projectionMatrix;
  uniform vec3 marine;
  uniform highp sampler2D fxDepth;
  uniform highp sampler3D density;

  float opaqueDistance(vec3 ray) {
    if(textureSize(fxDepth,0).x<=1) return 1e5;
    float z=texelFetch(fxDepth,ivec2(gl_FragCoord.xy),0).r;
    float distanceZ=projectionMatrix[3].z/(2.*z-1.+projectionMatrix[2].z);
    return distanceZ/(-(mat3(viewMatrix)*ray).z);
  }

  // Soften just the part of a cloud that would hide the marine. In the
  // shoulder camera a projected radius naturally expands with proximity.
  float sightline() {
    vec3 ray=normalize(exitPoint-cameraPosition);
    vec3 hero=marine-cameraPosition;
    // At eye height in first-person the suit is hidden. Otherwise its
    // projected radius would suppress every plume across the entire view.
    if(dot(hero,hero)<1.) return 1.;
    vec3 offset=hero-ray*max(dot(ray,hero),0.);
    return smoothstep(.16,1.96,dot(offset,offset));
  }

  // Local entry point and step vector in metres. The initial density probe
  // shifts the sampling phase with the cloud instead of with the screen.
  void rayInterval(float taps, out vec3 p, out vec3 stride) {
    vec3 ray=exitPoint-cameraPosition;
    float last=length(ray);
    ray/=last;
    last=min(last,opaqueDistance(ray));
    vec3 safe=mix(vec3(1e-6),ray,greaterThan(abs(ray),vec3(1e-6)));
    vec3 nearFace=(center-cameraPosition)/safe-extent/abs(safe);
    float first=max(0.,max(nearFace.x,max(nearFace.y,nearFace.z)));
    // Clip away the empty corners of the proxy. This keeps samples in
    // the column itself even for a shallow view through the side.
    float d=dot(ray.xz,ray.xz);
    if(d>1e-6) {
      vec2 axis=center.xz-cameraPosition.xz;
      float closest=dot(axis,ray.xz)/d;
      vec2 offset=axis-closest*ray.xz;
      float width=extent.x*extent.x-dot(offset,offset);
      if(width<=0.) discard;
      float reach=sqrt(width/d);
      first=max(first,closest-reach);
      last=min(last,closest+reach);
    }
    if(last<=first) discard;
    p=(cameraPosition-center)+ray*first;
    stride=ray*((last-first)/taps);
    float phase=taps==1.?.5:.2+.6*texture(density,p/extent*11.7).r;
    p+=stride*phase;
  }
`;
