// The cockpit interior: chunky 3 mm texels, small instruments, and the map display.
//#include "gbuffer"
//#include "mesh_tex"

struct Cockpit {
  m0: vec4f, m1: vec4f, m2: vec4f,
  damage: f32, digits: f32, glass: f32, power: f32,
  alarm: f32, keys: f32, keyFlash: f32, p2: f32,
}
@group(1) @binding(0) var<uniform> C: Cockpit;
@group(1) @binding(1) var display: texture_2d<f32>;

const PANEL = 220u; const SWITCHES = 221u; const GAUGE = 222u; const DIGITS = 223u; const MAPGLASS = 224u;
const LAMP = 225u; const CRACK = 226u; const CABLE = 227u; const SPARK = 228u; const KEYSLOT = 229u;

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) @interpolate(flat) n: vec3f, @location(2) op: vec3f, @location(3) uv: vec2f,
  @location(4) @interpolate(flat) a: vec4u, @location(5) @interpolate(flat) b: vec4f, @location(6) @interpolate(flat) on: vec3f,
}

@vertex fn vs(@location(0) p0: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f, @location(3) a: vec4u, @location(4) b: vec4f) -> VO {
  var p = p0;
  let code = u32(round(b.z * 255.0));
  var show = true; var dead = 0.0;
  if (code >= 128u) { show = C.damage >= f32(code - 128u) / 63.0 + 0.001; }
  else if (code >= 64u) { show = C.damage < f32(code - 64u) / 63.0 + 0.001; }
  else if (code > 0u) { dead = step(f32(code - 1u) / 62.0, C.damage); }
  if (a.w == 61u || a.w >= 70u) { // swinging cable
    let k = clamp((0.262 - p.y) / 0.18, 0.0, 1.3);
    let s = sin(F.world * 3.1) * 0.35 + sin(F.world * 5.3 + 1.0) * 0.12;
    p.x += s * k * 0.05; p.z += cos(F.world * 2.3) * k * 0.012;
  }
  if (a.w >= 70u) { // sparks: thrown from the torn end, one burst every so often
    let i = f32(a.w - 70u); let cyc = F.world * 1.7 + floor(i / 5.0) * 0.37; let k = floor(cyc); let t = fract(cyc);
    let r = vec3f(hash11(k * 3.1 + i), hash11(k * 5.7 + i * 1.3), hash11(k * 7.3 + i * 2.1)) - 0.5;
    p += (r * vec3f(0.5, 0.3, 0.2) + vec3f(0.0, 0.1, 0.0)) * t - vec3f(0.0, 0.55, 0.0) * t * t;
    if (t > 0.45 + 0.3 * r.x || hash11(k * 9.1) < 0.35) { show = false; }
  }
  let q = vec4f(p, 1.0);
  let w = vec3f(dot(C.m0, q), dot(C.m1, q), dot(C.m2, q));
  let nn = vec3f(dot(C.m0.xyz, n.xyz), dot(C.m1.xyz, n.xyz), dot(C.m2.xyz, n.xyz));
  var clip = F.viewProj * vec4f(w, 1.0);
  if (!show) { clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return VO(clip, w, nn, p, uv, a, vec4f(b.x, b.y, dead, b.w), n.xyz);
}

// 5x7 pixel digits: 20 bits for the top four rows, 15 for the rest.
fn digitBit(d: u32, c: vec2i) -> f32 {
  if (any(c < vec2i(0)) || c.x > 4 || c.y > 6) { return 0.0; }
  let f = array<vec2u, 10>(
    vec2u(0x74675u, 0x662eu), vec2u(0x23084u, 0x108eu), vec2u(0x74426u, 0x221fu),
    vec2u(0x74426u, 0x62eu), vec2u(0x11952u, 0x7c42u), vec2u(0xfc3c1u, 0x62eu),
    vec2u(0x3221eu, 0x462eu), vec2u(0xf8444u, 0x2108u), vec2u(0x7462eu, 0x462eu),
    vec2u(0x7462fu, 0x44cu));
  let g = f[d % 10u]; let i = u32(c.y * 5 + c.x);
  if (i < 20u) { return f32((g.x >> (19u - i)) & 1u); }
  return f32((g.y >> (34u - i)) & 1u);
}

@fragment fn fs(v: VO) -> GOut {
  let mat = v.a.y; let part = v.a.w;
  let n = normalize(v.n); let V = normalize(F.camPos - v.wp); let d = distance(F.camPos, v.wp);
  let px = length(fwidth(v.op));
  let T = 0.0032; let fade = 1.0 - smoothstep(T * 0.7, T * 1.6, px);
  let cell = floor(v.op / T - v.on * 0.02); let g = hash31(cell);
  let grime = noise3(floor(v.op / T) * T * 26.0);
  let baseE = f32(v.a.z) / 255.0 * 4.0;
  var ramp = v.a.x; var a = v.b.x; var e = 0.0; var gloss = v.b.y; var flags = FLAG_NOFOG | FLAG_COCKPIT;

  switch mat {
    case PANEL: {
      let q = floor(v.uv / T); let m = vec2f(26.0, 18.0); let id = floor(q / m); let c = q - id * m; let h = hash21(id + 2.0);
      var k = 0.95 + 0.12 * step3(h) - 0.07 * step(0.88, g);
      if (c.x < 1.0 || c.y < 1.0) { k = 0.55; } else if (c.x < 2.0 || c.y < 2.0) { k *= 1.25; }
      else if ((c.x == 4.0 || c.x == m.x - 3.0) && (c.y == 4.0 || c.y == m.y - 3.0)) { k = 0.5; }
      if (h > 0.7 && c.x > 7.0 && c.x < 20.0 && c.y > 6.0 && c.y < 14.0) { k = select(0.95, 0.42, (c.y % 2.0) == 1.0); }
      k *= 1.0 - 0.3 * smoothstep(0.5, 0.8, grime) + 0.35 * step(0.985, g);
      a *= mix(0.95, k, fade);
    }
    case SWITCHES: { // rows of toggles, buttons and small gauges, chosen per block
      let q = floor(v.uv / T); let m = vec2f(9.0, 9.0); let id = floor(q / m); let c = q - id * m;
      let h = hash21(id + 5.0); let h2 = hash21(id * 1.3 + 11.0);
      let grp = floor(id / vec2f(4.0, 3.0)); let gc = id - grp * vec2f(4.0, 3.0);
      var k = 0.8 - 0.06 * step(0.85, g);
      if (gc.x < 1.0 && c.x < 1.0) { k = 0.45; } if (gc.y < 1.0 && c.y < 1.0) { k = 0.45; }
      let inside = c.x > 2.0 && c.x < 7.0 && c.y > 2.0 && c.y < 7.0;
      if (h < 0.42) { // button
        if (inside) {
          k = select(1.25, 0.5, c.x == 6.0 || c.y == 6.0);
          let lit = step(0.62, h2) * step(0.35, hash21(id + floor(F.song * (0.4 + h2)) * 0.7));
          if (lit > 0.5 && c.x > 3.0 && c.x < 6.0 && c.y > 3.0 && c.y < 6.0) {
            let rr = array<u32, 4>(PHOSPHOR, SODIUM, PHOSPHOR, TRIM); ramp = rr[u32(h2 * 97.0) % 4u]; e = 0.95;
          }
        } else if (c.x > 1.0 && c.x < 8.0 && c.y > 1.0 && c.y < 8.0) { k = 0.5; }
      } else if (h < 0.7) { // toggle
        if (c.x > 2.0 && c.x < 6.0 && c.y > 1.0 && c.y < 8.0) { k = 0.35; }
        let up = h2 > 0.5; if (c.x == 4.0 && ((up && c.y < 5.0) || (!up && c.y > 3.0)) && c.y > 1.0 && c.y < 8.0) { k = 1.7; }
      } else if (h < 0.82) { // label strip
        if (c.y > 2.0 && c.y < 6.0 && c.x > 0.0) { k = select(0.3, 1.5, hash21(q) > 0.45 && c.y == 4.0); }
      }
      a *= mix(0.8, k, fade);
    }
    case GAUGE: { // hull integrity: our ship from above, plates going dark
      let q = floor(v.uv * vec2f(40.0, 27.0)); let c = q - vec2f(20.0, 13.0); let ax = abs(c.x);
      var s = 0.0; let y = c.y;
      let half = select(select(2.4, 4.1, y < 4.0), 0.4 + (y + 12.0) * 0.29, y < 0.5); // dart, cheeks, waist
      if (ax <= half && y >= -12.0 && y < 10.0) { s = select(1.0, 0.25, ax < 2.0 && y > -4.0 && y < 1.0); }
      let k = (ax - 2.7) / 5.5; // wings rake forward
      let onWing = ax > half && k > 0.0 && k < 1.0 && y > 4.0 - 3.6 * k && y < 9.6 - 4.8 * k; if (onWing) { s = 0.8; }
      if (ax >= 8.0 && ax <= 9.0 && y > -3.0 && y < 7.0) { s = 1.0; } // guns
      if (ax == 9.0 && y > -10.0 && y <= -3.0) { s = 0.6; }
      if (ax >= 1.0 && ax <= 3.0 && y >= 10.0 && y < 12.0) { s = 0.45; } // engines
      let bad = (c.x < 0.0 && y > 6.0 && ax < 4.0 && C.damage > 0.65) || (c.x < 0.0 && onWing && C.damage > 0.3) || (c.x > 0.0 && onWing && k > 0.4 && C.damage > 0.45);
      let blink = step(0.5, fract(F.beat));
      e = 0.10 + s * select(0.9, 0.25 + 0.9 * blink, bad); if (s > 0.5 && bad) { ramp = TRIM; }
      let bar = q.x > 34.0 && q.x < 38.0 && q.y > 2.0 && q.y < 25.0;
      if (bar) { e = select(0.18, 1.1, (25.0 - q.y) / 23.0 < 1.0 - C.damage * 0.85 && (q.y % 3.0) > 0.0); }
      if (q.x < 4.0 && q.x > 0.0 && (q.y % 4.0) < 2.0) { e = 0.55; }
      e *= baseE * C.power * (0.9 + 0.1 * ((q.y % 2.0)));
    }
    case DIGITS: {
      let q = vec2i(floor(v.uv * vec2f(36.0, 20.0))); var on = 0.0;
      let N = i32(round(C.digits));
      if (N >= 0) {
        let len = select(select(1, 2, N > 9), 3, N > 99); let w = len * 6 - 1; let x0 = (18 - w) / 2 + 0;
        let cq = vec2i(q.x / 2, (q.y - 3) / 2); var div = 1; for (var i = 1; i < len; i++) { div *= 10; }
        for (var i = 0; i < len; i++) { on = max(on, digitBit(u32((N / div) % 10), cq - vec2i(x0 + i * 6, 0))); div /= 10; }
        if (q.y < 3) { on = 0.0; }
      } else { // idle: a slow trace
        let y = 10.0 + 5.0 * sin(f32(q.x) * 0.45 + floor(F.song * 8.0) * 0.4) * sin(f32(q.x) * 0.09 + F.song);
        on = select(0.0, 0.7, abs(f32(q.y) - y) < 1.0); ramp = PHOSPHOR;
      }
      e = (0.07 + 1.25 * on) * baseE * C.power;
    }
    case MAPGLASS: {
      let dim = vec2f(textureDimensions(display)); let t = textureLoad(display, vec2i(clamp(v.uv * dim, vec2f(0.0), dim - 1.0)), 0);
      ramp = u32(round(t.g * 15.0)); flags |= FLAG_GLASS | FLAG_NOEDGE;
      // No lighting on the pane, so flying into it is seamless.
      return GOut(vec4f(t.r * C.glass, t.r * C.glass * 0.25, 0.0, d), vec4u(ramp, 0u, flags | FLAG_NOBLOOM, 0u), vec4f(octEncode(n), 0.5, 0.0));
    }
    case KEYSLOT: { // a small key drawn on 15 x 9 pixels: faint until we hold it
      let q = floor(v.uv * vec2f(15.0, 9.0)); let i = part - 64u; let held = (u32(C.keys + 0.5) >> i) & 1u;
      let r = abs(q - vec2f(3.0, 4.0)); let bow = (max(r.x, r.y) == 2.0 && (r.x + r.y) < 4.0) || (r.x == 1.0 && r.y == 1.0);
      let blade = q.y == 4.0 && q.x >= 5.0 && q.x <= 12.0;
      let teeth = (q.x == 9.0 && q.y == 5.0) || ((q.x == 11.0 || q.x == 12.0) && (q.y == 5.0 || q.y == 6.0));
      let glyph = bow || blade || teeth;
      let newest = held == 1u && (u32(C.keys + 0.5) >> (i + 1u)) == 0u;
      let fl = select(0.0, C.keyFlash, newest);
      if (held == 0u) { a = 0.03; gloss = 0.0; } // an empty slot is dead glass: stray light must not make it look lit
      e = select(select(0.004, 0.035, glyph), select(0.42, 0.95, glyph), held == 1u) * baseE * C.power + fl * select(2.6, 1.2, glyph);
    }
    case LAMP: {
      let r = f32(part % 7u); let al = step(0.5, fract(F.beat * 0.5 + r * 0.13));
      e = baseE * C.power * (1.0 - v.b.z) * mix(1.0, 0.25 + 1.4 * al, C.alarm); a = 0.3;
    }
    case CRACK: { e = baseE; gloss = 0.0; }
    case SPARK: { e = baseE; }
    case CABLE: { a *= select(1.0, 1.6, (floor(v.op.y / T) % 5.0) == 0.0); }
    default: {
      let s = meshSurface(mat, v.uv * 14.0, v.op * 14.0, v.on, px * 14.0, px * 14.0, 0.0);
      a *= s.albedo; if (s.ramp < 16u) { ramp = s.ramp; }
    }
  }
  if ((F.flags & STRIP_TEX) != 0u) { a = v.b.x; }

  var lum = 0.0; var tint = 0u; var w = 0.0;
  if ((F.flags & STRIP_LIGHT) != 0u) { lum = a * 0.45 + e; }
  else if ((F.flags & GRAPHIC) != 0u) { lum = select(0.0, 2.5, (n.y > 0.8 && v.b.x > 0.6) || e > 0.6); }
  else {
    // Light comes in through the windshield, so surfaces facing the pilot still catch some of it.
    var l = Lit(F.ambient * a * (0.35 + 0.25 * n.y), 0.0, 255u);
    for (var i = 0u; i < F.lightCount; i++) {
      let L0 = lights[i]; let at = lightAt(L0, v.wp).x; if (at < 0.0008) { continue; }
      let L = normalize(L0.pos - v.wp); let ndl = dot(n, L);
      let h = normalize(L + V); let sp = pow(max(dot(n, h), 0.0), 26.0) * gloss * 1.2;
      litAdd(&l, at * (max(ndl, 0.0) * 0.85 + max(ndl * 0.5 + 0.5, 0.0) * 0.12) * a + at * sp * step(0.0, ndl), L0.ramp, 0.5);
    }
    // Glow of the map display on the parts around it.
    let gp = vec3f(0.0, -0.225, 0.59) - v.op; let gd = dot(gp, gp);
    litAdd(&l, C.glass * C.power * 0.05 * max(dot(normalize(gp + vec3f(0.0, 0.0, -0.08)), v.on) * 0.7 + 0.3, 0.0) * a * 0.03 / (0.012 + gd), PHOSPHOR, 0.8);
    lum = l.lum + e; tint = l.tintRamp & 15u; w = litWeight(l) * (1.0 - saturate(e * 3.0));
  }
  var glow = select(e * 0.5, 0.0, (F.flags & GRAPHIC) != 0u);
  if ((F.flags & STRIP_SURF) != 0u) { lum = 0.0; glow = 0.0; w = 0.0; }
  if (mat == CRACK || mat == SPARK) { flags |= FLAG_NOEDGE; }
  return GOut(vec4f(lum, glow, w, d), vec4u(ramp, tint, flags, 0u), vec4f(octEncode(n), f32((part * 11u) % 251u + 3u) / 255.0, 0.0));
}
