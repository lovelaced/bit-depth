// Pixel painting tools. Each texel runs the whole painting in order, back to front.
// Row 0 is the top of the wall. Light always comes from the top left.
// C = tone (perceptual 0..1), height (0.5 = flush), emission, second-ramp mask.

const N = 128.0;
var<private> X: f32;
var<private> Y: f32;
var<private> C: vec4f;

fn hh(a: f32, b: f32, s: f32) -> f32 {
  var v = (u32(i32(a) + 4096) * 73856093u) ^ (u32(i32(b) + 4096) * 19349663u) ^ (u32(i32(s) + 811) * 83492791u);
  v = v * 747796405u + 2891336453u;
  v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  v = (v >> 22u) ^ v;
  return f32(v) / 4294967295.0;
}
fn md(a: f32, b: f32) -> f32 { return a - b * floor(a / b); }
fn bay() -> f32 {
  let ux = u32(X); let uy = u32(Y); let x = ux ^ uy;
  let v = ((x & 1u) << 3u) | ((uy & 1u) << 2u) | (x & 2u) | ((uy & 2u) >> 1u);
  return (f32(v) + 0.5) / 16.0;
}
// Checker dither: the pattern an artist reaches for first.
fn chk() -> f32 { return select(0.75, 0.25, ((u32(X) + u32(Y)) & 1u) == 0u); }
fn dq(v: f32, steps: f32) -> f32 { return clamp(floor(v * steps + bay()) / steps, 0.0, 1.0); }
fn dc(v: f32, steps: f32) -> f32 { return clamp(floor(v * steps + chk()) / steps, 0.0, 1.0); }
fn soft(p: f32) -> f32 { return p * p * (3.0 - 2.0 * p); }
// Tileable value noise with `cx` by `cy` cells across the tile.
fn vn(cx: f32, cy: f32, s: f32) -> f32 {
  let px = (X + 0.5) / N * cx; let py = (Y + 0.5) / N * cy;
  let ix = floor(px); let iy = floor(py); let fx = soft(px - ix); let fy = soft(py - iy);
  let a = hh(md(ix, cx), md(iy, cy), s); let b = hh(md(ix + 1.0, cx), md(iy, cy), s);
  let c = hh(md(ix, cx), md(iy + 1.0, cy), s); let d = hh(md(ix + 1.0, cx), md(iy + 1.0, cy), s);
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}
// Tileable piecewise-linear 1D profile, -1..1. Straight runs with corners, never a smooth wobble.
fn zig(v: f32, cells: f32, s: f32) -> f32 {
  let p = md(v, N) / N * cells; let i = floor(p);
  return mix(hh(md(i, cells), 3.0, s), hh(md(i + 1.0, cells), 3.0, s), p - i) * 2.0 - 1.0;
}

fn inR(x0: f32, y0: f32, x1: f32, y1: f32) -> bool { return X >= x0 && X <= x1 && Y >= y0 && Y <= y1; }
fn fill(x0: f32, y0: f32, x1: f32, y1: f32, t: f32, h: f32) { if (inR(x0, y0, x1, y1)) { C.x = t; C.y = h; } }
fn bevelTone(x0: f32, y0: f32, x1: f32, y1: f32, t: f32, k: f32) -> f32 {
  let tl = X == x0 || Y == y0; let br = X == x1 || Y == y1;
  if (tl && br) { return t; }
  if (tl) { return t + k; }
  if (br) { return t - k * 1.15; }
  return t;
}
// A raised plate: lit top and left, shaded bottom and right, and a one-texel cast shadow.
fn plate(x0: f32, y0: f32, x1: f32, y1: f32, t: f32, h: f32) -> bool {
  if (inR(x0 + 1.0, y0 + 1.0, x1 + 1.0, y1 + 1.0) && !inR(x0, y0, x1, y1)) { C.x *= 0.55; }
  if (!inR(x0, y0, x1, y1)) { return false; }
  C = vec4f(bevelTone(x0, y0, x1, y1, t, 0.17), h, 0.0, 0.0);
  return true;
}
fn recess(x0: f32, y0: f32, x1: f32, y1: f32, t: f32, h: f32) -> bool {
  if (!inR(x0, y0, x1, y1)) { return false; }
  C = vec4f(bevelTone(x0, y0, x1, y1, t, -0.17), h, 0.0, 0.0);
  if ((Y == y0 + 1.0 || X == x0 + 1.0) && X < x1 && Y < y1) { C.x = t - 0.09; }
  return true;
}
// Corner-cut plate, cut c texels.
fn octo(x0: f32, y0: f32, x1: f32, y1: f32, c: f32, t: f32, h: f32) -> bool {
  let a = X - x0; let b = Y - y0; let d = x1 - X; let e = y1 - Y;
  let m = min(min(min(a, b), min(d, e)), min(min(a + b, d + e), min(a + e, d + b)) - c);
  if (m < 0.0) { return false; }
  var v = t;
  if (m < 1.0) {
    let tl = min(min(a, b), a + b - c); let br = min(min(d, e), d + e - c);
    if (tl < 1.0) { v = t + 0.17; } else if (br < 1.0) { v = t - 0.2; } else { v = t + 0.02; }
  }
  C = vec4f(v, h, 0.0, 0.0);
  return true;
}
fn rivet(cx: f32, cy: f32) {
  let x = X - cx; let y = Y - cy;
  if (abs(x) > 2.0 || abs(y) > 2.0) { return; }
  if (max(abs(x), abs(y)) <= 1.0) {
    let k = x + y;
    if (k <= -1.0) { C.x += 0.26; } else if (k == 0.0) { C.x += 0.07; } else { C.x -= 0.2; }
    C.y += 0.12; C.w = 0.0;
  } else if (x >= 0.0 && y == 2.0 && x < 2.0) { C.x *= 0.62; }
}
// Hex bolt, 7 texels across, with a slot.
fn bolt(cx: f32, cy: f32, t: f32) {
  let x = X - cx; let y = Y - cy; let r = max(abs(x) * 0.87 + abs(y) * 0.5, abs(y));
  if (r <= 3.2) {
    C = vec4f(t, 0.72, 0.0, 0.0);
    if (r > 2.2) { C.x = select(t - 0.2, t + 0.22, x + y < 0.0); }
    if (abs(x + y) < 0.5 && r < 2.2) { C.x = t - 0.24; }
  } else if (x + y > 0.0 && r <= 4.3) { C.x *= 0.6; }
}
fn segD(x0: f32, y0: f32, x1: f32, y1: f32) -> f32 {
  let p = vec2f(X - x0, Y - y0); let d = vec2f(x1 - x0, y1 - y0);
  return length(p - d * clamp(dot(p, d) / dot(d, d), 0.0, 1.0));
}
// Rust or grime running down from a point. Fades out by dither.
fn drip(cx: f32, cy: f32, len: f32, w: f32, rust: f32) {
  let y = Y - cy; if (y < 0.0 || y > len) { return; }
  let k = 1.0 - y / len; let sway = floor(hh(cx, floor(Y / 7.0), 5.0) * 1.99) - 0.0;
  let d = abs(X - cx - select(0.0, sway - 0.5, w > 1.5));
  if (d <= w * (0.35 + 0.65 * k) && bay() < k * 0.95 + 0.12) {
    // Rust is orange where it is thick and only a dark stain where it thins out. Dark red reads as blood.
    if (bay() < rust * (k * 1.1 - 0.05)) { C.w = 1.0; C.x = select(0.47, 0.55, d < 0.5 && k > 0.5); } else { C.x *= 0.80; }
  }
}
// Worn edge: short runs of bare bright metal with a dark lip under them.
fn chips(x0: f32, y0: f32, x1: f32, y1: f32, s: f32, amount: f32) {
  if (!inR(x0, y0, x1, y1)) { return; }
  let e = min(min(X - x0, Y - y0), min(x1 - X, y1 - Y));
  let along = select(Y, X, min(Y - y0, y1 - Y) < min(X - x0, x1 - X));
  let side = select(select(3.0, 2.0, X - x0 < x1 - X), select(1.0, 0.0, Y - y0 < y1 - Y), min(Y - y0, y1 - Y) < min(X - x0, x1 - X));
  let run = floor(along / 3.0); let r = hh(run + s * 17.0, side, s);
  let depth = 1.0 + floor(hh(run, side + 9.0, s) * 2.6);
  if (r < amount && e < depth) { C.x = min(C.x + 0.2, 0.95); if (e == depth - 1.0 && depth > 1.0) { C.x -= 0.32; } }
}
// Blotchy two-tone grime so plates are never flat, in 2-texel strokes.
fn grime(k: f32, s: f32) {
  let n = vn(6.0, 5.0, s) * 0.65 + vn(16.0, 12.0, s + 3.0) * 0.35;
  if (n > 0.6 - (bay() - 0.5) * 0.10) { C.x -= k; } else if (n < 0.36 + (bay() - 0.5) * 0.08) { C.x += k * 0.7; }
}
fn scratches(count: f32, s: f32) {
  for (var i = 0.0; i < count; i += 1.0) {
    let x = floor(hh(i, 1.0, s) * 118.0) + 3.0; let y = floor(hh(i, 2.0, s) * 118.0) + 3.0;
    let l = 3.0 + floor(hh(i, 3.0, s) * 9.0); let g = select(-1.0, 1.0, hh(i, 4.0, s) > 0.35);
    let t = X - x;
    if (t >= 0.0 && t <= l && Y == y + floor(t * 0.5) * g) { C.x += 0.12; }
    if (t >= 0.0 && t <= l && Y == y + floor(t * 0.5) * g + 1.0) { C.x -= 0.1; }
  }
}
// Vertical cylinder profile for pipes: v runs 0..1 across the pipe from its lit side.
fn tube(v: f32, t: f32) -> f32 {
  var k = 0.0;
  if (v < 0.08) { k = -0.10; } else if (v < 0.36) { k = mix(0.08, 0.30, 1.0 - abs(v - 0.24) / 0.14); }
  else { k = mix(0.10, -0.30, (v - 0.36) / 0.64); }
  return dq(t + k, 14.0);
}

var<private> VS: vec2f = vec2f(1.0); // metric for voro: below 1 in x gives cells that are longer in x
struct Cell { id: vec2f, edge: f32, dir: vec2f, nid: vec2f, off: vec2f, }
// Tileable Voronoi with the true distance to the nearest edge and which way that edge faces.
fn voro(px: f32, py: f32, cx: f32, cy: f32, jit: f32, s: f32) -> Cell {
  let p = vec2f(px / N * cx, py / N * cy); let ip = floor(p); let asp = vec2f(N / cx, N / cy) * VS;
  var best = 1e9; var bi = vec2f(0.0); var br = vec2f(0.0);
  for (var j = -1.0; j <= 1.0; j += 1.0) { for (var i = -1.0; i <= 1.0; i += 1.0) {
    let g = ip + vec2f(i, j); let w = vec2f(md(g.x, cx), md(g.y, cy));
    let o = 0.5 + (vec2f(hh(w.x, w.y, s), hh(w.x, w.y, s + 1.0)) - 0.5) * jit;
    let r = (g + o - p) * asp; let d = dot(r, r);
    if (d < best) { best = d; bi = g; br = r; }
  } }
  var e = 1e9; var dir = vec2f(0.0); var nid = vec2f(0.0);
  for (var j = -2.0; j <= 2.0; j += 1.0) { for (var i = -2.0; i <= 2.0; i += 1.0) {
    let g = bi + vec2f(i, j); if (i == 0.0 && j == 0.0) { continue; }
    let w = vec2f(md(g.x, cx), md(g.y, cy));
    let o = 0.5 + (vec2f(hh(w.x, w.y, s), hh(w.x, w.y, s + 1.0)) - 0.5) * jit;
    let r = (g + o - p) * asp; let n = normalize(r - br); let d = dot(0.5 * (r + br), n);
    if (d < e) { e = d; dir = n; nid = w; }
  } }
  return Cell(vec2f(md(bi.x, cx), md(bi.y, cy)), e, dir, nid, -br);
}

// Broken rock face: every stone is a low roof of two flat facets, some joints are open cracks.
fn rockFace(cx: f32, cy: f32, base: f32, contrast: f32, crack: f32, s: f32) -> Cell {
  let wx = X + zig(Y, 16.0, s + 20.0) * 2.0; let wy = Y + zig(X, 16.0, s + 21.0) * 2.0;
  let c = voro(wx + 0.5, wy + 0.5, cx, cy, 0.95, s);
  let a = hh(c.id.x, c.id.y, s + 4.0) * 6.283; let n = vec2f(cos(a), sin(a));
  let side = dot(c.off, n) - (hh(c.id.x, c.id.y, s + 5.0) - 0.5) * 9.0;
  let m = select(-n, n, side > 0.0);
  let light = dot(m, vec2f(-0.6, -0.8));
  var v = base + contrast * light + (hh(c.id.x, c.id.y, s + 6.0) - 0.5) * contrast * 0.7;
  v += clamp(abs(side) / 26.0, 0.0, 1.0) * -0.10; // facets fall away from the ridge
  v = dq(v, 13.0);
  if (abs(side) < 0.7) { v += 0.09; } // the ridge catches light
  let pair = hh(c.id.x + c.nid.x, c.id.y + c.nid.y, s + 7.0 + abs(c.id.x - c.nid.x) + 2.0 * abs(c.id.y - c.nid.y));
  let open = pair < crack; let face = dot(c.dir, vec2f(-0.6, -0.8));
  C = vec4f(v, 0.5 + 0.12 * light + 0.1 * clamp(c.edge / 8.0, 0.0, 1.0), 0.0, 0.0);
  if (open) {
    if (c.edge < 0.9) { C.x = 0.10; C.y = 0.2; }
    else if (c.edge < 2.0) { C.x += select(-0.13, 0.2, face > 0.15); }
    else if (c.edge < 3.1 && face < -0.25) { C.x -= 0.06; }
  } else if (c.edge < 1.0) { C.x += select(-0.09, 0.11, face > 0.0); }
  return c;
}
fn pebbles(cells: f32, prob: f32, s: f32) { // pits and chips, a lit texel beside a dark one
  let q = N / cells; let g = vec2f(floor(X / q), floor(Y / q));
  if (hh(g.x, g.y, s) > prob) { return; }
  let c = vec2f(1.0 + floor(hh(g.x, g.y, s + 1.0) * (q - 4.0)), 1.0 + floor(hh(g.x, g.y, s + 2.0) * (q - 4.0)));
  let d = vec2f(X, Y) - g * q - c; let w = 1.0 + floor(hh(g.x, g.y, s + 3.0) * 2.0);
  if (d.y == 0.0 && d.x >= 0.0 && d.x < w + 1.0) { C.x -= 0.15; }
  if (d.y == 1.0 && d.x >= 0.0 && d.x < w + 1.0) { C.x += 0.11; }
}
fn steel(t: f32, s: f32) { C = vec4f(t, 0.5, 0.0, 0.0); grime(0.05, s); }
fn emit(t: f32, e: f32) { C.x = t; C.z = e; C.w = 1.0; }

// 3x5 stencil digits for painted panel numbers.
fn digit3(d: u32, x: f32, y: f32) -> bool {
  if (x < 0.0 || y < 0.0 || x > 2.0 || y > 4.0) { return false; }
  var g = array<u32, 10>(31599u, 11415u, 29671u, 29647u, 23497u, 31183u, 31215u, 29257u, 31727u, 31695u);
  return ((g[d] >> (14u - u32(y) * 3u - u32(x))) & 1u) == 1u;
}
fn stencil(d: u32, x0: f32, y0: f32, k: f32, t: f32, mask: f32) {
  let x = floor((X - x0) / k); let y = floor((Y - y0) / k);
  if (digit3(d, x, y)) { C.x = t; C.w = mask; }
}
