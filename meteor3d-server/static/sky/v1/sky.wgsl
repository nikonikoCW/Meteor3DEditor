/* Cloud textures from the local three-geospatial checkout.
The MIT License (MIT)

Copyright (c) 2024 Shota Matsuda

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NON-INFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
 */
/**
 * Copyright (c) 2017 Eric Bruneton
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions
 * are met:
 * 1. Redistributions of source code must retain the above copyright
 *    notice, this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright
 *    notice, this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holders nor the names of its
 *    contributors may be used to endorse or promote products derived from
 *    this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
 * THE POSSIBILITY OF SUCH DAMAGE.
 *
 * Precomputed Atmospheric Scattering
 * Copyright (c) 2008 INRIA
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions
 * are met:
 * 1. Redistributions of source code must retain the above copyright
 *    notice, this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright
 *    notice, this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holders nor the names of its
 *    contributors may be used to endorse or promote products derived from
 *    this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
 * THE POSSIBILITY OF SUCH DAMAGE.
 */

struct Frame {
  viewport: vec4f, // width, height, projection X/Y
  weather: vec4f, // elapsed wind time, coverage, enabled
  sampling: vec4f, // march step multiplier, sidereal angle
  solar: vec4f, // direction in north/up/east coordinates
  eyePlanet: vec4f, // altitude-corrected ECEF in km
  north: vec4f,
  up: vec4f,
  east: vec4f,
  moon: vec4f,
  eyeCloud: vec4f, // sampling origin in the fixed cloud texture frame, km
  cameraRight: vec4f,
  cameraUp: vec4f,
  cameraForward: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var cloudSampler: sampler;
@group(0) @binding(2) var weatherMap: texture_2d<f32>;
@group(0) @binding(3) var shapeMap: texture_3d<f32>;
@group(0) @binding(4) var detailMap: texture_3d<f32>;
@group(0) @binding(6) var atmosphereSampler: sampler;
@group(0) @binding(7) var transmittanceMap: texture_2d<f32>;
@group(0) @binding(8) var irradianceMap: texture_2d<f32>;
@group(0) @binding(9) var scatteringMap: texture_3d<f32>;
@group(0) @binding(10) var<storage,read> stars: array<vec4f>;
@group(0) @binding(11) var starTexture: texture_2d<f32>;
@group(0) @binding(12) var turbulenceMap: texture_2d<f32>;
const BASE = 0.75;
const TOP = 2.20;
const CLOUD_FAR = 95.0;

@vertex fn vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4f(corner * 2.0 - vec2f(1.0), 0.0, 1.0);
}

struct StarVertex {
  @builtin(position) position: vec4f,
  @location(0) offset: vec2f,
  @location(1) emission: vec3f,
}

@vertex fn starVertex(@builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) starIndex: u32) -> StarVertex {
  let position = stars[starIndex*2u];
  let angle = frame.sampling.y;
  let ecef = vec3f(position.x*cos(angle)+position.y*sin(angle),
    -position.x*sin(angle)+position.y*cos(angle),position.z);
  let local = vec3f(dot(ecef,frame.north.xyz),dot(ecef,frame.up.xyz),dot(ecef,frame.east.xyz));
  let forward = frame.cameraForward.xyz;
  let right = frame.cameraRight.xyz;
  let z = dot(forward,local);
  if (z<=0.01 || local.y < -0.12) {
    return StarVertex(vec4f(2.0,2.0,0.0,1.0),vec2f(0.0),vec3f(0.0));
  }
  let viewport = frame.viewport.xy;
  let center = vec2f(dot(right,local),dot(frame.cameraUp.xyz,local))*frame.viewport.zw/z - frame.sampling.zw;
  let quad = array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),
    vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
  let offset = quad[vertexIndex];
  let fade = 1.0-smoothstep(-0.25,-0.09,frame.solar.y);
  let color = stars[starIndex*2u+1u].rgb;
  return StarVertex(vec4f(center+offset*3.0/viewport,0.0,1.0),offset,color*position.w*fade);
}

@fragment fn starFragment(value: StarVertex) -> @location(0) vec4f {
  let weight = exp(-dot(value.offset,value.offset)*3.8);
  return vec4f(value.emission*weight,0.0);
}

fn directionToECEF(direction: vec3f) -> vec3f {
  return frame.north.xyz*direction.x+frame.up.xyz*direction.y+frame.east.xyz*direction.z;
}

fn cloudWeatherUV(position: vec3f) -> vec2f {
  let n = normalize(position);
  let f = abs(n);
  var m = vec2f(n.x,select(-n.y,n.y,n.z>0.0));
  if (f.y>f.x && f.y>f.z) {
    m = vec2f(select(n.x,-n.x,n.y>0.0),n.z);
  } else if (f.x>f.y && f.x>f.z) {
    m = vec2f(select(-n.y,n.y,n.x>0.0),n.z);
  }
  let square = m*m;
  let q = dot(square,vec2f(-2.0,2.0))-3.0;
  let u = sqrt(max(0.0,1.5+square.x-square.y-0.5*sqrt(max(0.0,q*q-24.0*square.x))))*sign(m.x);
  let v = sqrt(6.0/(3.0-u*u))*m.y;
  return vec2f(u,v)*0.5+vec2f(0.5);
}

// WGSL ports of shapeAlteringFunction, sampleWeather and sampleMedia
// from packages/clouds/src/shaders/clouds.glsl, for the two low layers.
fn density(offset: vec3f, detail: f32) -> f32 {
  let height = length(frame.eyePlanet.xyz+offset)-PLANET;
  if (height <= BASE || height >= TOP || frame.weather.y <= 0.0) { return 0.0; }
  let ecef = frame.eyeCloud.xyz+offset;
  let wind = frame.weather.x*0.0025;
  let weatherUV = cloudWeatherUV(ecef)*100.0;
  let weather = textureSampleLevel(weatherMap,cloudSampler,weatherUV+vec2f(wind,0.0),0.0).rg;
  // Upstream low layers: 750–1400 m (R) and 1000–2200 m (G).
  let h = clamp((vec2f(height)-vec2f(0.75,1.0))/vec2f(0.65,1.2),vec2f(0.0),vec2f(1.0));
  let biased = pow(h,vec2f(0.35))*2.0-vec2f(1.0);
  let heightScale = vec2f(1.0)-biased*biased;
  let amount = clamp((mix(weather,vec2f(1.0),0.6)
    - (vec2f(1.0)-frame.weather.y*heightScale))/0.6,vec2f(0.0),vec2f(1.0));
  if (max(amount.x,amount.y) <= 0.0) { return 0.0; }
  var position = ecef;
  if (detail>0.01) {
    let turbulence = textureSampleLevel(turbulenceMap,cloudSampler,weatherUV*20.0,0.0).rgb*2.0-vec3f(1.0);
    let baseWeight = dot(amount,clamp(vec2f(1.0)-h/0.3,vec2f(0.0),vec2f(1.0)));
    position += turbulence*(0.35*baseWeight*detail);
  }
  let shape = textureSampleLevel(shapeMap,cloudSampler,(position-normalize(ecef)*abs(wind)*20.0)*0.30,0.0).r;
  let body = clamp((amount-vec2f(1.0-shape))/max(shape,0.001),vec2f(0.0),vec2f(1.0));
  let layerProfile = 0.2*(h*0.75+vec2f(0.25));
  if (detail<=0.01 || max(body.x,body.y)<=0.0) { return dot(body,layerProfile); }
  let fine = textureSampleLevel(detailMap,cloudSampler,position*6.0,0.0).r;
  let erosion = mix(vec2f(pow(fine,6.0)),vec2f(1.0-fine),
    clamp((h-vec2f(0.2))/0.2,vec2f(0.0),vec2f(1.0)))*0.5;
  let detailed = clamp((body*2.0-erosion)/(vec2f(1.0)-erosion),vec2f(0.0),vec2f(1.0));
  let layers = mix(body,detailed,detail);
  return dot(layers,layerProfile);
}

const METERS_PER_UNIT = 1000.0;

fn opticalDepthToSun(offset: vec3f, sun: vec3f) -> f32 {
  let position = frame.eyePlanet.xyz+offset;
  let radius = length(position);
  let normal = position/radius;
  let muSun = dot(normal,sun);
  let elevation = max(muSun,0.035);
  let direction = sun+normal*(elevation-muSun);
  let height = radius-PLANET;
  let start = max(0.0,(BASE-height)/elevation);
  let span = max(0.0,(TOP-height)/elevation-start);
  let stepSize = span/16.0;
  var depth = 0.0;
  for (var i = 0; i < 16; i++) {
    let distance = start+(f32(i)+0.5)*stepSize;
    // The reference Beer shadow map carries large-scale shadowing.
    // Keep high-frequency shape erosion in the view march only.
    depth += density(offset+direction*distance,0.0);
  }
  return depth*stepSize*METERS_PER_UNIT;
}

// Dual-lobe phase and multiple-scattering octaves from clouds.frag.
fn henyeyGreenstein(g: vec2f, cosTheta: f32) -> vec2f {
  let k = vec2f(1.0)+g*g-2.0*g*cosTheta;
  return (vec2f(1.0)-g*g)/(12.5663706*k*sqrt(k));
}

fn multipleScattering(opticalDepth: f32, cosTheta: f32) -> f32 {
  var result = 0.0;
  var coefficient = 1.0;
  for (var i = 0; i < 8; i++) {
    let phase = dot(henyeyGreenstein(vec2f(0.7,-0.2)*coefficient,cosTheta),vec2f(0.5));
    result += coefficient*exp(-opticalDepth*coefficient)*phase;
    coefficient *= 0.5;
  }
  return result;
}

// Ports of Bruneton common.glsl and runtime.glsl. Radii and distances are km.
const PLANET = 6360.0;
const ATMOSPHERE = 6420.0;
const AIR_HORIZON = 875.67117;
const SOLAR_IRRADIANCE = vec3f(1.474,1.8504,1.91198);
const SUN_LUMINANCE = vec3f(98242.786,69954.398,66475.012)/75717.42;
const SKY_LUMINANCE = vec3f(114974.916,71305.955,65310.549)/75717.42;

fn texel(value: f32, size: f32) -> f32 {
  return (0.5+clamp(value,0.0,1.0)*(size-1.0))/size;
}

fn topDistance(radius: f32, mu: f32) -> f32 {
  let projection = radius*mu;
  return -projection+sqrt(max(0.0,projection*projection+(ATMOSPHERE-radius)*(ATMOSPHERE+radius)));
}

fn airTransmittance(radius: f32, mu: f32) -> vec3f {
  let r = clamp(radius,PLANET,ATMOSPHERE);
  let rho = sqrt(max(0.0,(r-PLANET)*(r+PLANET)));
  let low = ATMOSPHERE-r;
  let uv = vec2f(texel((topDistance(r,mu)-low)/(rho+AIR_HORIZON-low),256.0),
    texel(rho/AIR_HORIZON,64.0));
  return textureSampleLevel(transmittanceMap,atmosphereSampler,uv,0.0).rgb;
}

fn ambientIrradiance(radius: f32, muSun: f32) -> vec3f {
  let uv = vec2f(texel(muSun*0.5+0.5,64.0),texel((radius-PLANET)/60.0,16.0));
  return textureSampleLevel(irradianceMap,atmosphereSampler,uv,0.0).rgb*SKY_LUMINANCE;
}

fn directIrradiance(radius: f32, muSun: f32) -> vec3f {
  let sinHorizon = PLANET/max(PLANET,radius);
  let horizon = -sqrt(max(0.0,1.0-sinHorizon*sinHorizon));
  let limb = sinHorizon*0.004675;
  return SOLAR_IRRADIANCE*SUN_LUMINANCE*airTransmittance(radius,muSun)
    *smoothstep(-limb,limb,muSun-horizon);
}

fn reducedScattering(radius: f32, mu: f32, muSun: f32, nu: f32, ground: bool) -> vec4f {
  let r = clamp(radius,PLANET,ATMOSPHERE);
  let rho = sqrt(max(0.0,(r-PLANET)*(r+PLANET)));
  let projection = r*mu;
  var uvMu = 0.5;
  if (ground) {
    let d = -projection-sqrt(max(0.0,projection*projection-rho*rho));
    uvMu = 0.5-0.5*texel((d-(r-PLANET))/max(0.0001,rho-(r-PLANET)),64.0);
  } else {
    let low = ATMOSPHERE-r;
    uvMu = 0.5+0.5*texel((topDistance(r,mu)-low)/(rho+AIR_HORIZON-low),64.0);
  }
  let a = (topDistance(PLANET,muSun)-60.0)/(AIR_HORIZON-60.0);
  let maxA = (topDistance(PLANET,-0.5)-60.0)/(AIR_HORIZON-60.0);
  let uSun = texel(max(1.0-a/maxA,0.0)/(1.0+a),32.0);
  let slice = clamp((nu+1.0)*3.5,0.0,7.0);
  let uRadius = texel(rho/AIR_HORIZON,32.0);
  let a0 = vec3f((floor(slice)+uSun)/8.0,uvMu,uRadius);
  let a1 = vec3f((min(7.0,floor(slice)+1.0)+uSun)/8.0,uvMu,uRadius);
  return mix(textureSampleLevel(scatteringMap,atmosphereSampler,a0,0.0),
    textureSampleLevel(scatteringMap,atmosphereSampler,a1,0.0),fract(slice));
}

fn airRadiance(sampleValue: vec4f, nu: f32, mieScale: f32) -> vec3f {
  let rayleighPhase = 0.0596831*(1.0+nu*nu);
  let miePhase = 0.0162772*(1.0+nu*nu)/pow(max(0.04,1.64-1.6*nu),1.5);
  let mie = sampleValue.rgb*sampleValue.a/max(sampleValue.r,0.00001)
    *vec3f(1.0,0.005802/0.013558,0.005802/0.0331);
  return max(vec3f(0.0),(sampleValue.rgb*rayleighPhase+mie*miePhase*mieScale)*SKY_LUMINANCE);
}

struct AirSegment { radiance: vec3f, transmission: vec3f }

fn airToPoint(eye: vec3f, direction: vec3f, distance: f32, sun: vec3f, ground: bool) -> AirSegment {
  let radius = max(PLANET,length(eye));
  let end = eye+direction*distance;
  let radiusEnd = max(PLANET,length(end));
  let mu = dot(eye,direction)/radius;
  let muEnd = dot(end,direction)/radiusEnd;
  let muSun = dot(eye,sun)/radius;
  let nu = dot(direction,sun);
  var numerator = airTransmittance(radius,mu);
  var denominator = airTransmittance(radiusEnd,muEnd);
  if (ground) {
    numerator = airTransmittance(radiusEnd,-muEnd);
    denominator = airTransmittance(radius,-mu);
  }
  let transmission = min(vec3f(1.0),numerator/max(vec3f(0.00001),denominator));
  let entryScattering = reducedScattering(radius,mu,muSun,nu,ground);
  let exitScattering = reducedScattering(radiusEnd,muEnd,dot(end,sun)/radiusEnd,nu,ground);
  let segment = max(vec4f(0.0),entryScattering-vec4f(transmission,transmission.r)*exitScattering);
  return AirSegment(airRadiance(segment,nu,smoothstep(0.0,0.01,muSun)),transmission);
}

fn sky(eye: vec3f, direction: vec3f, sun: vec3f, localRay: vec3f) -> vec3f {
  let radius = max(PLANET,length(eye));
  let mu = dot(eye,direction)/radius;
  let muSun = dot(eye,sun)/radius;
  let nu = dot(direction,sun);
  let rho2 = (radius-PLANET)*(radius+PLANET);
  let projection = radius*mu;
  if (mu<0.0 && projection*projection>=rho2) {
    let distance = rho2/max(0.0001,-projection+sqrt(max(0.0,projection*projection-rho2)));
    return airToPoint(eye,direction,distance,sun,true).radiance;
  }
  let transmission = airTransmittance(radius,mu);
  let sunDisk = smoothstep(0.999986,0.999991,nu);
  let moonDisk = smoothstep(0.999982,0.999990,dot(localRay,frame.moon.xyz));
  return airRadiance(reducedScattering(radius,mu,muSun,nu,false),nu,1.0)
    + transmission*(SOLAR_IRRADIANCE*SUN_LUMINANCE*sunDisk*14564.0+vec3f(0.038)*moonDisk);
}

// Upstream high layer uses B, altitude 7500 m, thickness 500 m and no shadow.
fn cirrus(ray: vec3f, sun: vec3f, air: vec3f) -> vec3f {
  let eyeRadius = length(frame.eyePlanet.xyz);
  let elevation = dot(frame.eyePlanet.xyz/eyeRadius,ray);
  if (elevation <= 0.035 || eyeRadius >= PLANET+8.0 || frame.weather.y <= 0.0) { return air; }
  let span = 0.5/elevation;
  let stepSize = span/6.0;
  let start = max(0.0,(PLANET+7.5-eyeRadius)/elevation);
  let coverageFade = smoothstep(0.035,0.12,elevation);
  var opticalDepth = 0.0;
  for (var i = 0; i < 6; i++) {
    let h = (f32(i)+0.5)/6.0;
    let p = frame.eyeCloud.xyz+ray*(start+(f32(i)+0.5)*stepSize);
    let uv = cloudWeatherUV(p)*100.0+vec2f(frame.weather.x*0.0025,0.0);
    let weather = textureSampleLevel(weatherMap,cloudSampler,uv,0.0).b;
    let biased = pow(h,0.35)*2.0-1.0;
    let available = clamp((mix(weather,1.0,0.5)-1.0+
      frame.weather.y*(1.0-biased*biased))*2.0,0.0,1.0);
    let shape = textureSampleLevel(shapeMap,cloudSampler,p*0.30,0.0).r;
    let erosion = 0.4*(1.0-shape);
    let density = clamp((available-erosion)/(1.0-erosion),0.0,1.0);
    opticalDepth += density*(h*0.75+0.25)*0.003*stepSize*METERS_PER_UNIT;
  }
  let opacity = (1.0-exp(-opticalDepth))*coverageFade*0.68;
  let brightness = mix(0.25,1.0,smoothstep(-0.11,0.30,frame.solar.y));
  let position = frame.eyePlanet.xyz+ray*(start+span*0.5);
  let radius = length(position);
  let muSun = dot(position/radius,sun);
  let lit = ambientIrradiance(radius,muSun)*0.5
    + directIrradiance(radius,muSun)*(0.15*brightness);
  return mix(air,lit,opacity);
}

fn shellIntersections(radius: f32, projection: f32, shellRadius: f32) -> vec2f {
  let offset = (radius-shellRadius)*(radius+shellRadius);
  let discriminant = projection*projection-offset;
  if (discriminant < 0.0) { return vec2f(-1.0); }
  let root = sqrt(discriminant);
  let farRoot = -projection+root;
  let nearRoot = select(-projection-root,offset/max(0.00001,farRoot),farRoot>0.0);
  return vec2f(nearRoot,farRoot);
}

@fragment fn fragment(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let size = frame.viewport.xy;
  let uv = vec2f(2.0*pixel.x/size.x-1.0,1.0-2.0*pixel.y/size.y);
  let slope = (uv+frame.sampling.zw)/frame.viewport.zw;
  let ray = normalize(frame.cameraForward.xyz+slope.x*frame.cameraRight.xyz+slope.y*frame.cameraUp.xyz);
  let eyeECEF = frame.eyePlanet.xyz;
  let rayECEF = normalize(directionToECEF(ray));
  let sunECEF = normalize(directionToECEF(frame.solar.xyz));
  let eyeRadius = length(eyeECEF);
  let muSunAtEye = dot(eyeECEF,sunECEF)/eyeRadius;
  var air = sky(eyeECEF,rayECEF,sunECEF,ray);
  if (frame.solar.y < -0.09 && ray.y >= 0.0) {
    air += textureLoad(starTexture,vec2i(pixel.xy),0).rgb
      *airTransmittance(length(eyeECEF),dot(normalize(eyeECEF),rayECEF));
  }
  var background = air;
  if (frame.weather.z>0.5) { background = cirrus(rayECEF,sunECEF,air); }
  var sceneEnd = CLOUD_FAR;
  let projection = dot(eyeECEF,rayECEF);
  let ground = shellIntersections(eyeRadius,projection,PLANET);
  if (ground.x > 0.0) {
    sceneEnd = min(sceneEnd,ground.x);
    // Integrate cloud occlusion along the visible air segment toward terrain.
    // Bias the correction toward single scattering near the sun.
    if (frame.weather.z>0.5 && muSunAtEye>0.0 && ground.x>0.8 && ground.x<120.0) {
      var blocked = 0.0;
      for (var i = 0; i < 4; i++) {
        let fraction = (f32(i)+0.5)*0.25;
        let depth = opticalDepthToSun(rayECEF*(ground.x*fraction),sunECEF);
        blocked += 1.0-exp(-depth);
      }
      let sunAngle = max(0.0,dot(rayECEF,sunECEF));
      let rangeFade = smoothstep(0.8,2.5,ground.x)*(1.0-smoothstep(78.0,120.0,ground.x));
      let influence = (0.22+0.68*pow(sunAngle,6.0))*rangeFade;
      background *= 1.0-0.25*blocked*influence;
    }
  }
  var cloudLight = vec3f(0.0);
  var transmission = 1.0;
  var depthMoment = 0.0;
  if (frame.weather.z>0.5) {
    let inner = shellIntersections(eyeRadius,projection,PLANET+BASE);
    let outer = shellIntersections(eyeRadius,projection,PLANET+TOP);
    var cursor = max(0.0,outer.x);
    var limit = min(sceneEnd,outer.y);
    if (inner.y>cursor) {
      if (inner.x>cursor) { limit = min(limit,inner.x); }
      else { cursor = inner.y; }
    }
    let cosTheta = dot(rayECEF,sunECEF);
    for (var i = 0; i < 500; i++) {
      if (cursor >= limit || transmission <= 0.012) { break; }
      let stepSize = min((0.05+0.007*cursor)*frame.sampling.x,limit-cursor);
      let distance = cursor + 0.5*stepSize;
      cursor += stepSize;
      let detail = 1.0-smoothstep(7.0,45.0,distance);
      let fade = 1.0-smoothstep(45.0,CLOUD_FAR,distance);
      // Two-point Gauss–Legendre integration within the step keeps density stable in motion.
      let halfSpacing = 0.28867513*stepSize;
      let nearDensity = density(rayECEF*(distance-halfSpacing),detail);
      let farDensity = density(rayECEF*(distance+halfSpacing),detail);
      let densitySum = nearDensity+farDensity;
      let d = 0.5*densitySum*fade;
      if (d > 0.0) {
        let sampleDistance = distance+halfSpacing*(farDensity-nearDensity)/densitySum;
        let p = rayECEF*sampleDistance;
        let position = eyeECEF+p;
        let radius = length(position);
        let muSun = dot(position/radius,sunECEF);
        var scattering = 0.0;
        if (muSun>0.0) {
          scattering = multipleScattering(opticalDepthToSun(p,sunECEF),cosTheta);
        }
        let height = clamp((radius-PLANET-BASE)/(TOP-BASE),0.0,1.0);
        let ambient = ambientIrradiance(radius,muSun)*(0.25+0.25*height);
        let bounced = (ambientIrradiance(PLANET,muSun)+directIrradiance(PLANET,muSun)
          *max(0.0,muSun)*(1.0-frame.weather.y))*0.00759909*exp(-d*65.0);
        let powder = 1.0-0.8*exp(-d*150.0);
        let lit = (ambient+bounced+directIrradiance(radius,muSun)*scattering)*powder;
        // Since the upstream default absorption is zero, scattering equals extinction.
        // The source term times (1 - transmittance) is the analytical integral.
        let opacity = 1.0-exp(-d*stepSize*METERS_PER_UNIT);
        cloudLight += transmission*opacity*lit;
        depthMoment += transmission*opacity*sampleDistance;
        transmission *= 1.0-opacity;
      }
    }
  }
  let cloudOpacity = 1.0-transmission;
  if (cloudOpacity>0.001) {
    let atmospheric = airToPoint(eyeECEF,rayECEF,depthMoment/cloudOpacity,sunECEF,ground.x>0.0);
    cloudLight = cloudLight*atmospheric.transmission+atmospheric.radiance*cloudOpacity;
  }
  // Linear HDR for the engine's single ACES output transform. Bound the solar disk to FP16.
  return vec4f(clamp(4.0*(cloudLight+background*transmission),vec3f(0.0),vec3f(60000.0)),1.0);
}
