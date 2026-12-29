import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { SplatMesh } from "./SplatMesh.js";
import { createGpuAdapter } from "./render/gpu/ThreeGPUAdapter.js";
import { createGpuBatch } from "./render/gpu/batch.js";
import { createCpuBatch } from "./render/cpu/batch.js";

/** 一个场景放一个实例，借用页面已有的 Three.js WebGPURenderer。 */
export class GaussianSplatRenderer extends THREE.Mesh {
  #renderer;
  #batch;
  #brightness;
  #models = [];

  // WebGPU 初始化后默认走计算着色器。设 gpuSort: false 可使用原始 CPU 路径。
  // minPixelRadius 为屏幕空间半径阈值（物理像素），设为 0 可保留亚像素高斯。
  // directSRGB 仅用于独立查看器，需配合 LinearSRGBColorSpace 直出画布。
  constructor({ renderer, gpuSort = true, minPixelRadius = 1, directSRGB = false }) {
    if (!renderer?.isWebGPURenderer) {
      throw new TypeError("请传入现有的 Three.js WebGPURenderer");
    }
    if (!Number.isFinite(minPixelRadius) || minPixelRadius < 0) {
      throw new RangeError("minPixelRadius 必须为非负有限数值");
    }
    const adapter = gpuSort && createGpuAdapter(renderer);
    if (directSRGB && (!adapter ||
        renderer.outputColorSpace !== THREE.LinearSRGBColorSpace)) {
      throw new Error("directSRGB 需要已初始化的 WebGPU 和 LinearSRGBColorSpace 输出");
    }
    const brightness = uniform(1);
    const batch = adapter
      ? createGpuBatch(renderer, adapter, minPixelRadius, directSRGB, brightness)
      : createCpuBatch(brightness);
    super(batch.geometry, batch.material);
    this.#renderer = renderer;
    this.#batch = batch;
    this.#brightness = brightness;
    this.frustumCulled = false;
    this.layers.enableAll();
  }

  /** 整体 RGB 亮度。1 保留原始颜色，0 为全黑，透明度不变。 */
  get brightness() { return this.#brightness.value; }
  set brightness(value) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError("brightness 必须为非负有限数值");
    }
    this.#brightness.value = value;
  }

  // 加入场景前检查总容量，包含之后可能被重新显示的模型。
  validateAddition(scene, model) {
    if (!this.#batch?.validateCapacity) return;
    const models = [model];
    scene.traverse(object => {
      if (object instanceof SplatMesh && object.count && object !== model) models.push(object);
    });
    this.#batch.validateCapacity(models);
  }

  // Three.js 在提交这个 Mesh 的绘制之前调用。页面照常调用 renderer.render()。
  onBeforeRender(renderer, scene, camera) {
    if (renderer !== this.#renderer || !this.#batch) return;
    const models = this.#models;
    models.length = 0;
    scene.traverseVisible((object) => {
      if (object instanceof SplatMesh && object.count && camera.layers.test(object.layers)) {
        models.push(object);
      }
    });
    this.#batch.prepare(models, camera);
    models.length = 0;
  }

  dispose() {
    this.#batch?.dispose();
    this.#batch = null;
    this.removeFromParent();
  }
}
