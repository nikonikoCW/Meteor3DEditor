import { STRIDE } from "../../data/layout.js";

const RADIX = 65536;

export function createSorter(orderAttribute) {
  const order = orderAttribute.array;
  const depth = new Float32Array(order.length);
  const keys = new Uint32Array(depth.buffer);
  const temp = new Uint32Array(order.length);
  const low = new Uint32Array(RADIX);
  const high = new Uint32Array(RADIX);

  return (entries) => {
    low.fill(0);
    high.fill(0);
    // 所有模型的中心统一换算到相机深度，再共享同一份排序结果。
    for (const { data, base, depth: [x, y, z, offset] } of entries) {
      const points = data.splats;
      for (let i = 0; i < data.count; i++) {
        const p = i * STRIDE;
        const index = base + i;
        depth[index] = points[p] * x + points[p + 1] * y + points[p + 2] * z + offset;
        const bits = keys[index];
        const key = (bits ^ ((bits >>> 31) ? 0xffffffff : 0x80000000)) >>> 0;
        keys[index] = key;
        low[key & 0xffff]++;
        high[key >>> 16]++;
      }
    }

    // 两轮稳定基数排序。先排低 16 位，再排高 16 位。
    let lowOffset = 0;
    let highOffset = 0;
    for (let i = 0; i < RADIX; i++) {
      const lowCount = low[i];
      const highCount = high[i];
      low[i] = lowOffset;
      high[i] = highOffset;
      lowOffset += lowCount;
      highOffset += highCount;
    }
    for (let i = 0; i < order.length; i++) temp[low[keys[i] & 0xffff]++] = i;
    for (const index of temp) order[high[keys[index] >>> 16]++] = index;
    orderAttribute.needsUpdate = true;
  };
}
