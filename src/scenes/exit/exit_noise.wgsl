// Tiling 3D cloud noise.
//#include "exit_common"
@group(0) @binding(0) var outTex: texture_storage_3d<rgba8unorm, write>;

fn th33(p: vec3f, per: f32) -> vec3f { return h33(p - floor(p / per) * per); }
fn tworley(p: vec3f, per: f32) -> f32 {
  let i = floor(p); let f = p - i; var a = 9.0;
  for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec3f(f32(x), f32(y), f32(z)); let d = o + th33(i + o, per) - f; a = min(a, dot(d, d));
  } } }
  return 1.0 - min(sqrt(a), 1.0);
}
fn tperlin(p: vec3f, per: f32) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); var c: array<f32, 8>;
  for (var k = 0; k < 8; k++) {
    let o = vec3f(f32(k & 1), f32((k >> 1u) & 1), f32((k >> 2u) & 1));
    c[k] = dot(th33(i + o, per) * 2.0 - 1.0, f - o);
  }
  return mix(mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y), mix(mix(c[4], c[5], u.x), mix(c[6], c[7], u.x), u.y), u.z) * 1.25;
}
@compute @workgroup_size(4, 4, 4) fn shape(@builtin(global_invocation_id) id: vec3u) {
  let n = f32(textureDimensions(outTex).x); let p = (vec3f(id) + 0.5) / n;
  var pf = 0.0; var a = 0.5; var f = 4.0;
  for (var i = 0; i < 4; i++) { pf += a * tperlin(p * f + f32(i) * 7.0, f); a *= 0.55; f *= 2.0; }
  let per = clamp(pf * 0.9 + 0.5, 0.0, 1.0);
  let w0 = tworley(p * 4.0, 4.0); let w1 = tworley(p * 8.0, 8.0); let w2 = tworley(p * 16.0, 16.0); let w3 = tworley(p * 32.0, 32.0);
  let wf = w0 * 0.55 + w1 * 0.28 + w2 * 0.17;
  let pw = clamp((per - (wf - 1.0)) / (1.0 - (wf - 1.0)), 0.0, 1.0); // Perlin-Worley
  textureStore(outTex, id, vec4f(pw, w1 * 0.6 + w2 * 0.27 + w3 * 0.13, per, wf));
}
@compute @workgroup_size(4, 4, 4) fn detail(@builtin(global_invocation_id) id: vec3u) {
  let n = f32(textureDimensions(outTex).x); let p = (vec3f(id) + 0.5) / n;
  let w0 = tworley(p * 6.0, 6.0); let w1 = tworley(p * 12.0, 12.0); let w2 = tworley(p * 24.0, 24.0);
  let c0 = tperlin(p * 5.0, 5.0) * 0.5 + 0.5; let c1 = tperlin(p * 10.0 + 3.0, 10.0) * 0.5 + 0.5;
  textureStore(outTex, id, vec4f(w0 * 0.6 + w1 * 0.27 + w2 * 0.13, c0, c1, w1));
}
