import { STRIDE, SH_TERMS } from "../data/layout.js";
import { unzipSync } from "three/addons/libs/fflate.module.js";

// Runs in the splat worker. Outputs the same layout as the PLY decoder.
export async function readSog(response, useSh) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const decoder = new TextDecoder();
  const archive = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const metaBytes = archive
    ? unzipSync(bytes, { filter: ({ name }) => name === "meta.json" })["meta.json"]
    : bytes;
  if (!metaBytes) throw new Error("SOG 压缩包缺少 meta.json");
  const meta = JSON.parse(decoder.decode(metaBytes));
  const { version, count, means, scales, quats, sh0 } = meta;
  if (version !== 2 && version !== 3) throw new Error(`不支持 SOG 版本 ${version}`);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("SOG 高斯数量无效");

  function numbers(values, length) {
    return Array.isArray(values) && values.length === length && values.every(Number.isFinite);
  }
  if (!numbers(means?.mins, 3) || !numbers(means?.maxs, 3) ||
      !numbers(scales?.codebook, 256) || !numbers(sh0?.codebook, 256)) {
    throw new Error("SOG 的位置范围或码本无效");
  }
  const shN = useSh ? meta.shN : undefined;
  const paletteTerms = shN ? [3, 8, 15, 24][shN.bands - 1] : 0;
  if (shN && (!Number.isInteger(shN.bands) || !paletteTerms || shN.bands > (version === 2 ? 3 : 4) ||
      !Number.isInteger(shN.count) || shN.count < 1 ||
      shN.count > (version === 2 ? 65536 : 16777216) || !numbers(shN.codebook, 256))) {
    throw new Error("SOG 的球谐调色板无效");
  }
  function files(property, size) {
    if (!Array.isArray(property?.files) || property.files.length !== size ||
        !property.files.every(name => typeof name === "string" && name.length > 0)) {
      throw new Error("SOG 的图像文件列表无效");
    }
    return property.files;
  }
  const names = [
    ...files(means, 2), ...files(scales, 1), ...files(quats, 1), ...files(sh0, 1),
    ...(shN ? files(shN, 2) : []),
  ];
  const entries = archive ? new Set(names) : null;
  const images = archive ? unzipSync(bytes, { filter: ({ name }) => entries.has(name) }) : null;
  const [low, high, scale, rotation, color, palette, labels] = await Promise.all(names.map(async name => {
    let image = images && Object.hasOwn(images, name) ? images[name] : null;
    if (!archive) {
      const file = await fetch(new URL(name, response.url));
      if (!file.ok) throw new Error(`读取 SOG 图像失败 ${name}，HTTP ${file.status}`);
      image = new Uint8Array(await file.arrayBuffer());
    }
    if (!image) throw new Error(`SOG 压缩包缺少 ${name}`);
    return readPixels(image, name);
  }));

  if (count > low.width * low.height ||
      [high, scale, rotation, color, ...(labels ? [labels] : [])].some(
        image => image.width !== low.width || image.height !== low.height
      ) ||
      (palette && (palette.width !== 64 * paletteTerms || palette.height < Math.ceil(shN.count / 64)))) {
    throw new Error("SOG 图像尺寸与元数据不匹配");
  }

  const scalesLinear = scales.codebook.map(value => Math.exp(value));
  const colors = sh0.codebook.map(value => 0.5 + 0.28209479177387814 * value);
  const splats = new Float32Array(count * STRIDE);
  // Both render paths currently evaluate up to degree 3.
  const shTerms = Math.min(paletteTerms, SH_TERMS);
  const sh = new Float32Array(count * shTerms * 3);
  for (let i = 0; i < count; i++) {
    const pixel = i * 4;
    const out = i * STRIDE;
    for (let axis = 0; axis < 3; axis++) {
      const channel = pixel + axis;
      const unit = ((high.data[channel] << 8) | low.data[channel]) / 65535;
      const value = means.mins[axis] + (means.maxs[axis] - means.mins[axis]) * unit;
      splats[out + axis] = Math.sign(value) * Math.expm1(Math.abs(value));
      splats[out + 3 + axis] = scalesLinear[scale.data[channel]];
      splats[out + 10 + axis] = colors[color.data[channel]];
    }
    readRotation(rotation.data, pixel, version, splats, out + 6);
    const alpha = color.data[pixel + 3];
    splats[out + 13] = version === 2 ? alpha / 255 : Math.min(1, (alpha / 204) ** 2);

    if (shTerms) {
      const label = labels.data[pixel] + (labels.data[pixel + 1] << 8) +
        (version === 3 ? labels.data[pixel + 2] << 16 : 0);
      if (label >= shN.count) throw new Error("SOG 球谐调色板索引越界");
      const first = label * paletteTerms * 4;
      for (let term = 0; term < shTerms; term++) {
        for (let channel = 0; channel < 3; channel++) {
          sh[(i * shTerms + term) * 3 + channel] = shN.codebook[palette.data[first + term * 4 + channel]];
        }
      }
    }
  }
  return { count, splats, sh, shTerms };
}

function readRotation(data, pixel, version, out, offset) {
  if (version === 2) {
    const mode = data[pixel + 3] - 252;
    if (mode < 0) throw new Error("SOG v2 四元数模式无效");
    let sum = 0;
    let channel = pixel;
    for (let component = 0; component < 4; component++) {
      if (component === mode) continue;
      const value = (data[channel++] / 255 - 0.5) * Math.SQRT2;
      out[offset + ((component + 3) % 4)] = value;
      sum += value * value;
    }
    out[offset + ((mode + 3) % 4)] = Math.sqrt(Math.max(0, 1 - sum));
    return;
  }
  const x = (data[pixel] - 128) / 127;
  const y = (data[pixel + 1] - 128) / 127;
  const z = (data[pixel + 2] - 128) / 127;
  const radius = Math.sqrt(x * x + y * y + z * z);
  const halfAngle = Math.PI * 0.5 * radius;
  const factor = radius > 0 ? Math.sin(halfAngle) / radius : 0;
  out[offset] = x * factor;
  out[offset + 1] = y * factor;
  out[offset + 2] = z * factor;
  out[offset + 3] = Math.cos(halfAngle);
}

async function readPixels(bytes, name) {
  // Canvas 2D premultiplies alpha and can change SOG codebook indices.
  if (typeof ImageDecoder === "undefined") {
    throw new Error("SOG 需要支持 WebCodecs ImageDecoder 的浏览器");
  }
  const isWebP = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (!isWebP && !isPng) throw new Error(`SOG 图像需要为 WebP 或 PNG：${name}`);
  const decoder = new ImageDecoder({
    data: bytes, type: isWebP ? "image/webp" : "image/png", colorSpaceConversion: "none",
  });
  try {
    const { image } = await decoder.decode();
    try {
      const { x, y, width, height } = image.visibleRect;
      const nativeRgb = /^(RGBA|RGBX|BGRA|BGRX)$/.test(image.format);
      const options = {
        rect: { x, y, width, height },
        layout: [{ offset: 0, stride: width * 4 }],
        ...(nativeRgb ? {} : { format: "RGBA" }),
      };
      const data = new Uint8Array(width * height * 4);
      await image.copyTo(data, options);
      if (nativeRgb && image.format.startsWith("BGR")) {
        for (let i = 0; i < data.length; i += 4) {
          const red = data[i + 2];
          data[i + 2] = data[i];
          data[i] = red;
        }
      }
      if (nativeRgb && image.format.endsWith("X")) {
        for (let i = 3; i < data.length; i += 4) data[i] = 255;
      }
      return { width, height, data };
    } finally {
      image.close();
    }
  } finally {
    decoder.close();
  }
}
