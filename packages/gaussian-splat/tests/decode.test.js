import test from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "three/addons/libs/fflate.module.js";
import { readPly } from "../src/loaders/ply.js";
import { readSog } from "../src/loaders/sog.js";
import { packGpuSplats } from "../src/render/gpu/pack.js";

function ply() {
  const fields = "x y z scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3 f_dc_0 f_dc_1 f_dc_2 opacity".split(" ");
  const sh = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  fields.push(...sh.map((_, i) => "f_rest_" + i));
  const header = new TextEncoder().encode([
    "ply", "format binary_little_endian 1.0", "comment 测试", "element vertex 1",
    ...fields.map(name => "property float " + name), "end_header", "",
  ].join("\r\n"));
  const bytes = new Uint8Array(header.length + fields.length * 4);
  bytes.set(header);
  const view = new DataView(bytes.buffer, header.length);
  [1, 2, -3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, ...sh]
    .forEach((value, i) => view.setFloat32(i * 4, value, true));
  return bytes.buffer;
}

test("PLY 解码按字节跳过 UTF-8 注释，转换四元数及球谐通道", () => {
  const data = readPly(ply());
  assert.deepEqual([...data.splats], [1, 2, -3, 1, 1, 1, 0, 0, 0, 1, 0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual([...data.sh], [1, 4, 7, 2, 5, 8, 3, 6, 9]);
  assert.equal(data.shTerms, 3);
  assert.equal(readPly(ply(), false).sh.length, 0);
  assert.throws(() => readPly(ply().slice(0, -1)), /长度不匹配/);
});

test("GPU 打包保留模型索引，跨 256 点边界正确写入球谐系数", () => {
  const data = readPly(ply());
  const first = { count: 256, splats: new Float32Array(256 * 14), shTerms: 0 };
  const { packed, coefficients } = packGpuSplats([{ data: first, base: 0 }, { data, base: 256 }], 257, 3);
  assert.deepEqual([...new Float32Array(packed.buffer, 256 * 48, 4)], [1, 2, -3, 1]);
  assert.equal(coefficients[0], 0);
  assert.equal(coefficients[256 * 3 + 256 * 2] >>> 20, 511);
});

test("SOG ZIP 仅接受带 meta.json 的容器，校验元数据版本", async () => {
  await assert.rejects(readSog(new Response(zipSync({})), true), /缺少 meta.json/);
  const archive = zipSync({ "meta.json": new TextEncoder().encode('{"version":1}') });
  await assert.rejects(readSog(new Response(archive), true), /不支持 SOG 版本/);
});
