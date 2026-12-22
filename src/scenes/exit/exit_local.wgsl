// Things we could touch: the ship, the lettering, flying rock, the moonlet's crater, frozen vapor.
// Lit by the sun and by the planet. Output is premultiplied HDR over nothing.
//#include "exit_scene"
struct Inst { m0: vec4f, m1: vec4f, m2: vec4f, p: vec4f } // rows; p: kind (0 ship, 1 lettering, 2 rock), damage, emission, seed
@group(1) @binding(0) var<storage, read> inst: array<Inst>;
@group(1) @binding(1) var<storage, read> puffs: array<vec4f>; // pairs: xyz radius, then opacity, seed, 0, 0
@group(2) @binding(0) var shadowT: texture_depth_2d;
@group(2) @binding(1) var shadowS: sampler_comparison;

struct VO {
  @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) @interpolate(flat) n: vec3f,
  @location(2) op: vec3f, @location(3) uv: vec2f, @location(4) @interpolate(flat) a: vec4u, @location(5) @interpolate(flat) b: vec4f,
  @location(6) @interpolate(flat) i: u32,
}
fn damageState(code: f32, damage: f32) -> vec2f { // see meshes/build.ts DMG
  let c = u32(round(code * 255.0));
  if (c == 0u) { return vec2f(1.0, 0.0); }
  if (c < 64u) { return vec2f(1.0, smoothstep(0.0, 0.08, damage - f32(c - 1u) / 62.0)); }
  if (c < 128u) { return vec2f(select(0.0, 1.0, damage < f32(c - 64u) / 63.0 + 0.001), 0.0); }
  return vec2f(select(0.0, 1.0, damage >= f32(c - 128u) / 63.0 + 0.001), 0.0);
}
fn place(I: Inst, p: vec3f) -> vec3f { let q = vec4f(p, 1.0); return vec3f(dot(I.m0, q), dot(I.m1, q), dot(I.m2, q)); }
@vertex fn vs(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f,
              @location(3) a: vec4u, @location(4) b: vec4f) -> VO {
  let I = inst[ii]; let w = place(I, p); let st = damageState(b.z, I.p.y);
  let nn = normalize(vec3f(dot(I.m0.xyz, n.xyz), dot(I.m1.xyz, n.xyz), dot(I.m2.xyz, n.xyz)));
  var clip = X.viewProj * vec4f(w, 1.0); if (st.x < 0.5) { clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return VO(clip, w, nn, p, uv, a, vec4f(b.x, b.y, st.y, b.w), ii);
}
@vertex fn vsShadow(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(4) b: vec4f) -> @builtin(position) vec4f {
  let I = inst[ii]; if (damageState(b.z, I.p.y).x < 0.5) { return vec4f(0.0, 0.0, -1.0, 1.0); }
  return X.shadowProj * vec4f(place(I, p), 1.0);
}

fn sunShadow(p: vec3f, n: vec3f) -> f32 {
  let q = X.shadowProj * vec4f(p + n * 0.05, 1.0); let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.002)) || any(uv > vec2f(0.998))) { return 1.0; }
  let t = 1.0 / vec2f(textureDimensions(shadowT)); var s = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { s += textureSampleCompareLevel(shadowT, shadowS, uv + vec2f(f32(x), f32(y)) * t * 1.2, q.z); } }
  return s / 9.0;
}
// What a surface sees in direction d: the lit planet, the bright band of air above it, or space.
fn envLight(d: vec3f, rough: f32) -> vec3f {
  let o = X.camPos; let h = raySphere(o, d, RP + 2.0); let r = length(o); let mu = dot(d, o) / r;
  let hz = -sqrt(1.0 - ((RP + 2.0) / r) * ((RP + 2.0) / r)); let soft = 0.012 + rough * 0.42;
  let on = smoothstep(soft, -soft, mu - hz);
  var L = vec3f(0.0); var q = normalize(o + d * max(h.x, 0.0)); if (h.y < h.x) { q = normalize(o + d * max(-dot(o, d), 0.0)); }
  L = textureSampleLevel(litT, samp, mapUV(q), 1.0 + rough * 6.5).rgb * on;
  let up = max(mu - hz, 0.0); let toSun = max(dot(d, X.sun), 0.0);
  L += vec3f(0.10, 0.22, 0.52) * exp(-up * 26.0 / (1.0 + rough * 3.0)) * (0.35 + 1.3 * toSun * toSun) * (1.0 - on) / (1.0 + rough * 1.5);
  return L;
}
fn planetIrr(n: vec3f) -> vec3f { // five soft samples around the normal
  let t = normalize(select(cross(n, vec3f(0.0, 1.0, 0.0)), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.95)); let b = cross(n, t);
  return EXPI * (envLight(n, 0.8) * 0.36 + (envLight(normalize(n + t * 1.3), 0.8) + envLight(normalize(n - t * 1.3), 0.8)
    + envLight(normalize(n + b * 1.3), 0.8) + envLight(normalize(n - b * 1.3), 0.8)) * 0.16);
}
fn ggx(n: vec3f, v: vec3f, l: vec3f, al: f32, f0: vec3f) -> vec3f {
  let h = normalize(v + l); let nh = max(dot(n, h), 0.0); let nv = max(dot(n, v), 0.03); let nl = max(dot(n, l), 0.0); let a2 = al * al;
  let d = a2 / (EXPI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0)); let k = al * 0.5;
  return (f0 + (vec3f(1.0) - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0)) * (d * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)));
}
const SUN_L = vec3f(3.45, 2.95, 2.35);
fn shade(p: vec3f, n: vec3f, v: vec3f, alb: vec3f, metal: f32, rough: f32, sh: f32, ao: f32) -> vec3f {
  let f0 = mix(vec3f(0.045), alb, metal); let dif = alb * (1.0 - metal) / EXPI; let nl = max(dot(n, X.key.xyz), 0.0); let nv = max(dot(n, v), 0.03);
  let F = f0 + (max(vec3f(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  return SUN_L * sh * (dif * nl + ggx(n, v, X.key.xyz, max(rough * rough, 0.01), f0) * (1.0 + 0.30 * X.key.w * metal))
    + SUN_L * sh * ggx(n, v, X.key.xyz, 0.42, alb) * metal * 0.42 // satin: a wide lobe under the sharp one
    + ao * (dif * (planetIrr(n) * 2.0 + vec3f(0.030, 0.040, 0.062)) + envLight(reflect(-v, n), rough) * F * 1.7 * mix(1.0, 0.75, rough));
}
fn rampColor(r: u32) -> vec3f {
  switch r {
    case 3u: { return vec3f(0.30, 0.115, 0.045); } case 4u: { return vec3f(1.0, 0.48, 0.12); } case 5u: { return vec3f(0.22, 0.46, 1.0); }
    case 6u: { return vec3f(0.88, 0.52, 0.035); } case 7u: { return vec3f(0.9, 0.08, 0.35); } case 10u: { return vec3f(0.2, 0.9, 0.25); }
    case 12u: { return vec3f(0.80, 0.80, 0.77); } case 13u: { return vec3f(0.98, 0.21, 0.025); } case 14u: { return vec3f(0.3, 0.95, 0.6); }
    case 15u: { return vec3f(0.95, 0.95, 0.95); } default: { return vec3f(0.62, 0.62, 0.64); }
  }
}
fn n3(p: vec3f) -> f32 { return gnoise(p) * 0.5 + 0.5; }

@fragment fn fs(v: VO) -> @location(0) vec4f {
  let I = inst[v.i]; let V = normalize(X.local - v.wp); var n = normalize(v.n); if (dot(n, V) < 0.0) { n = -n; }
  let kind = u32(I.p.x); let sh = sunShadow(v.wp, n); var emit = vec3f(0.0); var alb: vec3f; var metal = 0.0; var rough = 0.5; var alpha = 1.0;
  let px = max(length(fwidth(v.op)), 1e-5);
  if (kind == 1u) { // cast metal, brushed along the word, softly pitted
    let br = gnoise(vec3f(v.op.x * 3.0, v.op.y * 160.0, v.op.z * 60.0)) * smoothstep(0.02, 0.004, px);
    let pit = gnoise(v.op * 9.0);
    alb = mix(vec3f(0.98, 0.80, 0.55), vec3f(0.86, 0.68, 0.46), pit * 0.5 + 0.5); metal = 1.0; rough = clamp(0.33 + 0.08 * pit + 0.05 * br, 0.12, 0.6); // champagne bronze
    // Faces are cast very slightly domed, so a highlight travels across each letter as we pass.
    let dome = clamp(v.op.xy, vec2f(-0.6), vec2f(0.6)) * vec2f(0.42, 0.34); let s = max(length(I.m0.xyz), 1e-4);
    let gw = vec3f(dot(I.m0.xy, dome), dot(I.m1.xy, dome), dot(I.m2.xy, dome)) / s;
    n = normalize(n + gw + vec3f(0.0, br * 0.05, 0.0) + pit * 0.012);
  } else if (kind == 2u) {
    let e = 0.02; let f0 = gfbm(v.op * 5.0, 4, 0.6); let g = vec3f(gfbm((v.op + vec3f(e, 0.0, 0.0)) * 5.0, 4, 0.6), gfbm((v.op + vec3f(0.0, e, 0.0)) * 5.0, 4, 0.6), gfbm((v.op + vec3f(0.0, 0.0, e)) * 5.0, 4, 0.6)) - f0;
    let gw = vec3f(dot(I.m0.xyz, g), dot(I.m1.xyz, g), dot(I.m2.xyz, g)) / max(length(I.m0.xyz), 1e-4); n = normalize(n - gw * 1.6 * smoothstep(0.05, 0.006, px));
    alb = vec3f(0.15, 0.135, 0.12) * (0.7 + 0.6 * n3(v.op * 9.0)); rough = 0.95;
  } else { // the ship, now at real resolution: panel seams, paint wear and burns
    let mat = v.a.y; alb = rampColor(v.a.x) * v.b.x; rough = clamp(0.72 - v.b.y * 0.42, 0.12, 0.95); if (v.a.x == 2u) { metal = 0.75; }
    let grime = n3(v.op * 2.3) * 0.6 + n3(v.op * 7.0) * 0.4; let e = f32(v.a.z) / 255.0 * 4.0;
    if (mat == 200u) {
      let g = v.uv / vec2f(1.08, 0.765); let q = floor(g); let f = (g - q) * vec2f(1.08, 0.765); let sz = vec2f(1.08, 0.765); let id = h33(vec3f(q, 3.0));
      let ed = min(min(f.x, sz.x - f.x), min(f.y, sz.y - f.y)); let seam = 1.0 - smoothstep(0.008, 0.012 + px, ed) ;
      let riv = length(vec2f(fract(v.uv.x / 0.135) - 0.5, (ed - 0.045) / 0.135)) * 0.135; let r = (1.0 - smoothstep(0.010, 0.012 + px, riv)) * smoothstep(0.02, 0.006, px);
      alb *= (0.90 + 0.16 * id.x) * (1.0 - 0.75 * seam) * (1.0 - 0.25 * r);
      let chip = smoothstep(0.60, 0.66, grime + 0.35 * smoothstep(0.10, 0.0, ed) * n3(v.op * 31.0)); alb = mix(alb, vec3f(0.36, 0.34, 0.33), chip * 0.7); metal = max(metal, chip * 0.7); rough = mix(rough, 0.42, chip);
      alb *= 1.0 - 0.45 * smoothstep(0.45, 0.8, n3(v.op * vec3f(5.0, 5.0, 0.9) + 8.0)) * 0.7;
    } else if (mat == 201u) { let k = fract(v.uv.y / 0.09); alb *= mix(1.0, select(0.12, 1.2, k > 0.45), smoothstep(0.09, 0.02, px)); }
    else if (mat == 202u) { let k = fract((v.uv.x + v.uv.y) / 0.54); alb = select(vec3f(0.035), rampColor(6u) * 0.8, k < 0.5) * (0.7 + 0.4 * grime); rough = 0.5; }
    else if (mat == 214u) { let x = abs(v.uv.x); if (x < 0.135 && !(x > 0.045 && x < 0.075)) { alb = rampColor(13u) * 0.75; } }
    else if (mat == 203u) { alb = vec3f(0.012, 0.016, 0.020); rough = 0.06; metal = 0.0; }
    else if (mat == 207u) { let r = length(v.uv); emit = mix(vec3f(1.0, 0.75, 0.5), vec3f(0.35, 0.10, 0.03), clamp(r, 0.0, 1.0)) * (0.10 + 3.0 * I.p.w); alb = vec3f(0.05); }
    else if (mat == 212u) { let k = clamp(1.0 - v.uv.y, 0.0, 1.0); return vec4f(vec3f(0.25, 0.55, 1.6) * k * k * k * 1.3 * I.p.z, 0.0); }
    if (e > 0.0 && mat != 207u) { emit += rampColor(v.a.x) * e * select(2.0 + 0.8 * X.key.w, 5.0 * I.p.w, v.a.w == 46u); } // part 46: engine bore, dark while coasting
    let scorch = v.b.z * (0.35 + 0.65 * smoothstep(0.35, 0.62, grime)); alb = mix(alb, vec3f(0.018, 0.016, 0.015), scorch * 0.94); rough = mix(rough, 0.95, scorch); metal *= 1.0 - scorch;
  }
  return vec4f(shade(v.wp, n, V, alb, metal, rough, sh, 1.0) + emit, alpha);
}

// ---- Moonlet: one crater, seen once, from the inside ----------------------------------------------
struct MV { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) q: vec2f }
const MOON_R = 96.0;
fn moonN() -> vec3f { return normalize(X.shipMoon.xyz); }
fn moonBasis(n: vec3f) -> mat3x3f { let r = normalize(cross(vec3f(0.0, 1.0, 0.0), n)); return mat3x3f(r, cross(n, r), n); }
fn moonH(q: vec2f, oct: i32) -> f32 {
  let r = length(q); let a = gnoise(vec3f(q * 0.018, 4.0)) * 9.0; let x = (r + a) / MOON_R;
  var h = select(13.0 * exp(-pow((x - 1.0) / 0.42, 2.0)) + 0.0, mix(-104.0, 13.0, pow(x, 1.25)), x < 1.0);
  h -= r * r * 0.00055; let rough = gfbm(vec3f(q * 0.055, 1.0), oct, 0.52);
  h += rough * mix(5.5, 7.5, smoothstep(0.5, 1.1, x)) + max(ridged(vec3f(q * 0.032, 9.0), min(oct, 4), 0.5) - 0.35, 0.0) * 9.0 * smoothstep(0.35, 0.95, x);
  return h;
}
@vertex fn vsMoon(@builtin(vertex_index) vi: u32) -> MV { // polar grid, 200 rings by 360 spokes, no buffers
  const S = 360u; let quad = vi / 6u; let c = vi % 6u; let ring = quad / S; let sp = quad % S;
  let o = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1))[c];
  let u = f32(ring + o.x) / 200.0; let a = f32(sp + o.y) / f32(S) * 6.2831853; let r = 6.0 + 330.0 * pow(u, 1.5);
  let q = vec2f(cos(a), sin(a)) * r; let n = moonN(); let w = X.moonC.xyz + moonBasis(n) * vec3f(q, moonH(q, 6));
  return MV(X.viewProj * vec4f(w, 1.0), w, q);
}
@fragment fn fsMoon(v: MV) -> @location(0) vec4f {
  let e = 0.12; let h0 = moonH(v.q, 9); let g = vec2f(moonH(v.q + vec2f(e, 0.0), 9) - h0, moonH(v.q + vec2f(0.0, e), 9) - h0) / e;
  let B = moonBasis(moonN()); let n = normalize(B * vec3f(-g, 1.0)); let V = normalize(X.local - v.wp); let r = length(v.q) / MOON_R;
  // The bowl shades itself: march toward the sun over the height field.
  let l = transpose(B) * X.sun; var sh = 1.0;
  for (var i = 1; i < 14; i++) { let t = f32(i) * f32(i) * 0.75; let p = vec3f(v.q, h0) + l * t; sh = min(sh, 1.0 - smoothstep(-0.5, 2.5, moonH(p.xy, 4) - p.z)); }
  let alb = vec3f(0.115, 0.105, 0.098) * (0.65 + 0.7 * n3(vec3f(v.q * 0.6, 2.0))) * (0.8 + 0.4 * n3(vec3f(v.q * 6.0, 7.0)));
  let ao = 0.35 + 0.65 * smoothstep(-90.0, 12.0, h0);
  return vec4f(alb / EXPI * (SUN_L * 1.5 * sh * max(dot(n, X.sun), 0.0) + planetIrr(n) * ao), 1.0);
}

// ---- Frozen vapor streaming from the broken engine ------------------------------------------------
struct PV { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: vec4f, @location(2) wp: vec3f }
@vertex fn vsPuff(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PV {
  let c = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1))[vi];
  let A = puffs[ii * 2u]; let B = puffs[ii * 2u + 1u]; let w = A.xyz + (X.right * c.x + X.up * c.y) * A.w;
  var clip = X.viewProj * vec4f(w, 1.0); if (B.x <= 0.0) { clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return PV(clip, c, B, w);
}
@fragment fn fsPuff(v: PV) -> @location(0) vec4f {
  let r = length(v.uv); if (r > 1.0) { discard; }
  let n = textureSampleLevel(shapeT, rep, vec3f(v.uv * 0.16 + v.k.y * 7.3, v.k.y * 3.1), 0.0); let m = textureSampleLevel(shapeT, rep, vec3f(v.uv * 0.45 + v.k.y * 3.7, v.k.y), 0.0);
  let d = pow(1.0 - r * r, 1.5) * smoothstep(0.10, 0.95, n.b * 0.65 + m.b * 0.45);
  let a = clamp(d * v.k.x, 0.0, 1.0); let V = normalize(v.wp - X.local); let c = dot(V, X.sun);
  let L = SUN_L * (hg(c, 0.72) * 0.9 + 0.05) + planetIrr(vec3f(0.0, -1.0, 0.0)) * 0.07;
  return vec4f(L * a, a * 0.55);
}
