import * as THREE from "three/webgpu";
import { texture } from "three/tsl";
import { createQuad } from "../quad.js";
import { createSorter } from "./sort.js";
import { createSplatMaterial } from "./material.js";
import { STRIDE, SH_TERMS } from "../../data/layout.js";
import { SPLATS_PER_ROW } from "./layout.js";

export function createCpuBatch(brightness) {
  const geometry = createQuad();

  const splatTexture = texture(makeTexture(new Float32Array(4), 1, 1, THREE.FloatType));
  const shTexture = texture(makeTexture(new Uint16Array(4), 1, 1, THREE.HalfFloatType));
  const transformTexture = texture(makeTexture(new Float32Array(20), 5, 1, THREE.FloatType));
  const material = createSplatMaterial(splatTexture, shTexture, transformTexture, brightness);
  let entries = [];
  const viewMatrix = new THREE.Matrix4();
  const modelView = new THREE.Matrix4();
  const inverseModelView = new THREE.Matrix4();
  const localCamera = new THREE.Vector3();
  const orderAttribute = new THREE.InstancedBufferAttribute(new Uint32Array(1), 1);
  geometry.setAttribute("splatIndex", orderAttribute);
  let sort = createSorter(orderAttribute);
  let firstFrame = true;

  function rebuild(models) {
    const nextEntries = [];
    let count = 0;
    for (const model of models) {
      nextEntries.push({
        model,
        data: model.data,
        base: count,
        matrix: new THREE.Matrix4(),
        depth: new Float64Array(4),
      });
      count += model.count;
    }

    // 只有参与绘制的模型列表变化时，才重新打包静态数据。
    const nextSplats = createSplatTexture(nextEntries, count);
    const nextSh = createShTexture(nextEntries, count);
    const rows = Math.max(1, nextEntries.length);
    const nextTransforms = makeTexture(new Float32Array(rows * 20), 5, rows, THREE.FloatType);
    const nextOrder = new THREE.InstancedBufferAttribute(new Uint32Array(Math.max(1, count)), 1);
    nextOrder.setUsage(THREE.DynamicDrawUsage);
    const nextSort = createSorter(nextOrder);

    // 保留几何体对象，让 Three.js 继续使用同一个 Mesh 和材质。
    geometry.dispose();
    geometry.setAttribute("splatIndex", nextOrder);
    geometry.instanceCount = count;
    replaceTexture(splatTexture, nextSplats);
    replaceTexture(shTexture, nextSh);
    replaceTexture(transformTexture, nextTransforms);
    entries = nextEntries;
    sort = nextSort;
    firstFrame = true;
  }

  function prepare(models, camera) {
    if (models.length !== entries.length ||
        models.some((model, i) => model !== entries[i].model || model.data !== entries[i].data)) {
      rebuild(models);
    }
    if (!entries.length) return;

    const cameraChanged = firstFrame || !viewMatrix.equals(camera.matrixWorldInverse);
    if (cameraChanged) viewMatrix.copy(camera.matrixWorldInverse);
    const transforms = transformTexture.value.image.data;
    let transformsChanged = cameraChanged;
    let orderChanged = firstFrame;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const world = entry.model.matrixWorld;
      if (!cameraChanged && entry.matrix.equals(world)) continue;
      entry.matrix.copy(world);
      modelView.multiplyMatrices(viewMatrix, world);
      modelView.toArray(transforms, i * 20);
      localCamera.setFromMatrixPosition(inverseModelView.copy(modelView).invert()).toArray(transforms, i * 20 + 16);
      transforms[i * 20 + 19] = entry.data.shTerms;
      transformsChanged = true;

      // 视图矩阵的 Z 行把模型局部坐标映射到相机深度。
      // 相机平移会给所有点加上同一个深度偏移，排序时可以省掉这一项。
      const m = modelView.elements;
      const v = viewMatrix.elements;
      const offset = v[2] * world.elements[12] + v[6] * world.elements[13] + v[10] * world.elements[14];
      const d = entry.depth;
      if (d[0] !== m[2] || d[1] !== m[6] || d[2] !== m[10] || d[3] !== offset) {
        d[0] = m[2];
        d[1] = m[6];
        d[2] = m[10];
        d[3] = offset;
        orderChanged = true;
      }
    }
    if (transformsChanged) transformTexture.value.needsUpdate = true;
    if (orderChanged) sort(entries);
    firstFrame = false;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
    splatTexture.value.dispose();
    shTexture.value.dispose();
    transformTexture.value.dispose();
  }

  return { geometry, material, prepare, dispose };
}

function makeTexture(data, width, height, type) {
  const result = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, type);
  result.needsUpdate = true;
  return result;
}

function replaceTexture(node, next) {
  node.value.dispose();
  node.value = next;
}

function createSplatTexture(entries, count) {
  const width = SPLATS_PER_ROW * 4;
  const height = Math.max(1, Math.ceil(count / SPLATS_PER_ROW));
  const texels = new Float32Array(width * height * 4);

  for (const [modelIndex, { data, base }] of entries.entries()) {
    const { splats } = data;
    for (let i = 0; i < data.count; i++) {
      const from = i * STRIDE;
      const to = (base + i) * 16;
      texels.set(splats.subarray(from, from + 3), to);
      texels[to + 3] = modelIndex;
      texels.set(splats.subarray(from + 3, from + 6), to + 4);
      texels.set(splats.subarray(from + 6, from + 14), to + 8);
    }
  }
  return makeTexture(texels, width, height, THREE.FloatType);
}

function createShTexture(entries, count) {
  if (!entries.some(({ data }) => data.shTerms)) {
    return makeTexture(new Uint16Array(4), 1, 1, THREE.HalfFloatType);
  }
  const width = SPLATS_PER_ROW * SH_TERMS;
  const height = Math.ceil(count / SPLATS_PER_ROW);
  const texels = new Uint16Array(width * height * 4);
  for (const { data: { count, sh, shTerms }, base } of entries) {
    if (!shTerms) continue;
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < shTerms; j++) {
        const from = (i * shTerms + j) * 3;
        const to = ((base + i) * SH_TERMS + j) * 4;
        texels[to] = THREE.DataUtils.toHalfFloat(sh[from]);
        texels[to + 1] = THREE.DataUtils.toHalfFloat(sh[from + 1]);
        texels[to + 2] = THREE.DataUtils.toHalfFloat(sh[from + 2]);
      }
    }
  }
  return makeTexture(texels, width, height, THREE.HalfFloatType);
}
