// Everything between "geometry wrote a brightness" and "a palette index became a color".
//#include "gbuffer"

struct Post {
  exposure: f32, gamma: f32, bloom: f32, bloomThreshold: f32,
  shades: f32, dither: f32, line: f32, lineRamp: f32,
  lineLum: f32, lineOnly: f32, duotone: f32, pack: f32,
  persist: f32, zoom: f32, twist: f32, mosh: f32,
  drift: vec2f, melt: f32, altAll: f32,
  waveCenter: vec3f, waveRadius: f32,
  waveWidth: f32, fresh: f32, streak: f32, flood: f32, // fresh = 1: history is empty. streak: comet tails. flood: light eats the frame (2-color mode)
  rampHue: array<vec4f, 16>, // OKLab a, b of each ramp's middle shade
}
@group(1) @binding(0) var<uniform> P: Post;
@group(1) @binding(1) var lumTex: texture_2d<f32>;
@group(1) @binding(2) var idxTex: texture_2d<u32>;
@group(1) @binding(3) var nrmTex: texture_2d<f32>;
@group(1) @binding(4) var bloomTex: texture_2d<f32>;
@group(1) @binding(5) var linearClamp: sampler;
@group(1) @binding(6) var indexTex: texture_2d<u32>;   // quantized index, or feedback history
@group(1) @binding(7) var historyTex: texture_2d<u32>;
@group(1) @binding(8) var lumTexB: texture_2d<f32>;    // the second world

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> VOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return VOut(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

// ---- Dither -------------------------------------------------------------------------------------
fn bayer8(p: vec2u) -> f32 {
  var v = 0u; let x = p.x ^ p.y; let y = p.y;
  v = ((x & 1u) << 5u) | ((y & 1u) << 4u) | ((x & 2u) << 2u) | ((y & 2u) << 1u) | ((x & 4u) >> 1u) | ((y & 4u) >> 2u);
  return (f32(v) + 0.5) / 64.0;
}
fn bayer4(p: vec2u) -> f32 {
  let x = p.x ^ p.y; let y = p.y;
  let v = ((x & 1u) << 3u) | ((y & 1u) << 2u) | (x & 2u) | ((y & 2u) >> 1u);
  return (f32(v) + 0.5) / 16.0;
}

// ---- Bloom: brightness plus a hue direction, so glow can carry a ramp ---------------------------
@fragment fn bloomExtract(v: VOut) -> @location(0) vec4f {
  let p = vec2i(v.pos.xy) * 2; var s = vec4f(0.0);
  let mx = vec2i(F.res) - 1;
  for (var i = 0; i < 4; i++) {
    let q = min(p + vec2i(i & 1, i >> 1u), mx);
    let l = textureLoad(lumTex, q, 0); let id = textureLoad(idxTex, q, 0);
    if ((id.b & FLAG_NOBLOOM) != 0u) { continue; }
    let e = min(l.g + max(l.r - P.bloomThreshold, 0.0) * 0.6, 12.0);
    let hue = mix(P.rampHue[id.r & 15u].xy, P.rampHue[id.g & 15u].xy, l.b);
    s += vec4f(e, hue * e, 0.0);
  }
  return s * 0.25;
}
@fragment fn bloomDown(v: VOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(bloomTex)); var s = textureSample(bloomTex, linearClamp, v.uv) * 4.0;
  s += textureSample(bloomTex, linearClamp, v.uv + t * vec2f(-1.0, -1.0));
  s += textureSample(bloomTex, linearClamp, v.uv + t * vec2f(1.0, -1.0));
  s += textureSample(bloomTex, linearClamp, v.uv + t * vec2f(-1.0, 1.0));
  s += textureSample(bloomTex, linearClamp, v.uv + t * vec2f(1.0, 1.0));
  return s / 8.0;
}
@fragment fn bloomUp(v: VOut) -> @location(0) vec4f { // additive over the next larger level
  let t = 1.0 / vec2f(textureDimensions(bloomTex)); var s = textureSample(bloomTex, linearClamp, v.uv) * 4.0;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1u) * 2.0 - 1.0);
    s += textureSample(bloomTex, linearClamp, v.uv + t * o) * 2.0;
    s += textureSample(bloomTex, linearClamp, v.uv + t * o.xy * vec2f(1.6, 0.0));
  }
  return s / 16.0 * 0.85;
}

// ---- Edges --------------------------------------------------------------------------------------
fn edgeAt(p: vec2i, dist: f32) -> f32 {
  let mx = vec2i(F.res) - 1;
  let n0 = textureLoad(nrmTex, p, 0);
  let r = min(p + vec2i(1, 0), mx); let d = min(p + vec2i(0, 1), mx);
  let nr = textureLoad(nrmTex, r, 0); let nd = textureLoad(nrmTex, d, 0);
  let n = octDecode(n0.rg);
  let bend = max(1.0 - dot(n, octDecode(nr.rg)), 1.0 - dot(n, octDecode(nd.rg)));
  var e = smoothstep(0.06, 0.22, bend);
  e = max(e, step(0.002, max(abs(n0.b - nr.b), abs(n0.b - nd.b))));
  let zr = textureLoad(lumTex, r, 0).a; let zd = textureLoad(lumTex, d, 0).a;
  let zl = textureLoad(lumTex, max(p - vec2i(1, 0), vec2i(0)), 0).a;
  let zu = textureLoad(lumTex, max(p - vec2i(0, 1), vec2i(0)), 0).a;
  let curve = max(abs(zr + zl - 2.0 * dist), abs(zd + zu - 2.0 * dist)) / max(dist, 0.1);
  e = max(e, smoothstep(0.04, 0.10, curve));
  return max(e, n0.a);
}

/** Lines for the 2-color section: bold up close, and only outlines inside the cockpit. */
fn edgeBold(p: vec2i, dist: f32, cockpit: bool) -> f32 {
  let mx = vec2i(F.res) - 1;
  if (cockpit) {
    var e = 0.0;
    for (var i = 0; i < 4; i++) {
      let o = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1))[i];
      let q = clamp(p + o, vec2i(0), mx);
      if ((textureLoad(idxTex, q, 0).b & FLAG_COCKPIT) == 0u) { return 1.0; }
      e = max(e, step(0.05, (textureLoad(lumTex, q, 0).a - dist) / max(dist, 0.05)));
    }
    return e;
  }
  var e = edgeAt(p, dist);
  if (dist < 34.0) { e = max(e, edgeAt(min(p + vec2i(1, 0), mx), textureLoad(lumTex, min(p + vec2i(1, 0), mx), 0).a)); }
  if (dist < 14.0) { e = max(e, edgeAt(min(p + vec2i(0, 1), mx), textureLoad(lumTex, min(p + vec2i(0, 1), mx), 0).a)); }
  return e * smoothstep(130.0, 95.0, dist);
}

fn tone(b: f32) -> f32 { return pow(1.0 - exp(-max(b, 0.0) * P.exposure * F.exposure), 1.0 / P.gamma); }

struct Quant { @location(0) index: vec2u }
@fragment fn quantize(v: VOut) -> Quant {
  let p = vec2i(v.pos.xy); let up = vec2u(v.pos.xy);
  let l = textureLoad(lumTex, p, 0); let id = textureLoad(idxTex, p, 0);
  let flags = id.b;
  var th = bayer8(up);
  if ((flags & FLAG_ANCHOR) != 0u) { th = (f32(id.a) + 0.5) / 256.0; }
  let th2 = bayer4(up.yx + vec2u(1u, 2u));
  let lv = P.shades - 1.0;

  var ramp = id.r & 15u;
  if (l.b > th2) { ramp = id.g & 15u; }
  let bl = textureSampleLevel(bloomTex, linearClamp, v.uv, 0.0) * P.bloom * select(1.0, 0.25, (flags & FLAG_COCKPIT) != 0u);
  var b = l.r + bl.r;
  // Glow that outshines the surface takes over the ramp, by the same dither.
  let share = bl.r / max(b, 1e-4);
  let hue = bl.gb / max(bl.r, 1e-5); let sat = length(hue);
  if (share * smoothstep(0.02, 0.07, sat) > th2 + 0.12) {
    var best = -1.0; let h = hue / max(sat, 1e-5);
    for (var i = 4u; i < 15u; i++) {
      let rh = P.rampHue[i].xy; let q = dot(rh, h) - 0.35 * abs(length(rh) - sat);
      if (q > best) { best = q; ramp = i; }
    }
  }
  let dist = l.a;
  var s01 = tone(b);
  var edge = 0.0;
  if (P.line > 0.0 || P.duotone > 0.0) {
    if ((flags & FLAG_NOEDGE) == 0u) {
      if ((F.flags & 8u) != 0u) { edge = edgeBold(p, dist, (flags & FLAG_COCKPIT) != 0u); }
      else { edge = edgeAt(p, dist) * smoothstep(260.0, 40.0, dist); }
    }
  }
  if (P.line > 0.0 && P.duotone < 0.99) {
    let fill = s01 * (1.0 - P.lineOnly * P.line);
    let e = edge * P.line * select(1.0, 0.4, (flags & FLAG_COCKPIT) != 0u && (F.flags & 8u) == 0u);
    s01 = mix(fill, max(fill, P.lineLum * (0.45 + 0.55 * exp(-dist * 0.02))), e);
    if (e > 0.5 && P.lineRamp >= 0.0) { ramp = u32(P.lineRamp); }
  }
  if (P.duotone > 0.0) {
    // Ink and paper. Lines are always paper; fills use a short halftone range so shapes stay solid.
    let burn = saturate(P.flood * 2.6 - length((v.uv - vec2f(0.5, 0.42)) * vec2f(1.5, 1.0)) * 1.3);
    let tonal = max(smoothstep(0.20, 0.80, s01), burn);
    if (burn > 0.5) { edge = 0.0; }
    let on = select(0.0, 1.0, tonal > th * 0.8 + 0.1);
    // Lines are paper on ink, and ink on paper.
    let line = step(0.5, edge);
    s01 = mix(s01, select(on, select(1.0, 0.0, tonal > 0.55), line > 0.5), P.duotone);
    if (P.duotone > 0.99) { return Quant(vec2u(ramp * 16u + select(0u, 15u, s01 > 0.5), 0u)); }
  }

  var alt = P.altAll > 0.5 || (flags & FLAG_ALT) != 0u;
  if (P.waveRadius >= 0.0 && dist < 5000.0) {
    let pos = F.camPos + normalize(viewRay(v.pos.xy)) * dist;
    let r = distance(pos, P.waveCenter) - P.waveRadius + (hash21(floor(v.pos.xy / 3.0)) - 0.5) * P.waveWidth * 0.35;
    if (r < 0.0) { alt = !alt; }
    s01 = max(s01, (1.0 - smoothstep(0.0, P.waveWidth, abs(r))) * 0.92);
  }
  let level = clamp(floor(s01 * lv + mix(0.5, th, P.dither)), 0.0, lv);
  let shade = u32(round(level * 15.0 / lv));
  var g = select(0u, 1u, alt);
  if ((flags & FLAG_GLASS) != 0u) { g |= 2u; }
  if ((flags & FLAG_COCKPIT) != 0u) { g |= 4u; }
  if (P.pack > 0.5) { // two worlds, one byte: this one in the high four bits, the other in the low four
    let other = tone(textureLoad(lumTexB, p, 0).r);
    let low = u32(clamp(floor(other * 15.0 + mix(0.5, th, P.dither)), 0.0, 15.0));
    return Quant(vec2u(shade * 16u + select(low, shade, (flags & FLAG_COCKPIT) != 0u), g & 6u)); // the cockpit is the same in both
  }
  return Quant(vec2u(ramp * 16u + shade, g));
}

// ---- Feedback. Indices are moved or kept, never averaged ----------------------------------------
@fragment fn feedback(v: VOut) -> Quant {
  let p = vec2i(v.pos.xy); let cur = textureLoad(indexTex, p, 0).rg;
  if ((cur.g & 4u) != 0u || P.fresh > 0.5) { return Quant(cur); }
  let c = v.pos.xy - F.res * 0.5;
  var q = rot2(P.twist) * (c / P.zoom) + F.res * 0.5 - P.drift;
  let block = floor(v.pos.xy / 16.0); let br = hash21(block + f32(F.tick / 7u) * 3.7);
  if (br < P.mosh) {
    let a = hash21(block * 1.7 + f32(F.tick / 23u)) * TAU;
    q = v.pos.xy - vec2f(cos(a), sin(a)) * (2.0 + 6.0 * br);
  }
  if (P.melt > 0.0) { q.y -= P.melt * (1.0 + 3.0 * hash21(vec2f(floor(v.pos.x / 3.0), 7.0))); }
  let iq = vec2i(floor(q));
  if (any(iq < vec2i(0)) || any(iq >= vec2i(F.res))) { return Quant(cur); }
  let h = textureLoad(historyTex, iq, 0).rg;
  if ((h.g & 4u) != 0u) { return Quant(cur); }
  if (P.streak > 0.5) { // comet tails: whole rays keep what was brighter, and it fades one shade at a time
    let d = length(c); let ray = floor((atan2(c.y, c.x) / TAU + 0.5) * 420.0); let r1 = hash11(ray + 3.0);
    let old = f32(h.r & 15u); let now = f32(cur.r & 15u);
    if (r1 < P.persist * smoothstep(30.0, 110.0, d) && old > now + 1.0) {
      var o = h; if (hash11(ray + f32(F.tick % 64u) * 7.3) < 0.62) { o.r -= 1u; }
      return Quant(o);
    }
    return Quant(cur);
  }
  // Brighter history wins more often, so trails read as light rather than as mud.
  let hs = f32(h.r & 15u) / 15.0; let cs = f32(cur.r & 15u) / 15.0;
  var keep = P.persist * (0.55 + 0.45 * smoothstep(-0.2, 0.35, hs - cs));
  if (br < P.mosh) { keep = max(keep, 0.93); }
  let n = hash31(vec3f(v.pos.xy, f32(F.tick % 64u)));
  if (n < keep) {
    var o = h; let sh = o.r & 15u;
    if (sh > 0u && hash31(vec3f(v.pos.yx, f32(F.tick % 61u) + 9.0)) < 0.10) { o.r -= 1u; } // slow decay down the ramp
    return Quant(o);
  }
  return Quant(cur);
}
