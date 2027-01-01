// Keep Three r188 native backend access confined to this adapter.
export function skyDevice(renderer) {
    const backend = renderer?.backend;
    if (!backend?.isWebGPUBackend || !backend.device || !renderer.initRenderTarget) {
        throw new Error('当前设备未启用原生 WebGPU');
    }
    return backend.device;
}

export function skyTexture(renderer, target) {
    renderer.initRenderTarget(target);
    const texture = renderer.backend.get(target.texture)?.texture;
    if (!texture || texture.format !== 'rgba16float') throw new Error('无法创建半浮点天空纹理');
    return texture;
}
