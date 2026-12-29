import { DataUtils } from "three/webgpu";
import { STRIDE } from "../../data/layout.js";

// Keep position and scale in float32. Pack rotation and RGBA as pairs of
// half floats. A shared per-splat scale preserves outlying SH coefficients.
// Within each group of 256, consecutive GPU lanes read consecutive SH words.
export function packGpuSplats(entries, count, terms) {
  const shWords = terms ? Math.ceil(count / 256) * 256 * terms : 1;
  const coefficients = new Uint32Array(shWords);
  const floats = new Float32Array(count * 12);
  const packed = new Uint32Array(floats.buffer);
  const half = DataUtils.toHalfFloat;
  for (let model = 0; model < entries.length; model++) {
    const { data, base } = entries[model];
    const { splats, sh, shTerms } = data;
    for (let i = 0; i < data.count; i++) {
      const index = base + i, p = index * 12, from = i * STRIDE;
      floats[p] = splats[from];
      floats[p+1] = splats[from+1];
      floats[p+2] = splats[from+2];
      floats[p+3] = model;
      floats[p+4] = splats[from+3];
      floats[p+5] = splats[from+4];
      floats[p+6] = splats[from+5];
      for (let j = 0; j < 4; j++) {
        const offset = from + 6 + j * 2;
        packed[p+8+j] = half(splats[offset]) | (half(splats[offset+1]) << 16);
      }
      if (!shTerms) continue;
      const start = i * shTerms * 3;
      let peak = 0;
      for (let j = start; j < start + shTerms * 3; j++) peak = Math.max(peak, Math.abs(sh[j]));
      if (peak === 0) continue;
      const factor = 511 / peak;
      floats[p+7] = peak / 511;
      let dst = (index & ~255) * terms + (index & 255);
      for (let k = 0; k < shTerms; k++, dst += 256) {
        const j = start + k * 3;
        // Offset to positive values before integer truncation. The low 10
        // bits are the two's-complement representation of the rounded value.
        const r = (sh[j] * factor + 1024.5) & 1023;
        const g = (sh[j+1] * factor + 1024.5) & 1023;
        const b = (sh[j+2] * factor + 1024.5) & 1023;
        coefficients[dst] = r | (g << 10) | (b << 20);
      }
    }
  }
  return { packed, coefficients };
}
