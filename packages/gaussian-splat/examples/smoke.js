import { PerspectiveCamera, Scene, WebGPURenderer } from "three/webgpu";
import { GaussianSplatRenderer, SplatMesh } from "../index.js";

// 两条交叉螺旋，各为一个独立的二进制 PLY，便于检查跨模型排序。
function helix(phase, color) {
  const count = 640;
  const fields = "x y z scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3 f_dc_0 f_dc_1 f_dc_2 opacity".split(" ");
  const header = [
    "ply", "format binary_little_endian 1.0", "element vertex " + count,
    ...fields.map(name => "property float " + name), "end_header", "",
  ].join("\n");
  const points = new Float32Array(count * fields.length);
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const a = t * Math.PI * 5 + phase;
    points.set([
      (t - 0.5) * 5, 0.8 * Math.sin(a), 0.8 * Math.cos(a),
      -2.8, -2.8, -2.8, 1, 0, 0, 0, ...color, -0.7,
    ], i * fields.length);
  }
  return URL.createObjectURL(new Blob([header, points]));
}

const output = document.querySelector("output");
async function run() {
  const mode = new URLSearchParams(location.search).get("mode") ?? "gpu";
  const canvas = document.querySelector("canvas");
  const renderer = new WebGPURenderer({ canvas, forceWebGL: mode === "gl" });
  await renderer.init();
  const scene = new Scene();
  const camera = new PerspectiveCamera(42, canvas.width / canvas.height, 0.1, 100);
  camera.position.z = 4.6;
  const gpu = mode === "gpu" && renderer.backend.isWebGPUBackend;
  const batch = new GaussianSplatRenderer({ renderer, gpuSort: gpu });
  const urls = [helix(0, [-1, 1.3, 1.5]), helix(Math.PI, [1.7, 0.2, -1])];
  const meshes = urls.map(url => new SplatMesh({ url, format: "ply" }));
  try {
    await Promise.all(meshes.map(mesh => mesh.initialized));
    scene.add(batch, ...meshes);
    renderer.render(scene, camera);
    const backend = renderer.backend.isWebGPUBackend ? "WebGPU" : "WebGL2";
    output.textContent = [backend, gpu ? "GPU 排序" : "CPU 排序",
      meshes.length + " 个模型", meshes[0].count + meshes[1].count + " 个高斯"].join("  ·  ");
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

run().catch(error => { output.textContent = error.stack || String(error); });
