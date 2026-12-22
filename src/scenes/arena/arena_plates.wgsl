// The warship, the reactor's pipes and all torn-off armor: rigid plates, one draw.
//#include "arena_bind1"
struct Inst { x: vec4f, y: vec4f, z: vec4f, p: vec4f } // rows of a 3x4 matrix; p: flash, emission scale, visible, heat
@group(1) @binding(1) var<storage, read> inst: array<Inst>;

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f,
  @location(3) @interpolate(flat) a: vec4u, @location(4) @interpolate(flat) b: vec4f,
  @location(5) @interpolate(flat) id: u32, @location(6) lp: vec3f, @location(7) @interpolate(flat) q: vec4f,
  @location(8) @interpolate(flat) thru: u32,
}
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f, @location(3) a: vec4u, @location(4) b: vec4f,
  @location(5) plate: u32, @builtin(instance_index) ii: u32) -> VO {
  let m = inst[plate]; let h = vec4f(p, 1.0);
  var w = vec3f(dot(m.x, h), dot(m.y, h), dot(m.z, h));
  var nn = normalize(vec3f(dot(m.x.xyz, n.xyz), dot(m.y.xyz, n.xyz), dot(m.z.xyz, n.xyz)));
  var o: VO;
  if (ii == 1u) { // seen through the portal
    let bU = cross(A.pbF.xyz, A.pbR.xyz); let aU = cross(A.paF.xyz, A.paR.xyz);
    let d = w - A.pb.xyz; let l = vec3f(dot(d, A.pbR.xyz), dot(d, bU), dot(d, A.pbF.xyz));
    w = A.pa.xyz + A.paR.xyz * l.x + aU * l.y + A.paF.xyz * l.z;
    nn = A.paR.xyz * dot(nn, A.pbR.xyz) + aU * dot(nn, bU) + A.paF.xyz * dot(nn, A.pbF.xyz);
  }
  o.pos = select(F.viewProj * vec4f(w, 1.0), vec4f(0.0, 0.0, -1.0, 1.0), m.p.z < 0.5);
  o.wp = w; o.n = nn; o.uv = uv; o.a = a; o.b = b; o.id = plate; o.lp = p; o.q = m.p; o.thru = ii;
  return o;
}

// Armor first: one calm plate. Then a second level of detail: a panel line, a hatch, a row of rivets, wear.
fn plateTex(mat: u32, uv: vec2f, lp: vec3f, id: u32, ramp0: u32, albedo: f32) -> Texel {
  var t = Texel(albedo, ramp0, 0.0, 0u);
  if ((F.flags & (STRIP_TEX | GRAPHIC)) != 0u) { return t; }
  let g = floor(uv * 5.0); let h = hash21(g + f32(id) * 1.37); let r1 = hash1u(id * 3u + 1u); let r2 = hash1u(id * 3u + 2u); // 20 cm texels
  switch mat {
    case 1u, 2u: {
      t.albedo *= 0.94 + 0.12 * floor(noise3(vec3f(g * 0.05, f32(id))) * 3.0) / 3.0 + (h - 0.5) * 0.05;
      let c = floor((g + vec2f(r1, r2) * 40.0) / vec2f(26.0, 22.0)); let q = (g + floor(vec2f(r1, r2) * 40.0)) - c * vec2f(26.0, 22.0); let ch = hash21(c + f32(id) * 2.1);
      if (q.x < 1.0 || q.y < 1.0) { t.albedo *= 0.42; } else if (q.x < 2.0 || q.y < 2.0) { t.albedo *= 1.28; }
      else if ((q.x == 4.0 || q.y == 4.0) && fract((q.x + q.y) / 4.0) < 0.2 && ch > 0.4) { t.albedo *= 1.4; } // rivets along the seams
      if (ch > 0.62) { // a hatch, or a vent
        let e = q - vec2f(8.0, 7.0); let sz = select(vec2f(10.0, 9.0), vec2f(12.0, 6.0), ch > 0.8);
        if (e.x >= 0.0 && e.y >= 0.0 && e.x < sz.x && e.y < sz.y) {
          let edge = e.x < 1.0 || e.y < 1.0 || e.x >= sz.x - 1.0 || e.y >= sz.y - 1.0;
          if (edge) { t.albedo *= 0.5; } else if (ch > 0.8) { t.albedo *= select(1.1, 0.22, fract(e.y / 2.0) < 0.5); } else { t.albedo *= 1.12; if (abs(e.x - 5.0) < 1.0 && abs(e.y - 4.0) < 1.0) { t.albedo *= 1.35; } }
        }
      }
      if (mat == 2u) { // hazard stripes, worn
        let s = fract((g.x + g.y) / 14.0) < 0.5; if (noise3(vec3f(g * 0.16, f32(id) + 4.0)) < 0.66) { t.ramp = select(HAZARD, SLATE, s); t.albedo = select(0.72, 0.13, s) * (0.92 + 0.16 * h); }
      }
      let wear = noise3(vec3f(g.x * 0.22, g.y * 0.07, f32(id) * 1.3)); if (wear > 0.68) { t.ramp = RUST; t.albedo *= 0.72; }
    }
    case 10u: { t.albedo *= 0.92 + 0.14 * hash21(floor(lp.xy * 4.0) + floor(lp.z * 4.0)); }
    default: { let s = noise3(floor(lp * 2.2) + f32(id) * 3.7); t.albedo *= 0.88 + 0.24 * floor(s * 4.0) / 4.0; }
  }
  return t;
}
// The targeting lens: a black pupil in rings of ground glass. It narrows when it has us.
fn lensTex(uv: vec2f, power: f32) -> vec4f { // brightness, glow, ramp, -
  let r = length(uv); let a = atan2(uv.y, uv.x); let hunt = A.wall.w; let pupil = mix(0.40, 0.20, hunt);
  if (distance(uv, vec2f(-0.30, 0.34)) < 0.13) { return vec4f(2.4, 0.4, f32(WHITE), 0.0); } // a window's worth of reflection
  if (r < pupil) { return vec4f(select(0.0, 1.8, r < 0.07) * power, 0.0, f32(TRIM), 0.0); }
  let fib = 0.55 + 0.45 * step(0.45, noise3(vec3f(cos(a) * 9.0, sin(a) * 9.0, r * 2.0)));
  if (r < pupil + 0.045) { return vec4f(1.5 * power, 0.8 * power, f32(WHITE), 0.0); } // a hot edge to the pupil
  if (r < 0.74) { let k = 1.0 - smoothstep(pupil, 0.78, r); return vec4f((0.16 + 0.75 * k * k) * fib * power, (0.10 + 0.30 * k) * power, select(f32(TRIM), f32(SODIUM), r < mix(pupil, 0.74, 0.30)), 0.0); }
  if (r < 0.78) { return vec4f(0.03, 0.0, f32(STEEL), 0.0); }
  let mark = fract(a / TAU * 4.0 + A.misc.x * 0.25) < 0.045; if (r < 0.90 && mark) { return vec4f(1.2 * power, 0.3, f32(HAZARD), 0.0); }
  return vec4f(0.10, 0.0, f32(STEEL), 0.0);
}

@fragment fn fs(v: VO, @builtin(front_facing) ff: bool) -> GOut {
  if (v.thru == 1u) { // keep only what is seen through the hole
    let r = v.wp - F.camPos; let k = dot(A.pa.xyz - F.camPos, A.paF.xyz) / dot(r, A.paF.xyz);
    if (k > 1.0 || k < 0.0 || distance(F.camPos + r * k, A.pa.xyz) > A.pa.w) { discard; }
  }
  let dist = distance(v.wp, F.camPos); let view = (F.camPos - v.wp) / dist;
  var n = normalize(v.n); if (dot(n, view) < 0.0) { n = -n; }
  let mat = v.a.y; let id = f32(v.id % 247u + 4u) / 255.0;
  let t = plateTex(mat, v.uv, v.lp, v.id, v.a.x, v.b.x);
  var emit = f32(v.a.z) / 255.0 * 4.0 * v.q.y;
  if (mat == 6u) { // glass pipe: color runs toward the core
    let along = v.uv.y; let flow = along * 0.11 + F.world * 1.5 + f32(v.a.w) * 0.37;
    let pulse = smoothstep(0.25, 0.95, 0.5 + 0.5 * sin(flow * TAU * 0.5)) * 0.8 + 0.2;
    let fres = pow(1.0 - abs(dot(n, view)), 2.0);
    let lum = v.q.y * (0.22 + 0.75 * pulse) * (0.45 + 0.75 * abs(dot(n, view))) + fres * 0.35;
    return GOut(vec4f(lum, lum * 0.35 * pulse, 0.0, dist), vec4u(v.a.x, v.a.x, 0u, 0u), vec4f(octEncode(n), id, 0.0));
  }
  // Seen through a portal, a plate is still lit where it really is.
  var lp = v.wp; var lv = view; if (v.thru == 1u) { lp = farPoint(v.wp); n = farDir(n); lv = farDir(view); }
  var l = arenaLit(lp, n, lv, t.albedo, v.b.y);
  // A cold edge from the lamps behind it. This is what cuts the figure out of the dark.
  let rim = pow(1.0 - max(dot(n, lv), 0.0), 3.0) * smoothstep(-0.2, 0.7, dot(n, normalize(vec3f(0.0, 0.45, 1.0)))) * A.misc.w;
  litAdd(&l, rim * 0.7, COLD, 0.5);
  if (mat == 7u) { l.lum *= 0.30; l.tintLum *= 0.30; }
  if (mat == 4u || mat == 3u || mat == 5u || mat == 12u) { l.lum *= 0.15; l.tintLum *= 0.15; }
  var ramp = t.ramp; var flag = 0u;
  if (mat == 4u && (F.flags & STRIP_TEX) == 0u) { let q = lensTex(v.uv, v.q.y); emit = q.x; l = Lit(0.0, 0.0, 255u); ramp = u32(q.z); flag = FLAG_NOEDGE; }
  if (mat == 11u) { emit *= 0.75 + 0.5 * noise3(vec3f(v.lp.xy * 1.7, F.world * 9.0)); if (emit > 1.7) { ramp = WHITE; } } // engines burn unevenly
  if ((F.flags & STRIP_LIGHT) != 0u) { l = Lit(t.albedo * 0.34, 0.0, 255u); }
  // A fresh blow leaves the edges glowing.
  if (v.q.w > 0.02) { let e = v.q.w * select(0.35, 1.3, mat == 10u); if (e > l.lum) { ramp = select(TRIM, SODIUM, e > 0.6); l.tintLum = 0.0; } l.lum += e; emit += e * 0.4; }
  l.lum += v.q.x; // hit flash
  var lum = l.lum + emit; var glow = emit;
  if ((F.flags & STRIP_SURF) != 0u || A.extra.w > 0.5) { lum = 0.0; glow = 0.0; if (v.q.w > 0.03 && A.extra.w < 0.5) { lum = v.q.w * v.q.w * 1.1; glow = lum * 0.5; ramp = select(select(VEIN_A, TRIM, v.q.w > 0.35), SODIUM, v.q.w > 0.7); l = Lit(0.0, 0.0, 255u); } } // even as wire, a plate that tears loose burns
  return GOut(vec4f(lum, glow, litWeight(l), dist), vec4u(ramp, l.tintRamp & 15u, flag, 0u), vec4f(octEncode(n), id, 0.0));
}
