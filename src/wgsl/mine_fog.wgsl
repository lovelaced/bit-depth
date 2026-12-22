// Fog and lamp glow. Walks the portals with plane tests only, so every lamp near the ray adds its
// exact in-scattering, and the glow spills through doorways correctly.
//#include "mine_core"
@group(1) @binding(0) var lumTex: texture_2d<f32>;
@group(1) @binding(1) var idxTex: texture_2d<u32>;
@group(1) @binding(2) var nrmTex: texture_2d<f32>;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
/** Light scattered toward the eye by a point light along a ray from a to b (closed form). */
fn airlight(ro: vec3f, rd: vec3f, a: f32, b: f32, lp: vec4f) -> f32 {
  let q = lp.xyz - ro; let m = dot(q, rd); let h2 = max(dot(q, q) - m * m, 0.02); let h = sqrt(h2 + 0.12);
  let k = (atan((b - m) / h) - atan((a - m) / h)) / h;
  return lp.w * k * exp(-max(m, 0.0) * F.fog * 0.6);
}
struct FO { @location(0) lum: vec4f, @location(1) idx: vec4u }
@fragment fn fs(@builtin(position) pos: vec4f) -> FO {
  let p = vec2i(pos.xy); var lum = textureLoad(lumTex, p, 0); var idx = textureLoad(idxTex, p, 0);
  if ((idx.b & FLAG_NOFOG) != 0u) { return FO(lum, idx); }
  let D = lum.a; let rd = normalize(viewRay(pos.xy));
  var w = Walk(F.camSeg, F.camPos, rd, identity3()); var T = 0.0;
  if (U.outside == 1.0) { let S = &segs[F.camSeg]; T = dot((*S).xp - F.camPos, (*S).xf) / dot(rd, (*S).xf) + 0.004; w.p += rd * T; if (T > D || T < 0.0) { return FO(lum, idx); } }
  var a = Lit(0.0, 0.0, 255u); var last = -1;
  for (var i = 0; i < 22; i++) {
    let si = w.seg; let S = &segs[si];
    if (i32(si) != last) {
      last = i32(si); let lv = dyn[si].y; let o = w.p - w.rd * T; // ray origin unfolded into this segment
      if (((*S).flags & F_LAMP_A) != 0u) { litAdd(&a, airlight(o, w.rd, 0.0, D, (*S).lampA) * lv, (*S).lampRamp.x, 1.0); }
      if (((*S).flags & F_LAMP_B) != 0u) { litAdd(&a, airlight(o, w.rd, 0.0, D, (*S).lampB) * lv, (*S).lampRamp.y, 1.0); }
    }
    let st = to_portal(&w) + 0.003;
    if (T + st > D) { break; }
    w.p += w.rd * st; T += st;
    if (!cross_portal(&w)) { w.p += w.rd * 0.01; T += 0.01; if (!cross_portal(&w)) { break; } }
  }
  // Lights in camera space: explosions, missiles.
  for (var i = 0u; i < F.lightCount; i++) {
    let q = lights[i]; if (q.cosOuter > -0.999) { continue; }
    litAdd(&a, airlight(F.camPos, rd, 0.0, D, vec4f(q.pos, q.lum)) * 0.7, q.ramp, 1.0);
  }
  // The headlight beam: a short march, brightest near the axis.
  var beam = 0.0;
  if (F.headlight > 0.0) {
    for (var i = 0; i < 6; i++) {
      let t = (f32(i) + 0.5) / 6.0 * min(D, 16.0); let q = F.camPos + rd * t - F.shipPos; let r = length(q);
      beam += pow(max(dot(q / max(r, 0.01), F.shipFwd), 0.0), 60.0) / (4.0 + r * r * 0.4);
    }
    beam *= min(D, 16.0) / 6.0 * F.headlight * 0.35;
  }
  let ext = exp(-D * F.fog);
  let glow = a.lum * F.fog * 0.34;
  let base = lum.r * ext;
  let b = base + glow + beam * F.fog * 5.0;
  let wA = glow / max(b, 1e-5);
  if (a.tintRamp < 16u && wA > lum.b * base / max(b, 1e-5)) { idx.g = a.tintRamp; lum.b = wA * litWeight(a); }
  else { lum.b *= base / max(b, 1e-5); }
  return FO(vec4f(b, lum.g * ext, lum.b, D), idx);
}
