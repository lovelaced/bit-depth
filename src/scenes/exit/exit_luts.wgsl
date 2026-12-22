// Atmosphere tables: transmittance, multiple scattering, sky irradiance.
//#include "exit_common"
@group(0) @binding(0) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var transT: texture_2d<f32>;
@group(0) @binding(3) var msT: texture_2d<f32>;

@compute @workgroup_size(8, 8) fn transmittance(@builtin(global_invocation_id) id: vec3u) {
  let dim = vec2f(textureDimensions(outTex)); let uv = vec2f(id.xy) / (dim - 1.0);
  let H = sqrt(RT * RT - RP * RP); let rho = uv.y * H; let r = sqrt(rho * rho + RP * RP);
  let dmin = RT - r; let dmax = rho + H; let d = dmin + uv.x * (dmax - dmin);
  var mu = 1.0; if (d > 1e-4) { mu = clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0); }
  var od = vec3f(0.0); let N = 256.0;
  for (var i = 0.5; i < N; i += 1.0) { let s = d * i / N; od += medium(sqrt(r * r + s * s + 2.0 * r * mu * s) - RP).ext; }
  textureStore(outTex, id.xy, vec4f(exp(-od * d / N), 1.0));
}
fn sunT(p: vec3f, sun: vec3f) -> vec3f {
  let r = length(p); let mu = dot(p, sun) / r;
  let horizon = -sqrt(max(1.0 - (RP / r) * (RP / r), 0.0));
  return textureSampleLevel(transT, samp, transUV(max(r, RP + 0.01), max(mu, horizon)), 0.0).rgb * smoothstep(-0.006, 0.006, mu - horizon);
}
fn sph(i: f32, n: f32) -> vec3f {
  let z = 1.0 - (2.0 * i + 1.0) / n; let a = i * 2.39996323; let s = sqrt(max(1.0 - z * z, 0.0));
  return vec3f(cos(a) * s, z, sin(a) * s);
}
@compute @workgroup_size(8, 8) fn multiscatter(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(outTex));
  let mu = uv.x * 2.0 - 1.0; let r = RP + 0.05 + uv.y * uv.y * (RT - RP - 0.2);
  let sun = vec3f(sqrt(1.0 - mu * mu), mu, 0.0); let o = vec3f(0.0, r, 0.0);
  var L2 = vec3f(0.0); var fms = vec3f(0.0); let N = 64.0;
  for (var i = 0.0; i < N; i += 1.0) {
    let d = sph(i, N); let g = raySphere(o, d, RP); let hit = g.x > 0.0 && g.y > g.x;
    let tm = select(raySphere(o, d, RT).y, g.x, hit); let dt = tm / 20.0; var T = vec3f(1.0);
    for (var k = 0.5; k < 20.0; k += 1.0) {
      let p = o + d * (k * dt); let m = medium(length(p) - RP); let st = exp(-m.ext * dt);
      let si = (vec3f(1.0) - st) / max(m.ext, vec3f(1e-7)); let sc = m.sr + m.sm;
      L2 += T * si * sc * sunT(p, sun) / (4.0 * EXPI); fms += T * si * sc / (4.0 * EXPI) * (4.0 * EXPI / N) ; T *= st;
    }
    if (hit) { let p = o + d * tm; L2 += T * sunT(p * 1.00002, sun) * max(dot(normalize(p), sun), 0.0) * 0.25 / EXPI; }
  }
  L2 = L2 / N;
  textureStore(outTex, id.xy, vec4f(L2 / (vec3f(1.0) - min(fms, vec3f(0.92))), 1.0));
}
// Irradiance arriving on an upward surface from the sky alone. x: sun height, y: altitude.
@compute @workgroup_size(8, 8) fn skyirr(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(outTex));
  let mu = uv.x * 2.0 - 1.0; let r = RP + 0.05 + uv.y * 20.0;
  let sun = vec3f(sqrt(1.0 - mu * mu), mu, 0.0); let o = vec3f(0.0, r, 0.0); var E = vec3f(0.0); let N = 96.0;
  for (var i = 0.0; i < N; i += 1.0) {
    var d = sph(i, N * 2.0); d.y = abs(d.y); let tm = raySphere(o, d, RT).y; let dt = tm / 24.0; var T = vec3f(1.0); var L = vec3f(0.0); let c = dot(d, sun);
    for (var k = 0.5; k < 24.0; k += 1.0) {
      let p = o + d * (k * dt); let h = length(p) - RP; let m = medium(h); let st = exp(-m.ext * dt);
      let ms = textureSampleLevel(msT, samp, vec2f(dot(p, sun) / length(p) * 0.5 + 0.5, sqrt(clamp(h / (RT - RP), 0.0, 1.0))), 0.0).rgb;
      let S = sunT(p, sun) * (m.sr * phaseR(c) + m.sm * phaseM(c)) + ms * (m.sr + m.sm);
      L += T * S * (vec3f(1.0) - st) / max(m.ext, vec3f(1e-7)); T *= st;
    }
    E += L * d.y * 2.0 * EXPI / N;
  }
  textureStore(outTex, id.xy, vec4f(E, 1.0));
}
