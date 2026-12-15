import * as THREE from 'three';

export const DECAL_LAYER = 2;

// Allocate the color stream before the first draw so the first impact can't
// change the shader variant. Empty slots aren't drawn.
export function preparePool(mesh: THREE.InstancedMesh) {
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
}

// Merge edits until Three consumes the range. Multiple simulation ticks
// can precede one draw, including when a ring buffer wraps around.
export function changed(attr: THREE.InstancedBufferAttribute, first: number, count = 1) {
  if (!count) return;
  const start = first * attr.itemSize;
  const end = start + count * attr.itemSize;
  const range = attr.updateRanges[0];
  if (range) {
    const right = Math.max(end, range.start + range.count);
    range.start = Math.min(start, range.start);
    range.count = right - range.start;
  } else attr.addUpdateRange(start, end - start);
  attr.needsUpdate = true;
}
