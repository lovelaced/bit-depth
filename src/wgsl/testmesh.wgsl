//#include "gbuffer"
struct VO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) @interpolate(flat) a: vec4u, @location(3) @interpolate(flat) b: vec4f }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f, @location(3) a: vec4u, @location(4) b: vec4f) -> VO {
  let q = p;
  return VO(F.viewProj * vec4f(q, 1.0), q, n.xyz, a, b);
}
@fragment fn fs(v: VO) -> GOut {
  let d = distance(v.wp, F.camPos); let n = normalize(v.n);
  let l = lightMesh(v.wp, n, normalize(F.camPos - v.wp), v.b.x, v.b.y);
  let e = f32(v.a.z) / 255.0 * 4.0;
  return GOut(vec4f(l.lum + e, e, litWeight(l), d), vec4u(v.a.x, l.tintRamp & 15u, 0u, 0u), vec4f(octEncode(n), f32(v.a.w) / 255.0, 0.0));
}
