import * as THREE from "three/webgpu";
import { storage as storageNode } from "three/tsl";
import { createQuad } from "../quad.js";
import { QUADS_PER_INSTANCE } from "./layout.js";
import { PROJECT_WGSL } from "./project.wgsl.js";
import { SORT_WGSL } from "./sort.wgsl.js";
import { createProjectedMaterial } from "./material.js";
import { packGpuSplats } from "./pack.js";

export function createGpuBatch(renderer, adapter, minRadius, directSRGB, brightness) {
  const { device, release, getBuffer } = adapter;
  const geometry = createQuad(QUADS_PER_INSTANCE);
  const storage = (type, size) => storageNode(
    new THREE.StorageBufferAttribute(1, size, Uint32Array), type, 0
  ).toReadOnly();
  const order = storage("uvec2", 2);
  const projected = storage("uvec4", 4);
  const material = createProjectedMaterial(order, projected, brightness);
  const projection = device.createShaderModule({ label: "Meteor projection", code: PROJECT_WGSL });
  const sorting = device.createShaderModule({ label: "Meteor sort", code: SORT_WGSL });
  const pipelines = new Map();
  function stage(name, bindings, shift) {
    const key = name + (shift ?? "");
    if (!pipelines.has(key)) {
      const module = name === "project" ? projection : sorting;
      const constants = shift === undefined ? {} : { shift };
      if (name === "project") constants.directSRGB = Number(directSRGB);
      pipelines.set(key, device.createComputePipeline({
        label: "Meteor " + key, layout: "auto", compute: { module, entryPoint: name, constants },
      }));
    }
    const pipeline = pipelines.get(key);
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(bindings).map(([slot, value]) => ({
        binding: Number(slot), resource: value instanceof GPUBuffer ? { buffer: value } : value,
      })),
    });
    return (pass, groups, offset = 0) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      if (typeof groups === "number") pass.dispatchWorkgroups(groups);
      else pass.dispatchWorkgroupsIndirect(groups, offset);
    };
  }

  function validateCapacity(models) {
    const count = models.reduce((sum, model) => sum + model.count, 0);
    const terms = models.reduce((max, model) => Math.max(max, model.data.shTerms), 0);
    const maxSize = Math.max(count * 48, models.length * 96, Math.ceil(count / 256) * 256 * terms * 4);
    if (maxSize > device.limits.maxStorageBufferBindingSize ||
        maxSize > device.limits.maxBufferSize ||
        Math.ceil(count / 256) > device.limits.maxComputeWorkgroupsPerDimension) {
      throw new RangeError(`高斯数量超过当前 WebGPU 存储缓冲区限制（合计 ${count} 点）`);
    }
    return { count, terms };
  }

  let state;
  function rebuild(models) {
    const { count, terms } = validateCapacity(models);
    if (!count) return null;
    let base = 0;
    const entries = models.map(model => {
      const item = { model, data: model.data, base, matrix: new THREE.Matrix4() };
      base += model.count;
      return item;
    });
    const resources = [];
    function buffer(size, extra = 0) {
      const result = device.createBuffer({
        size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra,
      });
      resources.push(result);
      return result;
    }
    const { packed, coefficients } = packGpuSplats(entries, count, terms);
    const splats = buffer(packed.byteLength);
    const sh = buffer(coefficients.byteLength);
    device.queue.writeBuffer(splats, 0, packed);
    device.queue.writeBuffer(sh, 0, coefficients);
    const transforms = new Float32Array(entries.length * 24);
    const matrices = buffer(transforms.byteLength);
    const settings = new Float32Array(8);
    new Uint32Array(settings.buffer)[2] = count;
    new Uint32Array(settings.buffer)[4] = terms;
    settings[3] = minRadius;
    const params = buffer(settings.byteLength, GPUBufferUsage.UNIFORM);
    const a = buffer(count * 8);
    const histogram = buffer(Math.ceil(count / 1024) * 256 * 4);
    const totals = buffer(256 * 4);
    const dispatch = buffer(12, GPUBufferUsage.INDIRECT);
    // args[1] counts projected splats. draw[1] counts full instances;
    // draw[5] is outside drawIndexedIndirect's five arguments for diagnostics.
    const args = buffer(8);

    function output(node, length) {
      release(node.value);
      const attr = new THREE.StorageBufferAttribute(length, node.value.itemSize, Uint32Array);
      node.value = attr;
      return getBuffer(attr);
    }
    const instances = Math.ceil(count / QUADS_PER_INSTANCE);
    const quads = output(projected, count * 2);
    const b = output(order, instances * QUADS_PER_INSTANCE);
    const indirect = new THREE.IndirectStorageBufferAttribute(new Uint32Array([geometry.index.count,0,0,0,0,0]), 1);
    const draw = getBuffer(indirect);
    geometry.setIndirect(indirect);
    geometry.instanceCount = instances;
    const project = stage("project", {0:splats,1:sh,2:matrices,3:params,4:quads,5:a,6:args});
    const setup = stage("setup", {1:b,4:args,5:dispatch,6:draw});
    const prefix = stage("prefix", {2:histogram,3:totals,4:args});
    const passes = [0,8,16].map((shift, i) => {
      const src = i % 2 ? b : a, dst = i % 2 ? a : b;
      return {
        count: stage("histogram", {0:src,2:histogram,3:totals,4:args}, shift),
        scatter: stage("scatter", {0:src,1:dst,2:histogram,4:args}, shift),
      };
    });
    function compute() {
      device.queue.writeBuffer(matrices, 0, transforms);
      device.queue.writeBuffer(params, 0, settings);
      const encoder = device.createCommandEncoder({label:"Meteor splats"});
      encoder.clearBuffer(args, 4, 4);
      let pass = encoder.beginComputePass();
      project(pass, Math.ceil(count / 256));
      setup(pass, 1);
      pass.end();
      for (const step of passes) {
        encoder.clearBuffer(totals);
        pass = encoder.beginComputePass();
        step.count(pass, dispatch);
        prefix(pass, 256);
        step.scatter(pass, dispatch);
        pass.end();
      }
      device.queue.submit([encoder.finish()]);
    }
    function dispose() {
      geometry.dispose();
      geometry.instanceCount = 0;
      geometry.setIndirect(null);
      for (const resource of resources) resource.destroy();
      release(indirect);
      release(order.value);
      release(projected.value);
      order.value = new THREE.StorageBufferAttribute(1, 2, Uint32Array);
      projected.value = new THREE.StorageBufferAttribute(1, 4, Uint32Array);
    }
    return { entries, transforms, settings, compute, dispose };
  }

  const view = new THREE.Matrix4(), proj = new THREE.Matrix4();
  const modelView = new THREE.Matrix4(), mvp = new THREE.Matrix4();
  const eye = new THREE.Vector3(), size = new THREE.Vector2();
  function prepare(models, camera) {
    let changed = !state || state.entries.length !== models.length ||
      models.some((model,i) => state.entries[i].model !== model || state.entries[i].data !== model.data);
    if (changed) {
      if (state) state.dispose();
      else if (models.length) geometry.dispose();
      state = null;
      state = rebuild(models);
    }
    if (!state) return;
    const { entries, transforms, settings } = state;
    const target = renderer.getRenderTarget();
    if (target) size.set(target.width, target.height);
    else renderer.getDrawingBufferSize(size);
    if (!view.equals(camera.matrixWorldInverse) || !proj.equals(camera.projectionMatrix) ||
        settings[0] !== size.x || settings[1] !== size.y) {
      view.copy(camera.matrixWorldInverse);
      proj.copy(camera.projectionMatrix);
      size.toArray(settings);
      changed = true;
    }
    let dirty = changed;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i], world = entry.model.matrixWorld;
      if (!changed && world.equals(entry.matrix)) continue;
      entry.matrix.copy(world);
      const offset = i * 24;
      modelView.multiplyMatrices(view, world);
      mvp.multiplyMatrices(proj, modelView).toArray(transforms, offset);
      const m = modelView.elements;
      for (let j = 0; j < 4; j++) transforms[offset+20+j] = -m[4*j+2];
      eye.setFromMatrixPosition(modelView.invert()).toArray(transforms, offset+16);
      transforms[offset+19] = entry.data.shTerms;
      dirty = true;
    }
    if (dirty) state.compute();
  }
  function dispose() {
    if (state) state.dispose();
    else geometry.dispose();
    state = null;
    release(order.value);
    release(projected.value);
    material.dispose();
  }
  return { geometry, material, prepare, dispose, validateCapacity };
}
