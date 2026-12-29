import { STRIDE, SH_TERMS } from "../data/layout.js";

export function readPly(buffer, useSh = true) {
  const header = readHeader(buffer);
  return { count: header.count, ...readSplats(buffer, header, useSh) };
}

function readHeader(buffer) {
  const prefix = new TextDecoder().decode(buffer.slice(0, 4096));
  const end = /^end_header\r?\n/m.exec(prefix);
  if (!end) throw new Error("找不到 PLY 文件头的结尾");

  const lines = prefix.slice(0, end.index).trimEnd().split(/\r?\n/)
    .filter(line => !/^(comment|obj_info)(\s|$)/.test(line));
  if (lines[0] !== "ply" || lines[1] !== "format binary_little_endian 1.0") {
    throw new Error("3DGS 解码器需要小端二进制 PLY");
  }

  const vertex = /^element vertex (\d+)$/.exec(lines[2]);
  if (!vertex) throw new Error("3DGS 解码器需要以 vertex 开头且只有 vertex 的 PLY");

  const offsets = {};
  let stride = 0;
  for (const line of lines.slice(3)) {
    const property = /^property float (\w+)$/.exec(line);
    if (!property) throw new Error("3DGS 解码器仅支持 float 顶点属性：" + line);
    offsets[property[1]] = stride;
    stride += 4;
  }

  // 注释可能是 UTF-8，记录按字节定位。
  const dataOffset = new TextEncoder().encode(prefix.slice(0, end.index + end[0].length)).byteLength;
  const count = Number(vertex[1]);
  if (!count || dataOffset + count * stride !== buffer.byteLength) {
    throw new Error("PLY 顶点记录长度不匹配");
  }
  for (const name of [
    "x", "y", "z", "scale_0", "scale_1", "scale_2",
    "rot_0", "rot_1", "rot_2", "rot_3", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
  ]) {
    if (offsets[name] === undefined) throw new Error("缺少顶点属性 " + name);
  }

  return { count, dataOffset, stride, offsets };
}

function readSplats(buffer, { count, dataOffset, stride, offsets }, useSh) {
  // DataView 可读取头部之后未对齐的 float32。
  const view = new DataView(buffer, dataOffset);
  const splats = new Float32Array(count * STRIDE);
  const termsPerChannel = Object.keys(offsets).filter((name) => name.startsWith("f_rest_")).length / 3;
  if (useSh && ![0, 3, 8, 15, 24].includes(termsPerChannel)) {
    throw new Error("PLY 的球谐系数数量无效");
  }
  const shTerms = useSh ? Math.min(termsPerChannel, SH_TERMS) : 0;
  const sh = new Float32Array(count * shTerms * 3);
  // PLY 按颜色通道存放，输出按每个基函数的 RGB 三项存放。
  const shOffsets = Array.from({ length: shTerms * 3 }, (_, i) => {
    const term = Math.floor(i / 3);
    const channel = i % 3;
    const offset = offsets["f_rest_" + (channel * termsPerChannel + term)];
    if (offset === undefined) throw new Error("PLY 的球谐系数不完整");
    return offset;
  });

  for (let i = 0; i < count; i++) {
    const record = i * stride;
    const out = i * STRIDE;

    splats[out] = view.getFloat32(record + offsets.x, true);
    splats[out + 1] = view.getFloat32(record + offsets.y, true);
    splats[out + 2] = view.getFloat32(record + offsets.z, true);

    splats[out + 3] = Math.exp(view.getFloat32(record + offsets.scale_0, true));
    splats[out + 4] = Math.exp(view.getFloat32(record + offsets.scale_1, true));
    splats[out + 5] = Math.exp(view.getFloat32(record + offsets.scale_2, true));

    // PLY 里的旋转按 wxyz 存放，调整为着色器使用的 xyzw。
    splats[out + 6] = view.getFloat32(record + offsets.rot_1, true);
    splats[out + 7] = view.getFloat32(record + offsets.rot_2, true);
    splats[out + 8] = view.getFloat32(record + offsets.rot_3, true);
    splats[out + 9] = view.getFloat32(record + offsets.rot_0, true);

    splats[out + 10] = 0.5 + 0.28209479177387814 * view.getFloat32(record + offsets.f_dc_0, true);
    splats[out + 11] = 0.5 + 0.28209479177387814 * view.getFloat32(record + offsets.f_dc_1, true);
    splats[out + 12] = 0.5 + 0.28209479177387814 * view.getFloat32(record + offsets.f_dc_2, true);
    const logit = view.getFloat32(record + offsets.opacity, true);
    splats[out + 13] = 1 / (1 + Math.exp(-logit));

    const shBase = i * shOffsets.length;
    for (let j = 0; j < shOffsets.length; j++) {
      sh[shBase + j] = view.getFloat32(record + shOffsets[j], true);
    }
  }

  return { splats, sh, shTerms };
}
