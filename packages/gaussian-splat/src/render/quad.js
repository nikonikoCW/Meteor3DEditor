import * as THREE from "three/webgpu";

export function createQuad(batchSize = 1) {
  const geometry = new THREE.InstancedBufferGeometry();
  const vertices = [], indices = [];
  for (let i = 0; i < batchSize; i++) {
    vertices.push(-1,-1,i, 1,-1,i, 1,1,i, -1,1,i);
    const v = 4 * i;
    indices.push(v, v+1, v+2, v, v+2, v+3);
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.instanceCount = 0;
  return geometry;
}
