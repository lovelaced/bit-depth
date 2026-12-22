// The Keeper's pupil: solid black that opens as a round aperture when we look out through its eye.
//#include "arena_bind1"
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 1.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> GOut {
  let q = (pos.xy - F.res * 0.5) / (F.res.y * 0.5); let a = atan2(q.y, q.x);
  // Nine blades, like the iris doors of the mine.
  let seg = TAU / 9.0; let k = (fract(a / seg + A.misc.x * 0.05) - 0.5) * seg;
  let r = length(q) * cos(k) / cos(seg * 0.5);
  if (r < A.tune.x) { discard; }
  let edge = 1.0 - smoothstep(0.0, 0.05, r - A.tune.x);
  return GOut(vec4f(edge * 0.55, 0.0, 0.0, 0.5), vec4u(SODIUM, SODIUM, FLAG_NOFOG | FLAG_NOEDGE, 0u), vec4f(0.5, 0.5, 0.99, 0.0));
}
