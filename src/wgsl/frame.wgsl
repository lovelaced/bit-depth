// Bind group 0, shared by every pass in the indexed pipeline.
// Space: x right, y up, z forward. Camera-local coordinates of the current mine segment.
//#include "ramps"

struct Frame {
  viewProj: mat4x4f,      // reverse-Z, infinite far plane: ndc depth = near / viewZ
  prevViewProj: mat4x4f,  // the camera 1/60 s earlier, in the same coordinates
  camPos: vec3f, camSeg: u32,
  camRight: vec3f, tanX: f32,   // tan(half horizontal fov)
  camUp: vec3f, tanY: f32,
  camFwd: vec3f, near: f32,
  res: vec2f, invRes: vec2f,    // internal resolution
  song: f32, world: f32, bar: f32, beat: f32, // song s, world s, fractional bar, fractional beat
  kick: f32, snare: f32, acid: f32, metal: f32, // decaying envelopes 0..1
  tick: u32, scene: u32, lightCount: u32, flags: u32,
  shipPos: vec3f, headlight: f32,
  shipFwd: vec3f, calm: f32,
  fog: f32, ambient: f32, exposure: f32, bloom: f32,
  user: array<vec4f, 8>,  // scene parameters
}

struct Light {
  pos: vec3f, range: f32,
  dir: vec3f, cosOuter: f32,  // cosOuter = -1 for a point light
  lum: f32, ramp: u32, cosInner: f32, meshOnly: f32, // meshOnly: the mine already has this lamp
}

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> lights: array<Light>;  // camera-local, F.lightCount valid
@group(0) @binding(2) var linearRepeat: sampler;
@group(0) @binding(3) var nearestRepeat: sampler;
@group(0) @binding(4) var materials: texture_2d_array<f32>;     // see world/materials.ts
@group(0) @binding(5) var signs: texture_2d<f32>;               // see world/lettering.ts

// Bits of F.flags. Every shader must respect these.
const STRIP_TEX = 1u;    // no textures: flat albedo
const STRIP_LIGHT = 2u;  // no lighting: flat unlit fill
const STRIP_SURF = 4u;   // no surfaces: write depth, normal and id, but brightness 0 (edges are drawn later)
const GRAPHIC = 8u;      // the 2-color section: big flat tones, no fine texture

const PI = 3.14159265359;
const TAU = 6.28318530718;

fn viewRay(px: vec2f) -> vec3f { // px in pixels; not normalized, z depth component = 1
  let ndc = vec2f(px.x * F.invRes.x * 2.0 - 1.0, 1.0 - px.y * F.invRes.y * 2.0);
  return F.camFwd + F.camRight * (ndc.x * F.tanX) + F.camUp * (ndc.y * F.tanY);
}
fn deviceDepth(viewZ: f32) -> f32 { return F.near / max(viewZ, F.near); }

// Hashes and value noise. Deterministic across a machine, no textures needed.
fn hash11(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }
fn hash21(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}
fn hash31(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}
fn hash33(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}
fn uhash(x: u32) -> u32 {
  var v = x * 747796405u + 2891336453u;
  v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return (v >> 22u) ^ v;
}
fn uhashf(x: u32) -> f32 { return f32(uhash(x)) / 4294967295.0; }
fn noise3(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3f(1, 0, 0)), u.x),
                 mix(hash31(i + vec3f(0, 1, 0)), hash31(i + vec3f(1, 1, 0)), u.x), u.y),
             mix(mix(hash31(i + vec3f(0, 0, 1)), hash31(i + vec3f(1, 0, 1)), u.x),
                 mix(hash31(i + vec3f(0, 1, 1)), hash31(i + vec3f(1, 1, 1)), u.x), u.y), u.z);
}
fn fbm3(p0: vec3f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0;
  for (var i = 0; i < oct; i++) { s += a * noise3(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
fn rot2(a: f32) -> mat2x2f { let c = cos(a); let s = sin(a); return mat2x2f(c, s, -s, c); }
