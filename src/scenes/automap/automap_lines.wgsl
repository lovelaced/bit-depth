// Constant-width lines for the map. Every line is one screen-space quad. The depth buffer holds
// brightness instead of distance, so where lines cross the brightest one wins and keeps its ramp.
struct View {
  viewProj: mat4x4f,
  res: vec2f, width: f32, gain: f32,       // width in display pixels, gain: brightness scale
  near: f32, far: f32, dim: f32, cut: f32, // distances where lines start to fade, reach `dim`, and are clipped in front of us
  body: array<vec4f, 3>,                   // rows: ship space to view space
  hide: f32, padA: f32, padB: f32, padC: f32, // how much the ship's hull takes from the lines behind it
}
struct Line {
  a: vec3f, la: f32,   // end points in map space, and their brightness
  b: vec3f, lb: f32,
  ramp: f32, wide: f32, kind: f32, glow: f32, // kind 0 line, 1 rectangle in pixels: center a.xy, half size b.xy
}
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> L: array<Line>;
@group(0) @binding(2) var hull: texture_depth_2d;

@vertex fn vsHull(@location(0) p: vec3f, @location(1) n: vec4f) -> @builtin(position) vec4f {
  let q = vec4f(p - n.xyz * 0.02, 1.0);
  let c = V.viewProj * vec4f(dot(V.body[0], q), dot(V.body[1], q), dot(V.body[2], q), 1.0);
  return vec4f(c.xy, V.cut, c.w);
}

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) ends: vec4f,         // both ends in pixels
  @location(1) @interpolate(flat) lum: vec4f,          // brightness at a, b; half width; ramp
  @location(2) @interpolate(flat) extra: vec2f,        // glow, kind
  @location(3) @interpolate(flat) near: vec2f,         // 1 / distance at both ends
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> VO {
  let l = L[k]; let c = vec2f(f32(i & 1u), f32(i >> 1u) * 2.0 - 1.0);
  var o: VO;
  if (l.kind > 0.5) {
    let p = l.a.xy + (c * vec2f(2.0, 1.0) - vec2f(1.0, 0.0)) * l.b.xy;
    o.pos = vec4f(p.x / V.res.x * 2.0 - 1.0, 1.0 - p.y / V.res.y * 2.0, 0.0, 1.0);
    o.ends = vec4f(0.0); o.lum = vec4f(l.la, l.la, 0.0, l.ramp); o.extra = vec2f(l.glow, 1.0);
    return o;
  }
  var A = V.viewProj * vec4f(l.a, 1.0); var B = V.viewProj * vec4f(l.b, 1.0);
  var la = l.la; var lb = l.lb;
  if (A.w < V.cut && B.w < V.cut) { o.pos = vec4f(0.0, 0.0, -1.0, 1.0); return o; }
  if (A.w < V.cut) { let t = (V.cut - A.w) / (B.w - A.w); A = mix(A, B, t); la = mix(la, lb, t); }
  else if (B.w < V.cut) { let t = (V.cut - B.w) / (A.w - B.w); B = mix(B, A, t); lb = mix(lb, la, t); }
  la *= fade(A.w); lb *= fade(B.w);
  let half = V.res * 0.5;
  let pa = vec2f(A.x / A.w + 1.0, 1.0 - A.y / A.w) * half;
  let pb = vec2f(B.x / B.w + 1.0, 1.0 - B.y / B.w) * half;
  let w = V.width * l.wide * 0.5; let r = w + 1.0;
  var d = pb - pa; let n = length(d); d = select(d / max(n, 1e-6), vec2f(1.0, 0.0), n < 1e-4);
  let p = mix(pa, pb, c.x) + d * ((c.x * 2.0 - 1.0) * r) + vec2f(-d.y, d.x) * (c.y * r);
  o.pos = vec4f(p.x / V.res.x * 2.0 - 1.0, 1.0 - p.y / V.res.y * 2.0, 0.0, 1.0);
  o.ends = vec4f(pa, pb); o.lum = vec4f(la, lb, w, l.ramp); o.extra = vec2f(l.glow, 0.0); o.near = vec2f(1.0 / A.w, 1.0 / B.w);
  return o;
}
fn fade(z: f32) -> f32 {
  let k = 1.0 - clamp((z - V.near) / (V.far - V.near), 0.0, 1.0);
  return V.dim + (1.0 - V.dim) * k * k;
}

struct FO { @builtin(frag_depth) depth: f32, @location(0) c: vec4f }
@fragment fn fs(v: VO) -> FO {
  var lum = v.lum.x;
  if (v.extra.y < 0.5) {
    let d = v.ends.zw - v.ends.xy; let q = v.pos.xy - v.ends.xy; let n2 = dot(d, d);
    let t = select(clamp(dot(q, d) / max(n2, 1e-6), 0.0, 1.0), 0.0, n2 < 1e-6);
    let e = length(q - d * t);
    lum = mix(v.lum.x, v.lum.y, t) * clamp(v.lum.z + 0.5 - e, 0.0, 1.0);
    if (V.hide > 0.0 && textureLoad(hull, vec2i(v.pos.xy), 0) > mix(v.near.x, v.near.y, t) * V.cut) { lum *= 1.0 - V.hide; }
  }
  lum *= V.gain;
  if (lum < 0.003) { discard; }
  return FO(clamp(lum, 0.0, 1.0), vec4f(lum, v.lum.w / 15.0, v.extra.x, 1.0));
}
