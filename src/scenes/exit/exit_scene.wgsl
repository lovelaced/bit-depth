// Bind group 0 for every playback pass of scene 8.
//#include "exit_common"
struct Exit {
  camPos: vec3f, t: f32,           // planet space, km
  right: vec3f, tanX: f32,
  up: vec3f, tanY: f32,
  fwd: vec3f, exposure: f32,
  sun: vec3f, white: f32,          // direction toward the sun; white-out 0..1
  local: vec3f, near: f32,         // camera in local space, m
  viewProj: mat4x4f,               // local space
  shadowProj: mat4x4f,
  res: vec2f, cloudRes: vec2f,
  stars: f32, dot: f32, dotR: f32, sunVis: f32,
  sunUV: vec2f, pull: f32, chord: f32,
  shipMoon: vec4f,                 // moonlet surface normal
  moonC: vec4f,                    // crater center, local m
  key: vec4f, spare1: vec4f,       // key: light direction for local objects, lead note level
  seen: vec3f, pad: f32,           // toward the visible sun disc
}
@group(0) @binding(0) var<uniform> X: Exit;
@group(0) @binding(1) var samp: sampler;  // linear, clamp
@group(0) @binding(2) var rep: sampler;   // linear, repeat
@group(0) @binding(3) var transT: texture_2d<f32>;
@group(0) @binding(4) var msT: texture_2d<f32>;
@group(0) @binding(5) var skyT: texture_2d<f32>;
@group(0) @binding(6) var weatherT: texture_2d<f32>;
@group(0) @binding(7) var surfT: texture_2d<f32>;
@group(0) @binding(8) var normT: texture_2d<f32>;
@group(0) @binding(9) var odT: texture_2d_array<f32>;
@group(0) @binding(10) var shapeT: texture_3d<f32>;
@group(0) @binding(11) var detailT: texture_3d<f32>;
@group(0) @binding(12) var litT: texture_2d<f32>;

@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
fn exitRay(uv: vec2f) -> vec3f {
  return normalize(X.fwd + X.right * ((uv.x * 2.0 - 1.0) * X.tanX) + X.up * ((1.0 - uv.y * 2.0) * X.tanY));
}
fn sunTrans(r: f32, mu: f32) -> vec3f {
  let hz = -sqrt(max(1.0 - (RP / r) * (RP / r), 0.0));
  return textureSampleLevel(transT, samp, transUV(max(r, RP + 0.01), max(mu, hz)), 0.0).rgb * smoothstep(-0.006, 0.006, mu - hz);
}
fn skyIrr(mu: f32, h: f32) -> vec3f { return textureSampleLevel(skyT, samp, vec2f(mu * 0.5 + 0.5, clamp(h / 20.0, 0.02, 0.98)), 0.0).rgb; }
fn multi(mu: f32, h: f32) -> vec3f { return textureSampleLevel(msT, samp, vec2f(mu * 0.5 + 0.5, sqrt(clamp(h / (RT - RP), 0.0, 1.0))), 0.0).rgb; }

// Optical depth of cloud between a point and the sun, from the bake.
fn sunOD(uv: vec2f, h: f32) -> f32 {
  let j = clamp((h - 0.3) / 14.2 * 7.0, 0.0, 7.0); let a = u32(floor(j)); let b = min(a + 1u, 7u);
  let A = textureSampleLevel(odT, samp, uv, 0, 0.0); let C = textureSampleLevel(odT, samp, uv, 1, 0.0);
  let va = select(C[a & 3u], A[a & 3u], a < 4u); let vb = select(C[b & 3u], A[b & 3u], b < 4u);
  return -log(max(mix(va, vb, fract(j)), 0.003)) * 2.0;
}
fn ihash(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }

// ---- AgX ------------------------------------------------------------------------------------------
fn agx(c0: vec3f) -> vec3f {
  let M = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
    0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  var c = M * max(c0, vec3f(0.0));
  c = clamp((log2(max(c, vec3f(1e-10))) + 12.47393) / (4.026069 + 12.47393), vec3f(0.0), vec3f(1.0));
  let x2 = c * c; let x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  // A little more contrast and color than the neutral look: this is the payoff frame.
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722)); c = pow(max(c, vec3f(0.0)), vec3f(1.18)); c = mix(vec3f(pow(l, 1.18)), c, 1.32);
  let I = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
    -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  return clamp(I * c, vec3f(0.0), vec3f(1.0)); // already display-encoded
}
