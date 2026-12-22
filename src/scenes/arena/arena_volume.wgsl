// Dust: light scattered between us and the picture. The core's glow, faint rays, the backdrop haze.
//#include "arena_bind2"
@group(1) @binding(0) var lumTex: texture_2d<f32>;
@group(1) @binding(1) var idxTex: texture_2d<u32>;
struct VOut { @location(0) lum: vec4f, @location(1) idx: vec4u }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
fn airlight(ro: vec3f, rd: vec3f, t1: f32, soft: f32) -> f32 { // integral of 1/(r^2+soft) along the ray
  let b = dot(ro, rd); let h = sqrt(max(dot(ro, ro) - b * b, 0.0) + soft);
  return (atan((t1 + b) / h) - atan(b / h)) / h;
}
@fragment fn fs(@builtin(position) pos: vec4f) -> VOut {
  let p = vec2i(pos.xy); var l = textureLoad(lumTex, p, 0); var id = textureLoad(idxTex, p, 0);
  if ((id.b & FLAG_NOFOG) != 0u) { return VOut(l, id); }
  var rd = normalize(viewRay(pos.xy)); var ro = F.camPos; let t1 = min(l.a, 400.0);
  if (A.storm.x > 0.5) { // what lies beyond the exit portal has its own air
    let k = (98.5 - ro.z) / rd.z; let q = abs(ro.xy + rd.xy * k) - vec2f(4.0, 3.5);
    if (ro.z > 98.5 || (rd.z > 0.0 && l.a > k && max(q.x, q.y) < 0.0)) { return VOut(l, id); }
  }
  if ((F.flags & STRIP_LIGHT) != 0u && (F.flags & STRIP_SURF) == 0u) { return VOut(l, id); }
  // Air on this side of a portal, then air on the other side.
  var here = 0.0; let hole = holeHit(ro, rd);
  if (hole > 0.0 && hole < t1) { here = airlight(ro, rd, hole, 30.0); ro = farPoint(ro); rd = farDir(rd); here -= airlight(ro, rd, hole, 30.0); }
  let near = ro + rd * clamp(-dot(ro, rd), 0.0, t1); let d = normalize(near + vec3f(1e-3));
  var a = (airlight(ro, rd, t1, 30.0) + here) * A.core.y * (1.0 - A.core.z) * A.tune.y;
  if (A.tune.z > 0.0) { // rays: the shell and the cradle cut the light into fans
    var s = 0.0;
    for (var i = 0; i < 6; i++) {
      let q = ro + rd * (t1 * (f32(i) + 0.5 + 0.5 * hash21(pos.xy)) / 6.0); let w = normalize(q);
      s += smoothstep(0.48, 0.72, noise3(w * 6.0 + vec3f(0.0, A.misc.y * 0.12, 0.0)));
    }
    a *= mix(1.0, 0.45 + 1.1 * s / 6.0, A.tune.z);
  }
  // Inside the reactor the haze shows every hue. During the fight it is one color at a time.
  let hue = mix(coreField(d * 0.8).x + (hash21(pos.xy) - 0.5) * 0.9, coreField(vec3f(0.0)).x * 0.6, A.boomK.w);
  let trans = exp(-t1 * F.fog);
  l.r *= trans; l.g *= trans;
  // Cold air behind the Keeper, so the figure stands dark against it.
  let depth = saturate((ro.z + rd.z * t1 - 5.0) / 90.0); let up = exp(-dot(rd.xy, rd.xy) * 1.2);
  let hz = depth * depth * A.misc.w * 0.10 * up * step(60.0, t1);
  let add = a + hz;
  if (add > 0.0) {
    let share = add / max(add + l.r, 1e-4);
    // The haze takes over the ramp where it dominates.
    let r2 = select(COLD, ringRamp(hue), a > hz * 0.8);
    if (share > l.b * (1.0 - share)) { if (share > 0.65) { id.r = r2; } id.g = r2; l.b = share; }
    l.r += add;
  }
  return VOut(l, id);
}
