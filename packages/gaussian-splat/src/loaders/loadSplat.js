import createSplatWorker from "./createSplatWorker.js";

export async function loadSplat(url, format, useSh, signal) {
  if (!url) throw new TypeError("SplatMesh 需要 PLY 或 SOG 的 URL");
  const source = new URL(url, document.baseURI);
  format ??= /\.(sog|json|zip)$/i.test(source.pathname) ? "sog" : "ply";
  if (format !== "sog" && format !== "ply") throw new TypeError("format 必须为 ply 或 sog");
  signal.throwIfAborted();

  const worker = createSplatWorker();
  let cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = (event) => reject(new Error(event.message || "无法启动高斯模型 Worker"));
      worker.onmessageerror = () => reject(new Error("无法读取高斯模型 Worker 的消息"));
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.postMessage({ url: source.href, format, useSh: Boolean(useSh) });
    });
  } finally {
    signal.removeEventListener("abort", cancel);
    worker.terminate();
  }
}
