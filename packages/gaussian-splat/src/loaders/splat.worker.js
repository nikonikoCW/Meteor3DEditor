import { readPly } from "./ply.js";
import { readSog } from "./sog.js";

self.onmessage = async ({ data: { url, format, useSh } }) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("读取高斯模型失败，HTTP " + response.status);
    const data = format === "sog"
      ? await readSog(response, useSh)
      : readPly(await response.arrayBuffer(), useSh);
    self.postMessage(data, [data.splats.buffer, data.sh.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};
