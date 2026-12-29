import { NodeMaterial } from "three/webgpu";
import {
  Fn, If, attribute, cameraNear, cameraProjectionMatrix, ivec2, mat4,
  positionGeometry, sRGBTransferEOTF, varying, varyingProperty, vec2, vec3, vec4,
} from "three/tsl";
import { SH_TERMS } from "../../data/layout.js";
import { SPLATS_PER_ROW } from "./layout.js";

function evaluateSh(shTexture, terms, column, row, direction) {
  const { x, y, z } = direction;
  const xx = x.mul(x).toVar(), yy = y.mul(y).toVar(), zz = z.mul(z).toVar();
  // PLY 的真实球谐基函数，按 SH1（3 项）、SH2（5 项）、SH3（7 项）的顺序。
  const basis = [
    y.mul(-0.488602512), z.mul(0.488602512), x.mul(-0.488602512),
    x.mul(y).mul(1.092548431),
    y.mul(z).mul(-1.092548431),
    zz.mul(2).sub(xx).sub(yy).mul(0.315391565),
    x.mul(z).mul(-1.092548431),
    xx.sub(yy).mul(0.546274215),
    y.mul(xx.mul(3).sub(yy)).mul(-0.590043590),
    x.mul(y).mul(z).mul(2.890611443),
    y.mul(zz.mul(4).sub(xx).sub(yy)).mul(-0.457045799),
    z.mul(zz.mul(2).sub(xx.mul(3)).sub(yy.mul(3))).mul(0.373176333),
    x.mul(zz.mul(4).sub(xx).sub(yy)).mul(-0.457045799),
    z.mul(xx.sub(yy)).mul(1.445305721),
    x.mul(xx.sub(yy.mul(3))).mul(-0.590043590),
  ];
  const start = column.mul(SH_TERMS).toVar();
  const color = vec3(0).toVar();
  const addBand = (from, to) => {
    for (let i = from; i < to; i++) {
      const coeff = shTexture.load(ivec2(start.add(i), row)).rgb;
      color.addAssign(coeff.mul(basis[i]));
    }
  };
  addBand(0, 3);
  If(terms.greaterThanEqual(8), () => addBand(3, 8));
  If(terms.greaterThanEqual(15), () => addBand(8, 15));
  return color;
}

export function createSplatMaterial(splatTexture, shTexture, transformTexture, brightness) {
  const material = new NodeMaterial();
  material.transparent = true;
  material.depthWrite = false;
  const rgba = varyingProperty("vec4", "splatRgba");
  const local = varying(positionGeometry.xy.mul(3));

  // 顶点着色器。先将高斯的三条主轴投影，再用二维协方差撑开四边形。
  material.vertexNode = Fn(() => {
    const index = attribute("splatIndex", "uint").toVar();
    const splatColumn = index.bitAnd(SPLATS_PER_ROW - 1).toVar();
    const column = splatColumn.mul(4).toVar();
    const row = index.div(SPLATS_PER_ROW).toVar();
    const load = (offset) => splatTexture.load(ivec2(column.add(offset), row));
    const source = load(0).toVar();
    const center = source.xyz;
    const modelIndex = source.w;
    const model = (offset) => transformTexture.load(ivec2(offset, modelIndex));
    const modelView = mat4(model(0), model(1), model(2), model(3));
    const mvp = cameraProjectionMatrix.mul(modelView).toVar();
    const clip = mvp.mul(vec4(center, 1)).toVar();
    const safeW = clip.w.max(cameraNear);
    const ndc = clip.xy.div(safeW).toVar();

    // 中心离视野太远时跳过形状和颜色计算，避免异常椭圆盖满画面。
    const visible = clip.w.greaterThan(cameraNear)
      .and(ndc.x.abs().lessThan(1.4))
      .and(ndc.y.abs().lessThan(1.4));
    const projectedCorner = vec4(2, 2, 2, 1).toVar();
    If(visible, () => {
      const scale = load(1).xyz.toVar();
      const rotation = load(2).normalize().toVar();
      const base = load(3).toVar();
      const rgb = base.rgb.toVar();
      const eye = model(4).toVar();
      If(eye.w.greaterThan(0), () => {
        const direction = center.sub(eye.xyz).normalize().toVar();
        rgb.addAssign(evaluateSh(shTexture, eye.w, splatColumn, row, direction));
      });
      rgba.assign(vec4(sRGBTransferEOTF(rgb.max(0)).mul(brightness), base.a));

      function projectAxis(axis) {
        // 四元数旋转。w=0 表示这是一条方向向量，平移不影响它。
        const t = rotation.xyz.cross(axis).mul(2).toVar();
        const rotated = axis.add(t.mul(rotation.w)).add(rotation.xyz.cross(t));
        const delta = mvp.mul(vec4(rotated, 0)).toVar();
        // 透视除法的导数，得到中心附近主轴在屏幕上的偏移。
        return delta.xy.sub(ndc.mul(delta.w)).div(safeW).toVar();
      }

      const a = projectAxis(vec3(scale.x, 0, 0));
      const b = projectAxis(vec3(0, scale.y, 0));
      const c = projectAxis(vec3(0, 0, scale.z));
      const dx = vec3(a.x, b.x, c.x).toVar();
      const dy = vec3(a.y, b.y, c.y).toVar();

      // 二维协方差的 Cholesky 分解，把单位圆变成对应的椭圆。
      const xx = dx.dot(dx).max(1e-12);
      const yy = dy.dot(dy);
      const l00 = xx.sqrt().toVar();
      const l10 = dx.dot(dy).div(l00).toVar();
      const l11 = yy.sub(l10.mul(l10)).max(0).sqrt();
      const corner = positionGeometry.xy.mul(3);
      const offset = vec2(l00.mul(corner.x), l10.mul(corner.x).add(l11.mul(corner.y)));

      projectedCorner.assign(vec4(clip.xy.add(offset.mul(clip.w)), clip.zw));
    });
    return projectedCorner;
  })();

  // 片元着色器。透明度从中心向外按高斯函数衰减。
  material.fragmentNode = Fn(() => {
    const r2 = local.dot(local).toVar();
    r2.greaterThan(9).discard();
    const alpha = rgba.a.mul(r2.mul(-0.5).exp());
    return vec4(rgba.rgb, alpha);
  })();

  return material;
}
