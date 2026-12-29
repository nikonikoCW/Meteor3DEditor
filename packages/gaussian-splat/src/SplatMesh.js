import { Box3, Color, Matrix4, Object3D, Quaternion, Vector3 } from "three/webgpu";
import { STRIDE } from "./data/layout.js";
import { loadSplat } from "./loaders/loadSplat.js";

/**
 * 支持 PLY、.sog 和 SOG meta.json。位置、旋转和缩放沿用 Object3D。
 * 无扩展名或 Blob URL 可通过 format 指定 "ply" 或 "sog"。
 */
export class SplatMesh extends Object3D {
  #controller = new AbortController();
  #data = null;

  constructor({ url, useSh = true, format }) {
    super();
    this.initialized = this.#load(url, useSh, format);
  }

  get data() {
    return this.#data;
  }

  get count() {
    return this.#data?.count ?? 0;
  }

  get shDegree() {
    return Math.sqrt((this.#data?.shTerms ?? 0) + 1) - 1;
  }

  /** 在模型局部空间遍历。回调参数对象会复用，需要留存时请 clone()。 */
  forEachSplat(callback) {
    if (!this.#data) throw new Error("请在 SplatMesh 初始化完成后、释放前访问数据");
    const { splats, count } = this.#data;
    const center = new Vector3(), scale = new Vector3();
    const rotation = new Quaternion(), color = new Color();
    for (let i = 0; i < count; i++) {
      const offset = i * STRIDE;
      center.fromArray(splats, offset);
      scale.fromArray(splats, offset + 3);
      rotation.fromArray(splats, offset + 6).normalize();
      color.fromArray(splats, offset + 10);
      callback(i, center, scale, rotation, splats[offset + 13], color);
    }
  }

  /** 与 Core 现有的中心偏移规则一致，false 时包含旋转后的一倍尺度盒。 */
  getBoundingBox(centersOnly = true) {
    const box = new Box3();
    const matrix = new Matrix4();
    const extent = new Vector3(), point = new Vector3();
    this.forEachSplat((_i, center, scale, rotation) => {
      if (centersOnly) {
        box.expandByPoint(center);
        return;
      }
      // abs(R) * scale 等价于旋转八个角点后取轴对齐边界。
      const m = matrix.makeRotationFromQuaternion(rotation).elements;
      const { x, y, z } = scale;
      extent.set(
        Math.abs(m[0]) * x + Math.abs(m[4]) * y + Math.abs(m[8]) * z,
        Math.abs(m[1]) * x + Math.abs(m[5]) * y + Math.abs(m[9]) * z,
        Math.abs(m[2]) * x + Math.abs(m[6]) * y + Math.abs(m[10]) * z,
      );
      box.expandByPoint(point.subVectors(center, extent));
      box.expandByPoint(point.addVectors(center, extent));
    });
    return box;
  }

  /** 仅供相机取景，极端尺度或离群点不应把主体推到远裁剪面外。 */
  getFocusBox(bounds = this.getBoundingBox(false)) {
    if (this.count < 256) return bounds;
    const axes = [[], [], []];
    const { splats } = this.#data;
    const step = STRIDE * Math.ceil(this.count / 4096);
    for (let i = 0; i < splats.length; i += step) {
      if (splats[i + 13] < 0.12) continue;
      for (let j = 0; j < 3; j++) axes[j].push(splats[i + j]);
    }
    const n = axes[0].length;
    if (n < 100) return bounds;
    const trim = Math.floor(n * 0.01);
    const body = new Box3();
    axes.forEach((values, axis) => {
      values.sort((a, b) => a - b);
      body.min.setComponent(axis, values[trim]);
      body.max.setComponent(axis, values[n - 1 - trim]);
    });
    const size = body.getSize(new Vector3()).length();
    return size > 0 && bounds.getSize(new Vector3()).length() > size * 4 ? body : bounds;
  }

  async #load(url, useSh, format) {
    const { signal } = this.#controller;
    const data = await loadSplat(url, format, useSh, signal);
    signal.throwIfAborted();
    this.#data = data;
    return this;
  }

  dispose() {
    this.#controller.abort();
    this.#data = null;
    this.removeFromParent();
  }
}
