import { NodeMaterial } from "three/webgpu";
import { Fn, varyingProperty, positionGeometry, vec2, vec4, unpackHalf2x16, uintBitsToFloat, instanceIndex, uint } from "three/tsl";
import { QUADS_PER_INSTANCE } from "./layout.js";

// Vertex pulling avoids a full-size gather pass and two copies of every quad.
export function createProjectedMaterial(order, projected, brightness) {
  const material = new NodeMaterial();
  material.transparent = true;
  material.depthWrite = false;
  const uv = varyingProperty("vec2", "splatUV");
  const rgba = varyingProperty("vec4", "splatColor");
  material.vertexNode = Fn(() => {
    const index = instanceIndex.mul(uint(QUADS_PER_INSTANCE)).add(uint(positionGeometry.z));
    const pair = order.element(index).toVar();
    const slot = pair.y.mul(uint(2)).toVar();
    const clip = uintBitsToFloat(projected.element(slot)).toVar();
    const packed = projected.element(slot.add(uint(1))).toVar();
    const a = unpackHalf2x16(packed.x).toVar();
    const b = unpackHalf2x16(packed.y).toVar();
    const corner = positionGeometry.xy.mul(b.y).toVar();
    uv.assign(corner);
    const color = vec4(unpackHalf2x16(packed.z), unpackHalf2x16(packed.w)).toVar();
    rgba.assign(vec4(color.rgb.mul(brightness), color.a));
    const offset = a.mul(corner.x).add(vec2(a.y.negate(),a.x).mul(b.x.mul(corner.y)));
    return pair.x.equal(uint(0)).select(vec4(2,2,2,1), vec4(clip.xy.add(offset.mul(clip.w)), clip.zw));
  })();
  material.fragmentNode = Fn(() => {
    const r2 = uv.dot(uv).toVar();
    r2.greaterThan(9).discard();
    const alpha = rgba.a.mul(r2.mul(-0.5).exp());
    return vec4(rgba.rgb, alpha);
  })();
  return material;
}
