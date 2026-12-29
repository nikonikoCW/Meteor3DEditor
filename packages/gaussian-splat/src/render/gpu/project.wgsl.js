// One compute invocation per Gaussian. All models share one compact draw list.
export const PROJECT_WGSL = /* wgsl */ `
override directSRGB: bool = false;
struct Splat { center: vec4f, scale: vec4f, packed: vec4u }
struct Model { mvp: mat4x4f, eye: vec4f, depth: vec4f }
struct Params { size: vec2f, count: u32, minRadius: f32, terms: u32 }
struct Quad { clip: vec4f, packed: vec4u }
@group(0) @binding(0) var<storage, read> splats: array<Splat>;
@group(0) @binding(1) var<storage, read> sh: array<u32>;
@group(0) @binding(2) var<storage, read> models: array<Model>;
@group(0) @binding(3) var<uniform> params: Params;
@group(0) @binding(4) var<storage, read_write> quads: array<Quad>;
@group(0) @binding(5) var<storage, read_write> pairs: array<vec2u>;
@group(0) @binding(6) var<storage, read_write> args: array<atomic<u32>>;

fn coeff(i: u32, j: u32) -> vec3f {
  let bits = sh[(i & ~255u)*params.terms + (i & 255u) + j*256u];
  return vec3f(bitcast<vec3i>(vec3u(bits)<<vec3u(22,12,2))>>vec3u(22));
}
fn harmonics(i: u32, d: vec3f, terms: f32) -> vec3f {
  let x = d.x; let y = d.y; let z = d.z;
  let xx = x*x; let yy = y*y; let zz = z*z;
  var c = 0.488602512 * (z*coeff(i,1u) - y*coeff(i,0u) - x*coeff(i,2u));
  if (terms >= 8.0) {
    c += 1.092548431*(x*y*coeff(i,3u) - y*z*coeff(i,4u) - x*z*coeff(i,6u))
       + 0.315391565*(2.0*zz-xx-yy)*coeff(i,5u) + 0.546274215*(xx-yy)*coeff(i,7u);
  }
  if (terms >= 15.0) {
    c += -0.590043590*(y*(3.0*xx-yy)*coeff(i,8u) + x*(xx-3.0*yy)*coeff(i,14u))
       + 2.890611443*x*y*z*coeff(i,9u)
       - 0.457045799*(4.0*zz-xx-yy)*(y*coeff(i,10u) + x*coeff(i,12u))
       + 0.373176333*z*(2.0*zz-3.0*(xx+yy))*coeff(i,11u)
       + 1.445305721*z*(xx-yy)*coeff(i,13u);
  }
  return c;
}
fn inverseRotate(q: vec4f, v: vec3f) -> vec3f {
  let t = 2.0 * cross(q.xyz, v);
  return v - q.w*t + cross(q.xyz,t);
}
var<workgroup> activeCount: atomic<u32>;
var<workgroup> baseIndex: u32;
@compute @workgroup_size(256)
fn project(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32) {
  let i = id.x;
  var quad: Quad;
  var key = 0u;
  var local = 0u;
  if (i < params.count) {
    let src = splats[i];
    let m = models[u32(src.center.w)];
    let p = vec4f(src.center.xyz, 1.0);
    let clip = m.mvp * p;
    let base = vec4f(unpack2x16float(src.packed.z),unpack2x16float(src.packed.w));
    let halfSize = max(params.size * 0.5, vec2f(0.5));
    let maxRadius = min(halfSize.x,halfSize.y);
    // Even both capped axes together cannot reach beyond this bound.
    let reachable = vec2f(1.0) + sqrt(2.0) * maxRadius / halfSize;
    if (clip.w > 0.0 && clip.z >= 0.0 && clip.z <= clip.w &&
        all(abs(clip.xy) <= reachable * clip.w) && base.a >= 1.0/255.0) {
      // Apply the transposed projection Jacobian to the two screen axes.
      let n = clip.xy / clip.w;
      let mt = transpose(m.mvp);
      let q = normalize(vec4f(unpack2x16float(src.packed.x),unpack2x16float(src.packed.y)));
      let scale = src.scale.xyz/clip.w;
      let dx = inverseRotate(q,mt[0].xyz-n.x*mt[3].xyz)*scale;
      let dy = inverseRotate(q,mt[1].xyz-n.y*mt[3].xyz)*scale;
      // Add the same filter variance in physical pixels on both axes.
      let variance = vec2f(0.075) / (halfSize * halfSize);
      let rawXX = dot(dx,dx);
      let rawYY = dot(dy,dy);
      let xx = rawXX + variance.x;
      let yy = rawYY + variance.y;
      let xy = dot(dx,dy);
      let halfDiff = (xx-yy)*0.5;
      let delta = length(vec2f(halfDiff,xy));
      let major = (xx+yy)*0.5 + delta;
      // det(C) / lambdaMax keeps thin splats from losing their minor axis.
      let crossAxes = cross(dx,dy);
      let determinant = dot(crossAxes,crossAxes) + rawXX*variance.y + rawYY*variance.x + variance.x*variance.y;
      let minor = determinant / major;
      let axis = select(vec2f(xy,delta-halfDiff),vec2f(delta+halfDiff,xy),halfDiff>=0.0);
      var dir = vec2f(1.0,0.0);
      if (delta > 0.0) { dir = normalize(axis); }
      let across = vec2f(-dir.y,dir.x);
      let radius = min(3.0, sqrt(max(0.0, 2.0*log(base.a*255.0))));
      let majorWidth = radius * length(dir*halfSize);
      let minorWidth = radius * length(across*halfSize);
      let majorRoot = sqrt(major);
      let minorRoot = sqrt(minor);
      // Attenuate screen-spanning hairlines before they can snap across pixels.
      let longAxis = majorRoot * majorWidth;
      let shortAxis = minorRoot * minorWidth;
      let aspect = longAxis / max(shortAxis,0.5);
      let thin = max(1.0-smoothstep(0.8,2.0,shortAxis),smoothstep(12.0,40.0,aspect));
      let streak = smoothstep(0.08*maxRadius,0.5*maxRadius,longAxis) * thin;
      let alpha = base.a * (1.0-streak);
      // Bound each axis independently so clamping a streak does not thin it.
      let majorSigma = min(majorRoot,maxRadius / max(majorWidth,1e-8));
      let minorSigma = min(minorRoot,maxRadius / max(minorWidth,1e-8));
      let axisX = dir * majorSigma;
      let axisY = across * minorSigma;
      let extent = sqrt(axisX*axisX + axisY*axisY) * radius;
      let px = extent * halfSize;
      if (alpha >= 1.0/255.0 && all(abs(n) <= vec2f(1.0)+extent) &&
          max(px.x,px.y) >= params.minRadius) {
        var rgb = base.rgb;
        if (m.eye.w > 0.0) {
          rgb += harmonics(i, normalize(src.center.xyz-m.eye.xyz), m.eye.w)*src.scale.w;
        }
        rgb = max(rgb, vec3f(0.0));
        if (!directSRGB) {
          rgb = select(pow((rgb+0.055)/1.055,vec3f(2.4)),rgb/12.92,rgb<=vec3f(0.04045));
        }
        quad.clip = clip;
        rgb = min(rgb, vec3f(65504.0));
        quad.packed = vec4u(pack2x16float(axisX),pack2x16float(vec2f(minorSigma / majorSigma,radius)),
                            pack2x16float(rgb.rg),pack2x16float(vec2f(rgb.b,alpha)));
        // Positive view depth, descending. Keep exponent and 15 mantissa bits.
        key = (~bitcast<u32>(max(0.0,dot(m.depth,p)))) >> 8u;
        local = atomicAdd(&activeCount,1u);
      }
    }
  }
  workgroupBarrier();
  if (lane == 0u) { baseIndex = atomicAdd(&args[1],atomicLoad(&activeCount)); }
  workgroupBarrier();
  if (key != 0u) {
    let dst = baseIndex+local;
    quads[dst] = quad;
    pairs[dst] = vec2u(key,dst);
  }
}
`;
