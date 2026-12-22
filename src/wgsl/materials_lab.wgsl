//#include "gbuffer"
//#include "materials_meta"
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
fn untone(v: f32) -> f32 { return -log(1.0 - pow(min(v, 0.985), 1.7)); }
fn flat_(uv: vec2f, layer: i32) -> GOut { // albedo shown as painted
  let t = textureSampleLevel(materials, nearestRepeat, uv, layer, 0.0); let m = MATERIAL_META[layer];
  let r = select(u32(m.x), u32(m.y), t.a > 0.5);
  return GOut(vec4f(untone(pow(t.r, 1.0 / 1.7)), t.b * t.b * 0.6, 0.0, 100.0), vec4u(r, r, FLAG_NOEDGE, 0u), vec4f(0.5, 0.5, 0.0, 0.0));
}
fn grey(v: f32) -> GOut { return GOut(vec4f(untone(v), 0.0, 0.0, 100.0), vec4u(WHITE, WHITE, FLAG_NOBLOOM, 0u), vec4f(0.5, 0.5, 0.0, 0.0)); }

@fragment fn tile(@builtin(position) pos: vec4f) -> GOut {
  let p = floor(pos.xy); let v = F.user[0].x;
  if (v >= 100.0) { // overview, 1:1
    let q = p - vec2f(16.0, 6.0); let c = floor(q / 132.0); let k = i32(c.x + c.y * 7.0) + i32(v - 100.0) * 28;
    let l = q - c * 132.0;
    if (any(q < vec2f(0.0)) || c.x > 6.0 || k > 30 || any(l >= vec2f(128.0))) { return grey(0.0); }
    return flat_((l + 0.5) / 128.0, k);
  }
  let layer = i32(v);
  if (p.x < 532.0) { let q = p - vec2f(14.0, 14.0); if (any(q < vec2f(0.0)) || any(q >= vec2f(512.0))) { return grey(0.0); } return flat_((q + 0.5) / 512.0, layer); }
  let q = p - vec2f(544.0, 14.0);
  if (all(q >= vec2f(0.0)) && all(q < vec2f(384.0, 384.0))) { return flat_((q + 0.5) / 128.0, layer); }
  let w = p - vec2f(544.0, 404.0); let i = floor(w.x / 134.0);
  if (all(w >= vec2f(0.0)) && w.y < 128.0 && w.x - i * 134.0 < 128.0 && i < 3.0) {
    let t = textureSampleLevel(materials, nearestRepeat, (vec2f(w.x - i * 134.0, w.y) + 0.5) / 128.0, layer, 0.0);
    return grey(select(select(t.a, t.b, i == 1.0), t.g, i == 0.0));
  }
  return grey(0.0);
}

// A corridor 8 m wide and 8 m high, built from the tiles, lit like the game would.
@fragment fn hall(@builtin(position) pos: vec4f) -> GOut {
  let rd = normalize(viewRay(pos.xy)); let ro = F.camPos;
  let tx = select((-4.0 - ro.x) / rd.x, (4.0 - ro.x) / rd.x, rd.x > 0.0);
  let ty = select((-4.0 - ro.y) / rd.y, (4.0 - ro.y) / rd.y, rd.y > 0.0);
  let tz = (32.0 - ro.z) / rd.z; var t = min(tx, ty); if (rd.z > 0.0) { t = min(t, tz); }
  let p = ro + rd * t; var n: vec3f; var uv: vec2f; var wall = 0;
  if (t == tx) { n = vec3f(-sign(rd.x), 0.0, 0.0); uv = vec2f(p.z * sign(rd.x), 4.0 - p.y); wall = select(3, 1, rd.x > 0.0); }
  else if (t == ty) { n = vec3f(0.0, -sign(rd.y), 0.0); uv = vec2f(p.z, 4.0 - p.x); wall = select(0, 2, rd.y > 0.0); }
  else { n = vec3f(0.0, 0.0, -1.0); uv = vec2f(p.x + 4.0, 4.0 - p.y); wall = 4; }
  let bay = i32(floor(p.z / 8.0)); let row = i32(F.user[0].y);
  let kit = F.user[1 + (row % 5)]; // x wall, y ceiling, z alternate wall, w floor
  var layer = i32(select(kit.x, kit.z, ((bay + wall / 2) & 1) == 1));
  if (wall == 2) { layer = i32(kit.y); } if (wall == 0) { layer = i32(kit.w); } if (wall == 4) { layer = i32(F.user[0].z); }
  let s = uv / 8.0; let foot = t * F.tanX * 2.0 * F.invRes.x / 8.0 * 128.0 / max(abs(dot(rd, n)), 0.12);
  let lod = max(0.0, log2(foot * 0.75)); let tx0 = textureSampleLevel(materials, nearestRepeat, s, layer, lod); let m = MATERIAL_META[layer];
  let e = 1.0 / 128.0; let hx = textureSampleLevel(materials, nearestRepeat, s + vec2f(e, 0.0), layer, lod).g - tx0.g; let hy = textureSampleLevel(materials, nearestRepeat, s + vec2f(0.0, e), layer, lod).g - tx0.g;
  var tu = vec3f(0.0, 0.0, 1.0); var tv = vec3f(0.0, -1.0, 0.0); if (wall == 3) { tu = vec3f(0.0, 0.0, -1.0); } if (wall == 0 || wall == 2) { tv = vec3f(-1.0, 0.0, 0.0); } if (wall == 4) { tu = vec3f(1.0, 0.0, 0.0); }
  let nn = normalize(n - (tu * hx + tv * hy) * 1.2 * exp2(-lod));
  let l = lightMesh(p, nn, -rd, tx0.r, m.z); let em = tx0.b * select(1.0, materialBlink(s, 7.0, F.beat), layer == 7) * 1.6;
  let ramp = select(u32(m.x), u32(m.y), tx0.a > 0.5);
  return GOut(vec4f(l.lum + em, em, litWeight(l) * (1.0 - step(0.5, tx0.a) * 0.6), t), vec4u(ramp, l.tintRamp & 15u, 0u, 0u), vec4f(octEncode(nn), f32(wall) / 8.0, 0.0));
}
