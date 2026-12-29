// Three r188：计算管线必须写入 Three.js 实际用于绘制的同一组 GPUBuffer。
// 所有对 Three.js WebGPU 后端内部接口的访问集中在这里。
export function createGpuAdapter(renderer) {
  const backend = renderer.backend;
  if (!backend?.device) return null;

  function getBuffer(attribute) {
    if (attribute.isIndirectStorageBufferAttribute) {
      backend.createIndirectStorageAttribute(attribute);
    } else {
      backend.createStorageAttribute(attribute);
    }
    return backend.get(attribute).buffer;
  }

  function release(attribute) {
    attribute.dispose();
    // 首帧绘制前释放时，Three.js 还没有注册 attribute 的 dispose 监听器。
    if (backend.has(attribute) && backend.get(attribute).buffer) {
      backend.destroyAttribute(attribute);
    }
  }

  return { device: backend.device, getBuffer, release };
}
