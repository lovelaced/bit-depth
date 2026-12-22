// Draws the swarm as square texels.
//#include "gbuffer"
struct Spark { pos: vec3f, pack: u32 }
@group(1) @binding(0) var<storage, read> sparks: array<Spark>;
struct VO { @builtin(position) pos: vec4f, @location(0) @interpolate(flat) a: vec4f, @location(1) @interpolate(flat) ramp: u32 }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let s = sparks[ii]; let sz = f32(s.pack >> 20u) / 512.0;
  if (s.pack == 0u) { return VO(vec4f(0.0, 0.0, -1.0, 1.0), vec4f(0.0), 0u); }
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u)) - 0.5;
  var p = F.viewProj * vec4f(s.pos, 1.0);
  // At least one pixel and a bit, so far texels neither vanish nor shimmer.
  let px = max(vec2f(sz / F.tanX, sz / F.tanY) / p.w, vec2f(2.3) * F.invRes);
  p = vec4f(p.xy + c * px * p.w, p.zw);
  let lum = f32((s.pack >> 8u) & 4095u) / 512.0;
  return VO(p, vec4f(lum, f32((s.pack >> 4u) & 1u), distance(s.pos, F.camPos), f32(ii % 97u) / 255.0), s.pack & 15u);
}
@fragment fn fs(v: VO) -> GOut {
  return GOut(vec4f(v.a.x, v.a.x * v.a.y * 0.35, 0.0, v.a.z), vec4u(v.ramp, v.ramp, FLAG_NOEDGE, 0u), vec4f(octEncode(-F.camFwd), 0.5, 0.0));
}
