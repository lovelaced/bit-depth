// Ships inside ships. Everything arrives here in view space, scaled so that the next screen is always about
// ten units away. Every fragment is cut to the screens it is seen through, and leaves a hole for its own.
//#include "gbuffer"
//#include "mesh_tex"
struct Nest {
  r0: vec4f, r1: vec4f, r2: vec4f,                                    // rows: ship space to view space
  inA: array<vec4f, 5>, inB: array<vec4f, 5>, own: array<vec4f, 5>,   // see Window in nest.ts
  look: vec4f,   // lit surfaces, line brightness, brightness of hidden lines, own colors for parts (0 or 1)
  parts: vec4f,  // how much of the ship, the cockpit and the fine detail is there, engine power
  mood: vec4f,   // ramp of the lines, distances where they start to fade and are faint, share of wall panels gone
  extra: vec4f,  // the ship's own edges, running lights, song time, line width
  pane: vec4f,   // middle of the ship's own screen in view space, view units per ship meter
}
struct Wire { a: vec3f, ramp: f32, b: vec3f, kind: f32 }
@group(1) @binding(0) var<uniform> N: Nest;
@group(1) @binding(1) var<storage, read> wires: array<Wire>;

override HIDDEN: bool = false; // the pass for lines behind surfaces

fn toView(p: vec3f) -> vec3f { let q = vec4f(p, 1.0); return vec3f(dot(N.r0, q), dot(N.r1, q), dot(N.r2, q)); }
fn toClip(v: vec3f) -> vec4f { return vec4f(v.x / F.tanX, v.y / F.tanY, F.near, v.z); }
fn cutOut(v: vec3f) -> bool {
  var hole = true;
  for (var i = 0; i < 5; i++) {
    if (dot(N.inA[i].xyz, v) + N.inA[i].w < 0.0 || dot(N.inB[i].xyz, v) + N.inB[i].w < 0.0) { return true; }
    if (dot(N.own[i].xyz, v) + N.own[i].w < 0.0) { hole = false; }
  }
  return hole;
}

// The hull opens around us as we come in, and the cockpit grows outward from its screen.
fn away(v: vec3f, what: u32) -> bool {
  if (what == 0u) { return length(v) < (1.0 - N.parts.x) * 4.5 * N.pane.w; }
  return what == 1u && distance(v, N.pane.xyz) > N.parts.y * 2.2 * N.pane.w;
}

// ---- Surfaces ---------------------------------------------------------------------------------------
struct SO {
  @builtin(position) pos: vec4f,
  @location(0) v: vec3f, @location(1) @interpolate(flat) n: vec3f, @location(2) op: vec3f, @location(3) uv: vec2f,
  @location(4) @interpolate(flat) a: vec4u, @location(5) @interpolate(flat) b: vec4f,
  @location(6) @interpolate(flat) what: u32, @location(7) @interpolate(flat) on: vec3f,
}
@vertex fn vsSolid(@builtin(instance_index) what: u32, @location(0) p: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f,
                   @location(3) a: vec4u, @location(4) b: vec4f) -> SO { // what: 0 ship, 1 cockpit, 2 chamber
  let v = toView(p);
  let nn = normalize(vec3f(dot(N.r0.xyz, n.xyz), dot(N.r1.xyz, n.xyz), dot(N.r2.xyz, n.xyz)));
  return SO(toClip(v), v, nn, p, uv, a, b, what, n.xyz);
}
@fragment fn fsSolid(s: SO) -> GOut {
  let px = length(fwidth(s.op)); let uvPx = length(fwidth(s.uv));
  if (cutOut(s.v)) { discard; }
  var d = length(s.v);
  if (s.what == 2u) { // the chamber, black: the post pass draws its outlines, by their distance in meters
    d /= N.pane.w;
    if (s.a.y == 1u && fract(f32(s.a.w) * 0.61803) < N.mood.w) { discard; }
    let quiet = select(0u, FLAG_NOEDGE, s.a.y == 2u);
    return GOut(vec4f(0.0, 0.0, 0.0, d), vec4u(s.a.x, 0u, FLAG_NOFOG | quiet, 0u), vec4f(octEncode(s.n), f32(s.a.w) / 255.0, 0.0));
  }
  if (away(s.v, s.what)) { discard; }
  var lum = 0.0; var glow = 0.0; var ramp = u32(N.mood.x);
  if (N.look.x > 0.0) {
    var t = MeshSurf(1.0, 1.0, 1.0, 255u, 0.0);
    if (s.a.y < 220u) { t = meshSurface(s.a.y, s.uv, s.op, normalize(s.on), px, uvPx, 0.0); }
    ramp = select(s.a.x, t.ramp, t.ramp < 16u);
    let V = -s.v / d;
    let key = max(dot(s.n, normalize(vec3f(-0.5, 0.75, -0.55))), 0.0);
    let fill = max(dot(s.n, V), 0.0);
    let rim = pow(1.0 - fill, 3.0) * 0.35;
    let emit = f32(s.a.z) / 255.0 * 4.0 * select(1.0, t.emit, s.a.y >= 200u && s.a.y < 220u) * N.parts.w;
    lum = (s.b.x * t.albedo * (key * 1.1 + fill * 0.28 + 0.03) + rim * 0.4) * N.look.x + min(emit, 2.0) * N.look.x;
    // Bloom keeps only the hue, so orange and red light would leave dark red clouds.
    glow = select(0.0, emit * 0.35 * N.look.x, ramp == PHOSPHOR || ramp == WHITE || ramp == COLD || ramp == ACID);
  }
  return GOut(vec4f(lum, glow, 0.0, d), vec4u(ramp, 0u, FLAG_NOFOG | FLAG_NOEDGE, 0u), vec4f(octEncode(s.n), f32(s.a.w) / 255.0, 0.0));
}

// ---- Lines ------------------------------------------------------------------------------------------
struct LO {
  @builtin(position) pos: vec4f,
  @location(0) v: vec3f,
  @location(1) @interpolate(flat) ends: vec4f, // both ends in pixels
  @location(2) @interpolate(flat) lum: vec4f,  // brightness at both ends, half width, ramp
  @location(3) @interpolate(flat) what: u32,   // moves with 0 the hull, 1 the cockpit, 2 neither
}
const CUT = 0.03;
@vertex fn vsLine(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> LO {
  let w = wires[k]; let c = vec2f(f32(i & 1u), f32(i >> 1u) * 2.0 - 1.0);
  let kind = u32(w.kind);
  var o: LO; o.pos = vec4f(0.0, 0.0, -1.0, 1.0);
  let hull = saturate(N.parts.x * 5.0); let seat = saturate(N.parts.y * 4.0);
  var lum = 0.0; var wide = 1.0; var what = 0u;
  switch kind {
    case 0u: { lum = N.extra.x * hull; }
    case 1u: { lum = 0.62 * N.extra.x * hull; wide = 0.85; }
    case 2u: { lum = 0.4 * hull * N.parts.z; wide = 0.8; }
    case 3u: { lum = 0.6 * seat; wide = 0.85; what = 1u; }
    case 4u: { lum = 1.1 * hull * N.parts.w; }
    case 5u: { lum = 2.0 * hull * N.extra.y; wide = 1.2; }
    default: { lum = 1.15 * max(N.parts.y, 0.5 * N.parts.x); wide = 1.15; what = 2u; }
  }
  if (lum < 0.01) { return o; }
  var b = w.b;
  if (kind == 4u) { b = mix(w.a, w.b, N.parts.w * (0.75 + 0.35 * sin(N.extra.z * 61.0 + f32(k) * 2.4))); }
  var A = toView(w.a); var B = toView(b);
  var la = lum; var lb = select(lum, 0.0, kind == 4u);
  if (A.z < CUT && B.z < CUT) { return o; }
  if (A.z < CUT) { let t = (CUT - A.z) / (B.z - A.z); A = mix(A, B, t); la = mix(la, lb, t); }
  else if (B.z < CUT) { let t = (CUT - B.z) / (A.z - B.z); B = mix(B, A, t); lb = mix(lb, la, t); }
  la *= far(A.z); lb *= far(B.z);
  let half = F.res * 0.5; let tn = vec2f(F.tanX, F.tanY);
  let pa = (vec2f(1.0) + vec2f(A.x, -A.y) / (A.z * tn)) * half;
  let pb = (vec2f(1.0) + vec2f(B.x, -B.y) / (B.z * tn)) * half;
  let hw = N.extra.w * wide * 0.5; let r = hw + 1.0;
  var d = pb - pa; let n = length(d); d = select(d / max(n, 1e-6), vec2f(1.0, 0.0), n < 1e-4);
  let e = (c.x * 2.0 - 1.0) * r;
  let p = mix(pa, pb, c.x) + d * e + vec2f(-d.y, d.x) * (c.y * r);
  let z = select(A.z, B.z, c.x > 0.5);
  // Pulled a hair toward us, so a line on an edge wins against the faces beside it.
  o.pos = vec4f((p.x / F.res.x * 2.0 - 1.0) * z, (1.0 - p.y / F.res.y * 2.0) * z, F.near * 1.006, z);
  o.v = select(A, B, c.x > 0.5);
  o.ends = vec4f(pa, pb);
  var ramp = N.mood.x;
  if (w.ramp >= 0.0 && (N.look.w > 0.5 || kind >= 4u)) { ramp = w.ramp; }
  o.lum = vec4f(la, lb, hw, ramp);
  o.what = what;
  return o;
}
fn far(z: f32) -> f32 { let k = 1.0 - saturate((z - N.mood.y) / (N.mood.z - N.mood.y)); return 0.3 + 0.7 * k * k; }

@fragment fn fsLine(l: LO) -> GOut {
  if (cutOut(l.v) || away(l.v, l.what)) { discard; }
  let d = l.ends.zw - l.ends.xy; let q = l.pos.xy - l.ends.xy; let n2 = dot(d, d);
  let t = select(clamp(dot(q, d) / max(n2, 1e-6), 0.0, 1.0), 0.0, n2 < 1e-6);
  let cover = clamp(l.lum.z + 0.5 - length(q - d * t), 0.0, 1.0);
  let lum = mix(l.lum.x, l.lum.y, t) * cover * N.look.y * select(1.0, N.look.z, HIDDEN);
  if (cover < 0.3 || lum < 0.012) { discard; }
  let ramp = u32(l.lum.w);
  let glow = select(0.0, lum * 0.2, ramp == PHOSPHOR || ramp == WHITE);
  return GOut(vec4f(lum, glow, 0.0, length(l.v)), vec4u(ramp, 0u, FLAG_NOFOG | FLAG_NOEDGE, 0u), vec4f(0.5, 0.5, 0.5, 0.0));
}
