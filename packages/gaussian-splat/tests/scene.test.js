import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Scene, Vector3 } from "three/webgpu";
import { GaussianSplatRenderer, SplatMesh } from "@meteor3d/gaussian-splat";

// 模拟浏览器消息边界，保留真实的模型生命周期、矩阵计算和排序。
globalThis.document = { baseURI: "https://example.org/models/" };
globalThis.Worker = class {
  postMessage(message) {
    this.message = message;
    globalThis.Worker.last = this;
    const splats = new Float32Array([0, 0, 0, 1, 2, 3, 0, 0, 1, 1, 1, 0, 0, 0.8]);
    queueMicrotask(() => this.onmessage({ data: { count: 1, splats, shTerms: 0, sh: new Float32Array() } }));
  }
  terminate() { this.terminated = true; }
};

test("模型使用局部包围盒，旋转影响范围，dispose 可重复调用", async () => {
  const model = new SplatMesh({ url: "meta.json?revision=2" });
  assert.equal(await model.initialized, model);
  assert.equal(Worker.last.message.format, "sog");
  assert.equal(Worker.last.terminated, true);
  model.position.x = 100;
  assert.deepEqual(model.getBoundingBox().min.toArray(), [0, 0, 0]);
  const box = model.getBoundingBox(false);
  assert.ok(box.max.distanceTo(new Vector3(2, 1, 3)) < 1e-6);
  assert.ok(box.min.distanceTo(new Vector3(-2, -1, -3)) < 1e-6);
  model.dispose();
  model.dispose();
  assert.equal(model.count, 0);
});

test("取消加载时终止 Worker，晚到的消息不能恢复模型", async () => {
  const model = new SplatMesh({ url: "demo.ply" });
  model.dispose();
  await assert.rejects(model.initialized, { name: "AbortError" });
  assert.equal(Worker.last.terminated, true);
  assert.equal(model.data, null);
});

test("CPU 跨模型排序跟随变换、显隐、相机图层以及模型移除", async () => {
  const renderer = { isWebGPURenderer: true };
  const batch = new GaussianSplatRenderer({ renderer, gpuSort: false });
  const scene = new Scene(), camera = new PerspectiveCamera();
  const a = new SplatMesh({ url: "a.ply" }), b = new SplatMesh({ url: "b.ply" });
  await Promise.all([a.initialized, b.initialized]);
  scene.add(a, b, batch);
  function order() {
    scene.updateMatrixWorld();
    batch.onBeforeRender(renderer, scene, camera);
    return [...batch.geometry.getAttribute("splatIndex").array.slice(0, batch.geometry.instanceCount)];
  }
  a.position.z = -2;
  b.position.z = -5;
  assert.deepEqual(order(), [1, 0]);
  a.position.z = -8;
  assert.deepEqual(order(), [0, 1]);
  a.visible = false;
  assert.deepEqual(order(), [0]);
  b.layers.set(2);
  assert.deepEqual(order(), []);
  camera.layers.enable(2);
  assert.deepEqual(order(), [0]);
  b.dispose();
  assert.deepEqual(order(), []);
  a.dispose();
  batch.dispose();
  assert.equal(scene.children.length, 0);
});

test("GPU 路径在分配缓冲区前报告容量超限", async () => {
  const device = { createShaderModule() {}, limits: { maxStorageBufferBindingSize: 64 } };
  const renderer = { isWebGPURenderer: true, backend: { device, has: () => false } };
  const batch = new GaussianSplatRenderer({ renderer });
  const scene = new Scene();
  const model = new SplatMesh({ url: "a.ply" });
  await model.initialized;
  scene.add(model, batch);
  assert.throws(() => batch.onBeforeRender(renderer, scene, new PerspectiveCamera()), /缓冲区限制/);
  model.dispose();
  batch.dispose();
});
