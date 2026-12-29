import { QUADS_PER_INSTANCE } from "./layout.js";

// Stable 8-bit LSD radix. Histograms are bucket-major so each bucket can
// scan its block counts independently. One block covers four groups of 256.
export const SORT_WGSL = /* wgsl */ `
override shift: u32 = 0u;
@group(0) @binding(0) var<storage, read> inputPairs: array<vec2u>;
@group(0) @binding(1) var<storage, read_write> outputPairs: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> hist: array<u32>;
@group(0) @binding(3) var<storage, read_write> totals: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read> args: array<u32>;
@group(0) @binding(5) var<storage, read_write> dispatch: array<u32>;
@group(0) @binding(6) var<storage, read_write> draw: array<u32>;

@compute @workgroup_size(1)
fn setup() {
  dispatch[0] = (args[1]+1023u)/1024u;
  dispatch[1] = 1u; dispatch[2] = 1u;
  let batch = ${QUADS_PER_INSTANCE}u;
  draw[1] = (args[1]+batch-1u)/batch;
  draw[5] = args[1];
  // The radix passes only touch live keys. Mark the last instance's tail.
  for(var i=args[1];i<draw[1]*batch;i++){ outputPairs[i] = vec2u(0u); }
}

fn digit(pair: vec2u) -> u32 { return (pair.x >> shift) & 255u; }
var<workgroup> counts: array<atomic<u32>,256>;
@compute @workgroup_size(256)
fn histogram(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) lane: u32) {
  let n = args[1];
  let blocks = (n+1023u)/1024u;
  for (var j=0u; j<1024u; j+=256u) {
    let i = wg.x*1024u+j+lane;
    if (i < n) { atomicAdd(&counts[digit(inputPairs[i])],1u); }
  }
  workgroupBarrier();
  let v = atomicLoad(&counts[lane]);
  hist[lane*blocks+wg.x] = v;
  if (v > 0u) { atomicAdd(&totals[lane],v); }
}

var<workgroup> scan: array<vec2u,256>;
@compute @workgroup_size(256)
fn prefix(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) lane: u32) {
  let blocks = (args[1]+1023u)/1024u;
  let chunk = (blocks+255u)/256u;
  let lo = wg.x*blocks + lane*chunk;
  let hi = min(lo+chunk,(wg.x+1u)*blocks);
  var sum = 0u;
  for(var i=lo;i<hi;i++) { sum += hist[i]; }
  // X scans within a bucket, Y sums the total size of all earlier buckets.
  var v = vec2u(sum,select(0u,atomicLoad(&totals[lane]),lane<wg.x));
  scan[lane] = v;
  for(var step=1u;step<256u;step*=2u) {
    workgroupBarrier();
    if(lane>=step) { v += scan[lane-step]; }
    workgroupBarrier();
    scan[lane] = v;
  }
  workgroupBarrier();
  var offset = scan[255].y + v.x - sum;
  for(var i=lo;i<hi;i++) {
    let count = hist[i];
    hist[i] = offset;
    offset += count;
  }
}

// One 256-bit mask per bucket. Popcounts give each key a stable rank
// without relying on subgroup size or workgroup scheduling.
var<workgroup> masks: array<atomic<u32>,2048>;
var<workgroup> offsets: array<u32,256>;
@compute @workgroup_size(256)
fn scatter(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) lane: u32) {
  let n = args[1];
  let blocks = (n+1023u)/1024u;
  offsets[lane] = hist[lane*blocks+wg.x];
  let word = lane>>5u;
  let bit = 1u<<(lane&31u);
  for (var j=0u;j<1024u;j+=256u) {
    let i = wg.x*1024u+j+lane;
    var pair = vec2u(0u);
    if(i<n) { pair = inputPairs[i]; }
    let d = digit(pair);
    if(i<n) { atomicOr(&masks[d*8u+word],bit); }
    workgroupBarrier();
    var rank = 0u;
    var total = 0u;
    for(var k=0u;k<8u;k++){
      let bits = atomicLoad(&masks[d*8u+k]);
      let ones = countOneBits(bits);
      total += ones;
      rank += select(select(0u,ones,k<word),countOneBits(bits & (bit-1u)),k==word);
    }
    let dst = offsets[d]+rank;
    if(i<n){ outputPairs[dst] = pair; }
    workgroupBarrier();
    if(i<n && rank+1u==total){ offsets[d] = dst+1u; }
    if(i<n){ atomicStore(&masks[d*8u+word],0u); }
    workgroupBarrier();
  }
}

`;
