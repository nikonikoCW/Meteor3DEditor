// 独立库与编辑器按需加载 Worker，单文件 SDK 构建时使用内联版本。
export default function createSplatWorker() {
  return new Worker(new URL("./splat.worker.js", import.meta.url), { type: "module" });
}
