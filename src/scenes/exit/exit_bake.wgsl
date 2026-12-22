// The planet itself: weather, land and sea, and how sunlight reaches every level of the clouds.
//#include "exit_common"
struct Bake { sun: vec4f, }
@group(0) @binding(0) var<uniform> B: Bake;
@group(0) @binding(1) var outA: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var outB: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var rep: sampler;
@group(0) @binding(5) var weatherT: texture_2d<f32>;
@group(0) @binding(6) var shapeT: texture_3d<f32>;
@group(0) @binding(7) var outArr: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(8) var surfT: texture_2d<f32>;
@group(0) @binding(9) var odT: texture_2d_array<f32>;
@group(0) @binding(10) var transT: texture_2d<f32>;
@group(0) @binding(11) var skyT: texture_2d<f32>;
@group(0) @binding(12) var outHdr: texture_storage_2d<rgba16float, write>;
@group(0) @binding(13) var detailT: texture_3d<f32>;

fn deg(x: f32, z: f32) -> vec3f { // a point x degrees right and z degrees ahead of the region's middle
  let a = vec2f(x, z) * EXPI / 180.0; let t = length(a);
  return vec3f(a.x / max(t, 1e-6) * sin(t), cos(t), a.y / max(t, 1e-6) * sin(t));
}
fn swirl(p: vec3f, c: vec3f, rad: f32, turns: f32) -> vec3f { // rotate around c, fast in the middle
  let d = dDeg(p, c);
  let x = d / rad; let a = turns * 6.28318 * exp(-x * 1.25) * smoothstep(0.0, 0.05, x);
  let s = sin(a); let k = cos(a);
  return p * k + cross(c, p) * s + c * dot(c, p) * (1.0 - k);
}
fn warp3(p: vec3f, f: f32, a: f32) -> vec3f {
  return normalize(p + a * vec3f(gnoise(p * f + 3.1), gnoise(p * f + 17.7), gnoise(p * f + 29.3)));
}
fn dDeg(p: vec3f, c: vec3f) -> f32 { return atan2(length(cross(p, c)), dot(p, c)) * 180.0 / EXPI; }

const CY1 = vec2f(-0.6, 16.0); // the big storm, left of center
const CY2 = vec2f(17.0, 24.0);
const CY3 = vec2f(-34.0, -8.0);
const CY4 = vec2f(30.0, -26.0);

@compute @workgroup_size(8, 8) fn weather(@builtin(global_invocation_id) id: vec3u) {
  let p = mapDir((vec2f(id.xy) + 0.5) / vec2f(textureDimensions(outA)));
  var q = p;
  q = warp3(q, 9.0, 0.018); q = warp3(q, 30.0, 0.0050);
  let c1 = deg(CY1.x, CY1.y);
  q = swirl(q, c1, 4.6, 1.15); q = swirl(q, deg(CY2.x, CY2.y), 7.0, -0.9);
  q = swirl(q, deg(CY3.x, CY3.y), 10.0, 1.0); q = swirl(q, deg(CY4.x, CY4.y), 11.0, 0.8);
  q = warp3(q, 4.0, 0.05);

  // Synoptic mask: where weather is at all.
  let syn = gfbm(q * 4.2 + 5.0, 4, 0.5);
  let d1 = dDeg(p, c1);
  let wall = exp(-pow((d1 - 1.1) / 1.5, 2.0)); let eye = smoothstep(0.16, 0.42, d1);
  // Banded cloud in the direction of the wind.
  let fil = gfbm(q * vec3f(14.0, 20.0, 34.0), 8, 0.56);
  let fine = gfbm(warp3(q, 60.0, 0.004) * 85.0, 6, 0.58);
  var cov = 0.30 + syn * 0.95 + fil * 0.55 + fine * 0.26;
  cov = mix(cov, max(cov, 0.35 + fil * 0.75 + fine * 0.35 + wall * 0.75), exp(-pow(d1 / 6.5, 3.0)));

  // Fair-weather cumulus: ragged little clouds that gather in clusters and wind streets.
  let calm = smoothstep(0.46, 0.0, 0.30 + syn * 0.95 + fil * 0.40);
  let wp = warp3(p, 60.0, 0.0030);
  let cluster = gfbm(wp * 24.0 + 60.0, 4, 0.55) + 0.55 * gfbm(warp3(p, 14.0, 0.010) * vec3f(150.0, 60.0, 34.0), 4, 0.55);
  let lumps = gfbm(warp3(p, 260.0, 0.0008) * 210.0, 6, 0.62);
  let tiny = gfbm(p * 620.0 + 8.0, 4, 0.6);
  let cu = smoothstep(0.12, 0.95, lumps * 0.85 + tiny * 0.42 + cluster * 0.85 + 0.20);
  // Closed cells: a quilted deck far out over the sea.
  let deck = smoothstep(0.12, 0.75, gfbm(p * 7.5 + 33.0, 4, 0.5) + 0.05);
  let cells = worley(warp3(wp, 120.0, 0.0022) * 105.0);
  let quilt = mix(0.62, smoothstep(0.02, 0.30, cells.y - cells.x + lumps * 0.10), 0.45) * (0.72 + 0.35 * lumps + 0.25 * cluster);
  let storm = smoothstep(0.50, 0.85, cov); // only real weather may grow tall
  cov = max(cov, calm * (0.30 + 0.70 * cu));
  cov = max(cov, calm * deck * (0.32 + 0.55 * quilt));
  cov *= eye;
  let c = smoothstep(0.32, 1.05, cov);

  // Tops: deep convection inside the storm and along the fronts, low decks elsewhere.
  let tower = smoothstep(0.35, 0.95, ridged(q * 38.0, 4, 0.5) * 0.8 + wall * 0.35 + syn * 0.35);
  var top = 0.14 + 0.36 * smoothstep(0.35, 1.2, cov) + 0.60 * tower * smoothstep(0.45, 1.0, cov);
  top = mix(top, 0.045 + 0.13 * cu * smoothstep(-0.2, 1.0, cluster), 1.0 - storm);
  // Cirrus: thin, high, combed out by the wind.
  let cq = warp3(swirl(p, c1, 7.5, 0.5), 7.0, 0.035);
  let comb = gfbm(warp3(warp3(cq, 40.0, 0.006), 160.0, 0.0012) * vec3f(26.0, 60.0, 92.0), 7, 0.60);
  let patches = gfbm(cq * 10.0 + 4.0, 4, 0.55);
  let ci = smoothstep(0.10, 1.15, comb * 0.75 + patches * 0.85 + 0.45 * exp(-pow((d1 - 4.6) / 2.6, 2.0)) - 0.05);
  textureStore(outA, id.xy, vec4f(c, clamp(top, 0.0, 1.0), ci, clamp(fine * 0.5 + 0.5, 0.0, 1.0)));
}

// Land and sea. outA: albedo, water. outB: normal xz, height, ice/roughness.
fn landHeight(p: vec3f, oct: i32) -> f32 {
  let w = warp3(warp3(p, 3.0, 0.10), 11.0, 0.020);
  // An authored coastline: a continent to the left running away from us, an arc of islands, open sea to the right.
  let left = 1.0 - smoothstep(-0.10, 0.20, dot(w - deg(-0.6, 8.2), normalize(vec3f(1.0, 0.0, 0.42))) * 2.6);
  let c = gfbm(w * 3.4 + 21.0, 5, 0.52) * 0.55 + gfbm(w * 17.0, oct, 0.56) * 0.17;
  return c + left * 0.62 - 0.30;
}
@compute @workgroup_size(8, 8) fn surface(@builtin(global_invocation_id) id: vec3u) {
  let dim = vec2f(textureDimensions(outA)); let uv = (vec2f(id.xy) + 0.5) / dim; let p = mapDir(uv);
  let cont = landHeight(p, 9);
  let mtn = ridged(warp3(p, 30.0, 0.006) * 26.0 + 2.0, 8, 0.55);
  let belt = smoothstep(0.02, 0.35, gfbm(p * 6.0 + 40.0, 3, 0.5) + 0.12);
  let e = 0.0011; let tx = normalize(cross(vec3f(0.0, 0.0, 1.0), p)); let tz = normalize(cross(p, tx));
  let land = smoothstep(-0.002, 0.006, cont);
  let elev = max(cont, 0.0) * 0.5 + belt * smoothstep(0.02, 0.22, cont) * pow(mtn, 1.6) * 1.5; // about 0..1.6
  // Relief from finite differences of the mountain term only, which is what low sun picks out.
  let k = 0.0009;
  let mx = ridged(warp3(normalize(p + tx * k), 30.0, 0.006) * 26.0 + 2.0, 8, 0.55);
  let mz = ridged(warp3(normalize(p + tz * k), 30.0, 0.006) * 26.0 + 2.0, 8, 0.55);
  let amp = 3.4 * belt * smoothstep(0.0, 0.2, cont) + 1.4; // km
  let g = vec2f(pow(mx, 1.6) - pow(mtn, 1.6), pow(mz, 1.6) - pow(mtn, 1.6)) * amp / (k * RP) * land;
  let n = normalize(vec3f(-g.x, 1.0, -g.y));

  let moist = gfbm(p * 5.0 + 70.0, 5, 0.55) + 0.25 * gfbm(p * 60.0, 5, 0.6) + 0.35 * (1.0 - smoothstep(0.0, 0.25, cont)) + 0.12;
  let grain = gfbm(p * 190.0, 5, 0.65);
  let desert = mix(vec3f(0.36, 0.27, 0.13), vec3f(0.55, 0.45, 0.27), smoothstep(-0.5, 0.6, grain + gfbm(p * 33.0, 4, 0.5)));
  let rust = vec3f(0.33, 0.20, 0.09);
  let green = mix(vec3f(0.035, 0.085, 0.022), vec3f(0.12, 0.17, 0.045), smoothstep(-0.6, 0.6, grain));
  let steppe = vec3f(0.23, 0.22, 0.09);
  var col = mix(desert, rust, smoothstep(0.1, 0.7, gfbm(p * 22.0 + 11.0, 4, 0.55)) * 0.7);
  col = mix(col, steppe, smoothstep(-0.25, 0.10, moist)); col = mix(col, green, smoothstep(0.05, 0.42, moist));
  let rock = vec3f(0.23, 0.185, 0.15); col = mix(col, rock, smoothstep(0.30, 0.85, elev) * 0.8);
  let snow = smoothstep(0.74, 1.30, elev + grain * 0.10 - abs(g.x + g.y) * 0.05);
  col = mix(col, vec3f(0.86, 0.89, 0.93), snow);
  // Rivers read as thin dark veins with green banks.
  let rv = abs(gnoise(warp3(p, 24.0, 0.014) * 14.0)); let river = 0.55 * smoothstep(0.007, 0.002, rv) * smoothstep(0.35, 0.1, elev) * land;
  col = mix(col, green * 0.8, smoothstep(0.045, 0.01, rv) * smoothstep(0.35, 0.1, elev) * 0.65);

  let depth = max(-cont, 0.0);
  let shelf = exp(-depth * 34.0) ; let shelf2 = exp(-depth * 9.0);
  var sea = vec3f(0.0035, 0.013, 0.036); sea = mix(sea, vec3f(0.010, 0.060, 0.090), shelf2 * 0.7);
  sea = mix(sea, vec3f(0.055, 0.215, 0.215), shelf * smoothstep(-0.3, 0.5, gfbm(p * 140.0, 4, 0.6) + 0.2) * 0.85);
  sea += vec3f(0.002, 0.010, 0.006) * max(gfbm(warp3(p, 40.0, 0.008) * 60.0, 5, 0.6), 0.0) * 2.5; // plankton
  let water = clamp(max(1.0 - land, river), 0.0, 1.0);
  col = mix(col, sea, water);
  textureStore(outA, id.xy, vec4f(sqrt(clamp(col, vec3f(0.0), vec3f(1.0))), water)); // sqrt keeps the dark sea smooth
  textureStore(outB, id.xy, vec4f(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, clamp(elev / 1.8, 0.0, 1.0), snow));
}

// ---- Cloud density without fine detail, for sunlight transport ------------------------------------
fn coarse(p: vec3f) -> f32 {
  let r = length(p); let h = r - RP; if (h < CLOUD_BASE || h > CLOUD_TOP) { return 0.0; }
  let w = textureSampleLevel(weatherT, samp, mapUV(p / r), 0.0);
  let top = deckTop(w);
  let x = (h - CLOUD_BASE) / max(top - CLOUD_BASE, 0.05); if (x > 1.0) { return 0.0; }
  let n = textureSampleLevel(shapeT, rep, p / 34.0, 0.0).r;
  let prof = smoothstep(0.0, 0.10, x) * smoothstep(1.0, 0.55, x);
  return clamp((w.r * (0.55 + 0.45 * prof) - (1.0 - n) * 0.55) * 2.2, 0.0, 1.0) * prof;
}
// Eight levels, 0.3 to 15 km: how much cloud lies toward the sun. Stored as exp(-od/4).
@compute @workgroup_size(8, 8) fn sunlight(@builtin(global_invocation_id) id: vec3u) {
  let d = mapDir((vec2f(id.xy) + 0.5) / vec2f(textureDimensions(outArr).xy)); let sun = B.sun.xyz; var o: array<f32, 8>;
  for (var j = 0; j < 8; j++) {
    let h = 0.3 + 14.2 * f32(j) / 7.0; let p = d * (RP + h); var od = 0.0;
    if (dot(d, sun) > -0.09) {
      let ex = min(raySphere(p, sun, RP + CLOUD_TOP).y, 190.0); var t = 0.0; let N = 44.0;
      for (var i = 0.0; i < N; i += 1.0) {
        let a = (i + 1.0) / N; let t1 = ex * a * a * (0.35 + 0.65 * a); let m = (t + t1) * 0.5; let q = p + sun * m;
        od += coarse(q) * (t1 - t); t = t1;
      }
    }
    o[j] = exp(-od * 0.25 * 2.0);
  }
  textureStore(outArr, id.xy, 0, vec4f(o[0], o[1], o[2], o[3])); textureStore(outArr, id.xy, 1, vec4f(o[4], o[5], o[6], o[7]));
}

// The planet as a light source for the ship and the lettering.
@compute @workgroup_size(8, 8) fn litmap(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(outHdr)); let d = mapDir(uv); let mu = dot(d, B.sun.xyz);
  let lod = 3.0; let s = textureSampleLevel(surfT, samp, uv, lod); let w = textureSampleLevel(weatherT, samp, uv, lod);
  let T = textureSampleLevel(transT, samp, transUV(RP + 3.0, max(mu, -0.05)), 0.0).rgb * smoothstep(-0.05, 0.03, mu);
  let sky = textureSampleLevel(skyT, samp, vec2f(mu * 0.5 + 0.5, 0.15), 0.0).rgb;
  let sh = textureSampleLevel(odT, samp, uv, 0, 0.0).r;
  let E = SUN_E * T * max(mu, 0.02);
  let ground = s.rgb * s.rgb / EXPI * (E * sh + sky); let cloud = (E * 0.75 + sky * 0.8) / EXPI * 0.8;
  let haze = sky / EXPI * 0.45 + E * vec3f(0.004, 0.010, 0.026);
  textureStore(outHdr, id.xy, vec4f(mix(ground, cloud, smoothstep(0.05, 0.6, w.r)) + haze, 1.0));
}
