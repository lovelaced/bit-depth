// Lens and film: bloom, faint ghosts, exposure, AgX, white-out, dither.
//#include "exit_scene"
@group(1) @binding(0) var src: texture_2d<f32>;
@group(1) @binding(1) var bloomT: texture_2d<f32>;

fn suv(pos: vec4f, scale: f32) -> vec2f { return pos.xy * scale / vec2f(textureDimensions(src)); }
@fragment fn first(@builtin(position) pos: vec4f) -> @location(0) vec4f { // full to half, taming single hot pixels
  let t = 1.0 / vec2f(textureDimensions(src)); let uv = pos.xy * 2.0 * t; var s = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1u) * 2.0 - 1.0);
    let c = min(textureSampleLevel(src, samp, uv + o * t, 0.0).rgb, vec3f(700.0));
    let w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.12); s += vec4f(c * w, w);
  }
  return vec4f(s.rgb / s.w, 1.0);
}
@fragment fn down(@builtin(position) pos: vec4f) -> @location(0) vec4f { // 13 taps, no shimmer
  let t = 1.0 / vec2f(textureDimensions(src)); let uv = pos.xy * 2.0 * t;
  var s = textureSampleLevel(src, samp, uv, 0.0).rgb * 0.125;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1u) * 2.0 - 1.0);
    s += textureSampleLevel(src, samp, uv + o * t, 0.0).rgb * 0.125 + textureSampleLevel(src, samp, uv + o * 2.0 * t, 0.0).rgb * 0.03125;
    let a = select(vec2f(o.x, 0.0), vec2f(0.0, o.x), i > 1); s += textureSampleLevel(src, samp, uv + a * 2.0 * t, 0.0).rgb * 0.0625;
  }
  return vec4f(s, 1.0);
}
@fragment fn up(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(src)); let uv = pos.xy * 0.5 * t; var s = textureSampleLevel(src, samp, uv, 0.0).rgb * 4.0;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1u) * 2.0 - 1.0);
    let a = select(vec2f(o.x, 0.0), vec2f(0.0, o.x), i > 1);
    s += textureSampleLevel(src, samp, uv + o * t, 0.0).rgb + textureSampleLevel(src, samp, uv + a * t, 0.0).rgb * 2.0;
  }
  return vec4f(s / 16.0, 0.62); // alpha is the blend factor onto the finer level
}
@fragment fn film(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / X.res; let asp = vec2f(X.res.x / X.res.y, 1.0);
  var c = textureSampleLevel(src, samp, uv, 0.0).rgb;
  let b = textureSampleLevel(bloomT, samp, uv, 0.0).rgb;
  c = mix(c, b, vec3f(0.070, 0.062, 0.055));
  // Two weak ghosts and a soft halo, mirrored through the middle of the lens.
  let g = 0.5 - uv; var gh = vec3f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = array<f32, 3>(0.62, 1.35, -0.42)[i]; let q = 0.5 + g * k; let w = smoothstep(0.62, 0.0, length((q - 0.5) * asp) * 0.9);
    var s = vec3f(0.0); for (var j = 0; j < 8; j++) { let a = f32(j) * 2.4; s += max(textureSampleLevel(softT, samp, q + vec2f(cos(a), sin(a)) / asp * sqrt(f32(j) + 0.5) * 0.012, 0.0).rgb - 0.35, vec3f(0.0)) * 0.125; }
    gh += s * w * array<vec3f, 3>(vec3f(0.30, 0.55, 1.0), vec3f(1.0, 0.52, 0.30), vec3f(0.45, 0.75, 1.0))[i];
  }
  c += gh * 0.006;
  if (X.sunVis > 0.0) { // glow and a faint star around the sun; the blurred image says how much of it is showing
    let seen = smoothstep(1.5, 25.0, textureSampleLevel(bloomT, samp, clamp(X.sunUV, vec2f(0.0), vec2f(1.0)), 0.0).g) * X.sunVis;
    let d = (uv - X.sunUV) * asp; let r = length(d); let a = atan2(d.y, d.x) + 0.21;
    let ray = pow(abs(cos(a * 3.0)), 70.0) + 0.18 * pow(abs(cos(a * 7.0 + 0.3)), 24.0);
    c += seen * (0.88 + 0.30 * X.chord) * min(2.6 / X.exposure, 1.0) * (vec3f(1.0, 0.72, 0.42) * 0.0115 / (r * r * 26.0 + 0.012) * exp(-r * 3.6) + vec3f(1.0, 0.84, 0.64) * ray * 0.11 * exp(-r * 13.0));
  }
  let v = length((uv - 0.5) * vec2f(1.0, 0.72)); c *= 1.0 - 0.34 * smoothstep(0.25, 0.75, v);
  var o = agx(c * X.exposure);
  o = mix(o, vec3f(1.0), X.white);
  if (X.dot > 0.0) { // the planet is about to become one pixel
    let d = length((uv - 0.5) * asp) * X.res.y; let R = max(X.dotR, 0.8) + 0.15; let disc = smoothstep(R + 0.4, R - 0.4, d);
    o = mix(o, vec3f(0.90, 0.96, 1.0) * disc, X.dot);
  }
  return vec4f(o, dot(o, vec3f(0.299, 0.587, 0.114)));
}
// Edge smoothing along the local contour, then dither. Alpha carries brightness.
@fragment fn finish(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy); let hi = vec2i(X.res) - 1; let t = 1.0 / X.res; let uv = pos.xy * t;
  let c = textureLoad(src, p, 0); var o = c.rgb;
  let n = textureLoad(src, clamp(p + vec2i(0, -1), vec2i(0), hi), 0).a; let s = textureLoad(src, clamp(p + vec2i(0, 1), vec2i(0), hi), 0).a;
  let e = textureLoad(src, clamp(p + vec2i(1, 0), vec2i(0), hi), 0).a; let w = textureLoad(src, clamp(p + vec2i(-1, 0), vec2i(0), hi), 0).a;
  let mx = max(c.a, max(max(n, s), max(e, w))); let mn = min(c.a, min(min(n, s), min(e, w)));
  if (X.dot <= 0.0 && mx - mn > max(0.035, mx * 0.10)) {
    let nw = textureLoad(src, clamp(p + vec2i(-1, -1), vec2i(0), hi), 0).a; let ne = textureLoad(src, clamp(p + vec2i(1, -1), vec2i(0), hi), 0).a;
    let sw = textureLoad(src, clamp(p + vec2i(-1, 1), vec2i(0), hi), 0).a; let se = textureLoad(src, clamp(p + vec2i(1, 1), vec2i(0), hi), 0).a;
    var d = vec2f(-((nw + 2.0 * n + ne) - (sw + 2.0 * s + se)), (nw + 2.0 * w + sw) - (ne + 2.0 * e + se)); // along the edge
    d = clamp(d / (min(abs(d.x), abs(d.y)) + 0.02), vec2f(-6.0), vec2f(6.0)) * t;
    let a = 0.5 * (textureSampleLevel(src, samp, uv - d / 6.0, 0.0) + textureSampleLevel(src, samp, uv + d / 6.0, 0.0));
    let b = 0.5 * a + 0.25 * (textureSampleLevel(src, samp, uv - d * 0.5, 0.0) + textureSampleLevel(src, samp, uv + d * 0.5, 0.0));
    let lo = min(mn, min(min(nw, ne), min(sw, se))); let hiL = max(mx, max(max(nw, ne), max(sw, se)));
    o = select(b.rgb, a.rgb, b.a < lo || b.a > hiL);
  }
  let dn = ihash(pos.xy) + ihash(pos.yx + 71.3) - 1.0; // triangular, one code value wide
  return vec4f(clamp(o + dn / 255.0 * (1.0 - step(1.0, X.dot)), vec3f(0.0), vec3f(1.0)), 1.0);
}
@group(1) @binding(3) var softT: texture_2d<f32>; // a very blurred level, for ghosts
@group(1) @binding(2) var dbg: texture_2d<f32>;
@fragment fn blit(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / X.res; let asp = X.res.x / X.res.y; var q = (uv - 0.5) * vec2f(asp, -1.0) * X.white + vec2f(0.5) + X.sunUV;
  return vec4f(textureSampleLevel(dbg, samp, q, 0.0).rgb, 1.0);
}
