// Scene 8, shared math. Planet space is in km with the planet at the origin and +Y at the middle
// of the region we fly over. Local space (ship, letters, moonlet) is in meters, same axes.
const RP = 2000.0;        // planet radius
const RT = 2100.0;        // top of the atmosphere
const CLOUD_BASE = 1.4;
const CLOUD_TOP = 15.0;
const EXPI = 3.14159265359;
const MAPK = 2.0;         // how strongly the planet maps favor the middle of the region
const SUN_E = vec3f(3.30, 3.14, 2.95); // sunlight above the atmosphere

// Vertical profiles tuned so a small planet still gets a full, earthlike sky.
const BETA_R = vec3f(5.8, 13.5, 33.1) * 1e-3 * 0.66;
const BETA_M = 2.0e-3;
const BETA_MA = 0.5e-3;
const BETA_O = vec3f(0.65, 1.88, 0.085) * 1e-3 * 0.55;
const HR = 9.5; const HM = 1.6;

// ---- Planet maps: azimuthal, dense in the middle -------------------------------------------------
fn mapUV(d: vec3f) -> vec2f {
  let s = length(d.xz); let th = atan2(s, d.y);
  return d.xz / max(s, 1e-7) * (atan(MAPK * th) / atan(MAPK * EXPI)) * 0.5 + 0.5;
}
fn mapDir(uv: vec2f) -> vec3f {
  let q = uv * 2.0 - 1.0; let r = length(q);
  let th = min(tan(min(r, 1.0) * atan(MAPK * EXPI)) / MAPK, EXPI);
  return vec3f(q / max(r, 1e-7) * sin(th), cos(th)).xzy;
}

// Height of the local cloud deck in km. Domed, so small clouds are rounded rather than pointed.
fn deckTop(w: vec4f) -> f32 {
  let k = 1.0 - clamp(w.r / 0.7, 0.0, 1.0);
  return CLOUD_BASE + (CLOUD_TOP - CLOUD_BASE) * w.g * sqrt(max(1.0 - k * k, 0.0));
}

// ---- Atmosphere ----------------------------------------------------------------------------------
fn raySphere(o: vec3f, d: vec3f, r: f32) -> vec2f { // near, far; far < near when missed. Stable from very far away.
  let b = dot(o, d); let l = o - d * b; let h = r * r - dot(l, l);
  if (h < 0.0) { return vec2f(1e9, -1e9); }
  let s = sqrt(h); return vec2f(-b - s, -b + s);
}
struct Med { sr: vec3f, sm: f32, ext: vec3f }
fn medium(h: f32) -> Med {
  let dr = exp(-max(h, 0.0) / HR); let dm = exp(-max(h, 0.0) / HM) + 0.012 * exp(-max(h, 0.0) / 9.0);
  let dz = max(0.0, 1.0 - abs(h - 25.0) / 15.0);
  let sr = BETA_R * dr; let sm = BETA_M * dm;
  return Med(sr, sm, sr + sm + BETA_MA * dm + BETA_O * dz);
}
fn transUV(r: f32, mu: f32) -> vec2f {
  let H = sqrt(RT * RT - RP * RP); let rho = sqrt(max(r * r - RP * RP, 0.0));
  let disc = max(r * r * (mu * mu - 1.0) + RT * RT, 0.0);
  let d = max(-r * mu + sqrt(disc), 0.0);
  let dmin = RT - r; let dmax = rho + H;
  return vec2f((d - dmin) / max(dmax - dmin, 1e-3), rho / H);
}
fn phaseR(c: f32) -> f32 { return 3.0 / (16.0 * EXPI) * (1.0 + c * c); }
fn hg(c: f32, g: f32) -> f32 { let g2 = g * g; return (1.0 - g2) / (4.0 * EXPI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }
fn phaseM(c: f32) -> f32 { // Cornette-Shanks
  let g = 0.80; let g2 = g * g;
  return 3.0 / (8.0 * EXPI) * (1.0 - g2) * (1.0 + c * c) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
}

// ---- Hash noise (bakes only) ---------------------------------------------------------------------
fn h33(p: vec3f) -> vec3f {
  var q = vec3u(bitcast<vec3u>(vec3i(p))) * vec3u(1597334673u, 3812015801u, 2798796415u);
  let n = (q.x ^ q.y ^ q.z) * vec3u(1597334673u, 3812015801u, 2798796415u);
  return vec3f(n) * (1.0 / 4294967295.0);
}
fn gnoise(p: vec3f) -> f32 { // -1..1
  let i = floor(p); let f = p - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var c: array<f32, 8>;
  for (var k = 0; k < 8; k++) {
    let o = vec3f(f32(k & 1), f32((k >> 1u) & 1), f32((k >> 2u) & 1));
    c[k] = dot(h33(i + o) * 2.0 - 1.0, f - o);
  }
  return mix(mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y), mix(mix(c[4], c[5], u.x), mix(c[6], c[7], u.x), u.y), u.z) * 1.25;
}
fn gfbm(p0: vec3f, oct: i32, gain: f32) -> f32 {
  var p = p0; var a = 1.0; var s = 0.0; var w = 0.0;
  for (var i = 0; i < oct; i++) { s += a * gnoise(p); w += a; a *= gain; p = p.zxy * 2.03 + vec3f(31.7, 11.3, 5.9); }
  return s / w * 1.6;
}
fn ridged(p0: vec3f, oct: i32, gain: f32) -> f32 {
  var p = p0; var a = 1.0; var s = 0.0; var w = 0.0; var prev = 1.0;
  for (var i = 0; i < oct; i++) {
    var n = 1.0 - abs(gnoise(p) * 1.4); n = n * n; s += a * n * prev; w += a; prev = clamp(n * 1.5, 0.0, 1.0);
    a *= gain; p = p.zxy * 2.07 + vec3f(3.7, 41.3, 15.9);
  }
  return s / w;
}
fn worley(p: vec3f) -> vec2f { // F1, F2
  let i = floor(p); let f = p - i; var a = 9.0; var b = 9.0;
  for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec3f(f32(x), f32(y), f32(z)); let d = o + h33(i + o) - f; let q = dot(d, d);
    if (q < a) { b = a; a = q; } else if (q < b) { b = q; }
  } } }
  return sqrt(vec2f(a, b));
}
