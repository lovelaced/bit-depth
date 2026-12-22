// The shaft behind the pupil and the chamber's wall panels, as solid geometry. It starts black, so only
// its outlines show (drawn by the post pass). Then the steel fills in, from the near end to the far end.
//#include "gbuffer"
//#include "materials_meta"
struct Shell { front: f32, soft: f32, light: f32, open: f32 } // front: map z up to which surfaces exist, open: share of panels gone
@group(1) @binding(0) var<uniform> S: Shell;

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) p: vec3f, @location(1) @interpolate(flat) n: vec3f, @location(2) uv: vec2f,
  @location(3) @interpolate(flat) info: vec4f, // material layer or -1, object id, strip light, 1 = no outline, 2 = wall panel
}
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) info: vec4f) -> VO {
  // Blank panels stand a little in front of the real chamber wall, so they can cover it.
  let q = p * select(1.0, 0.94, info.w > 1.5);
  return VO(F.viewProj * vec4f(q, 1.0), q, n, uv, info);
}
@fragment fn fs(v: VO) -> GOut {
  if (v.info.w > 1.5 && fract(v.info.y * 157.31) < S.open) { discard; }
  let to = F.camPos - v.p; let d = length(to); let V = to / d;
  var lum = 0.0; var glow = 0.0; var ramp = STEEL;
  if (v.info.x >= 0.0) {
    let layer = i32(v.info.x + 0.5); let lod = i32(clamp(log2(d / 22.0), 0.0, 4.0));
    let n = i32(textureDimensions(materials, lod).x);
    let q = vec2i(floor(v.uv / 8.0 * f32(n)));
    let m = textureLoad(materials, ((q % n) + n) % n, layer, lod);
    let mm = MATERIAL_META[layer];
    ramp = u32(select(mm.x, mm.y, m.a > 0.5));
    let h = normalize(V + vec3f(0.0, 0.0, -0.2));
    let lamp = S.light * 0.62 / (1.0 + d * d * 0.004) * (0.25 + 0.75 * abs(dot(v.n, V)));
    let shine = pow(max(dot(v.n, h), 0.0), 24.0) * mm.z * 0.5;
    let lit = 1.0 - smoothstep(S.front - S.soft, S.front, v.p.z);
    lum = (m.r * (lamp + 0.02) + shine * lamp + m.b * 0.13 * v.info.z * S.light) * lit;
    glow = m.b * 0.05 * v.info.z * lit * S.light;
  }
  let flags = FLAG_NOFOG | select(0u, FLAG_NOEDGE, v.info.w > 0.5 && v.info.w < 1.5);
  return GOut(vec4f(lum, glow, 0.0, d), vec4u(ramp, 0u, flags, 0u), vec4f(octEncode(v.n), v.info.y, 0.0));
}
