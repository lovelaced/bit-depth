// The Keeper's body, the pipes and all loose machinery: rigid plates, one draw.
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

fn plateTex(mat: u32, uv: vec2f, lp: vec3f, id: u32, ramp0: u32, albedo: f32) -> Texel {
  var t = Texel(albedo, ramp0, 0.0, 0u);
  if ((F.flags & (STRIP_TEX | GRAPHIC)) != 0u) { return t; }
  let g = floor(uv * 32.0); let h = hash21(g + f32(id) * 1.37);
  switch mat {
    case 1u: { // wall panel: seams, rivets, stains
      let q = fract(uv * vec2f(2.0, 2.0) + vec2f(0.0, hash1u(id) * 0.5)) * 16.0; let c = floor(q);
      t.albedo *= 0.86 + 0.22 * hash21(floor(uv * 2.0) + f32(id)) + (h - 0.5) * 0.12;
      if (c.x < 1.0 || c.y < 1.0) { t.albedo *= 0.42; } else if (c.x < 2.0 || c.y < 2.0) { t.albedo *= 1.35; }
      if ((c.x == 3.0 || c.x == 13.0) && (c.y == 3.0 || c.y == 13.0)) { t.albedo *= 1.55; }
      let s = noise3(vec3f(g * vec2f(0.22, 0.07), f32(id))); if (s > 0.6) { t.ramp = RUST; t.albedo *= 0.8; }
    }
    case 2u: { // mine door: hazard frame, two leaves, boss plate
      let e = min(min(g.x, g.y), min(31.0 - g.x, 31.0 - g.y));
      t.albedo *= 0.9 + (h - 0.5) * 0.12;
      if (e < 4.0) { let s = fract((g.x + g.y) / 8.0) < 0.5; t.ramp = select(HAZARD, SLATE, s); t.albedo = select(0.75, 0.12, s); }
      else if (e < 5.0) { t.albedo *= 0.4; }
      else { if (abs(g.x - 15.5) < 1.0) { t.albedo *= 0.25; } if (fract(g.y / 9.0) < 0.12) { t.albedo *= 0.5; } if (abs(g.y - 16.0) < 3.0) { t.albedo *= 1.3; } }
    }
    case 9u, 10u: { t.albedo *= 0.92 + (h - 0.5) * 0.14; }
    default: { let s = noise3(floor(lp * 2.2) + f32(id) * 3.7); t.albedo *= 0.88 + 0.24 * floor(s * 4.0) / 4.0; }
  }
  return t;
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
  if (mat == 7u) { l.lum *= 0.16; l.tintLum *= 0.16; }
  if (mat == 4u || mat == 3u || mat == 5u) { l.lum = 0.0; l.tintLum = 0.0; }
  if ((F.flags & STRIP_LIGHT) != 0u) { l = Lit(t.albedo * 0.34, 0.0, 255u); }
  l.lum += v.q.x; // hit flash
  var lum = l.lum + emit; var glow = emit;
  if ((F.flags & STRIP_SURF) != 0u || A.extra.w > 0.5) { lum = 0.0; glow = 0.0; }
  return GOut(vec4f(lum, glow, litWeight(l), dist), vec4u(t.ramp, l.tintRamp & 15u, 0u, 0u), vec4f(octEncode(n), id, 0.0));
}
