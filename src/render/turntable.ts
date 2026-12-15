import * as T from 'three';
import { Rng } from '../core/rng';
import { part, spindle } from './kit';

// The recessed track of the foundry turntable. A single indexed mesh carries
// its steel bed, bevels, bronze race, individual shoes and damaged inserts.
// Keep the highest lip below the combat decals.
export function turntable(root: T.Group, kit: T.Group) {
  const pos: number[] = [],
    colors: number[] = [],
    faces: number[] = [];
  const rng = new Rng(8742);
  const sector = (
    start: number,
    end: number,
    steps: number,
    profile: number[][],
    color: number,
    tone = 1,
  ) => {
    const shade = new T.Color(color).multiplyScalar(tone);
    const stride = profile.length;
    for (let i = 0; i <= steps; i++) {
      const a = T.MathUtils.lerp(start, end, i / steps);
      for (let j = 0; j < stride; j++) {
        const [radius, y, value] = profile[j];
        const k = pos.length / 3;
        pos.push(Math.cos(a) * radius, y, Math.sin(a) * radius);
        colors.push(shade.r * value, shade.g * value, shade.b * value);
        if (i * j !== 0) faces.push(k - stride - 1, k - 1, k, k - stride - 1, k, k - stride);
      }
    }
  };
  const arc = Math.PI / 12;
  for (let i = 0; i < 24; i++) {
    const a = arc * i;
    const tone = rng.range(0.61, 1.3);
    const worn = i === 4 || i === 15 || i === 22;
    sector(
      a,
      a + arc,
      7,
      [
        [4.81, 0.001, 0.36],
        [4.83, 0.012, 1.4],
        [4.91, 0.013, 0.96],
        [4.94, 0.004, 0.32],
        [5.52, 0.004, 0.37],
        [5.57, 0.013, 1.1],
        [5.63, 0.011, 1.3],
        [5.65, 0.001, 0.46],
      ],
      0x625e55,
      tone,
    );
    sector(
      a + 0.003,
      a + arc - 0.003,
      7,
      [
        [4.963, 0.005, 0.22],
        [4.992, 0.016, 1.37],
        [5.11, 0.017, 0.97],
        [5.14, 0.009, 0.52],
        [5.32, 0.009, 0.64],
        [5.34, 0.017, 1.16],
        [5.46, 0.017, 0.87],
        [5.49, 0.005, 0.25],
      ],
      0x535f69,
      tone,
    );
    if (worn) {
      for (let j = 1; j < 11; j++) {
        const v = a + (j * arc) / 11;
        sector(
          v - 0.007,
          v + 0.007,
          1,
          [
            [5.125, 0.009, 0.49],
            [5.15, 0.016, 1.1],
            [5.32, 0.016, 0.68],
            [5.336, 0.009, 0.4],
          ],
          0x392d28,
        );
      }
    } else {
      sector(
        a + 0.016,
        a + arc - 0.016,
        6,
        [
          [5.18, 0.01, 0.58],
          [5.19, 0.018, 1.5],
          [5.27, 0.018, 0.95],
          [5.28, 0.01, 0.43],
        ],
        0x9a6f49,
        tone,
      );
    }
    for (const sign of [-1, 1]) {
      const r = 5.227 + sign * 0.173;
      const t = a + arc * 0.5 + sign * 0.087;
      spindle(kit, 0x211c1a, r * Math.cos(t), 0.018, r * Math.sin(t), 0.062, 0.009);
      spindle(kit, 0x93867a, r * Math.cos(t), 0.024, r * Math.sin(t), 0.037, 0.008);
    }
    // Uneven dark plunge marks and retaining tabs at the outer circumference.
    if (i % 3 === 0)
      sector(
        a + 0.031,
        a + arc - 0.031,
        5,
        [
          [5.678, 0.002, 0.21],
          [5.691, 0.016, 1.13],
          [5.837, 0.016, 0.72],
          [5.883, 0.001, 0.26],
        ],
        0x776a57,
        tone,
      );
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.67, roughness: 0.48 });
  part(root, g, mat, 0, 0, 0).castShadow = false;
}
