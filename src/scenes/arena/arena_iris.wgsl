// The warship's shutter: solid black that opens as a round aperture when we look out through its lens.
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
  let x = r - A.tune.x; let edge = 1.0 - smoothstep(0.0, 0.05, x);
  // Fibers run outward from the pupil, in two rings of different hue.
  let f = noise3(vec3f(cos(a) * 9.0, sin(a) * 9.0, x * 1.4)); let g = noise3(vec3f(cos(a) * 26.0, sin(a) * 26.0, x * 2.5 + 7.0));
  let lum = 0.16 + 0.55 * f * g * 2.0 + edge * 0.7; let ramp = select(SODIUM, TRIM, x + 0.3 * f > 0.75);
  return GOut(vec4f(lum * exp(-x * 0.5), 0.0, 0.0, 0.5), vec4u(ramp, ramp, FLAG_NOFOG | FLAG_NOEDGE, 0u), vec4f(0.5, 0.5, 0.99, 0.0));
}
