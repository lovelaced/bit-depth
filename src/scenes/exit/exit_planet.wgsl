// Full-resolution background: stars, sun, ocean, land, atmosphere, with the clouds composited in depth.
//#include "exit_scene"
@group(1) @binding(0) var cloudT: texture_2d<f32>;
@group(1) @binding(1) var cloudD: texture_2d<f32>;
@group(1) @binding(2) var localT: texture_2d<f32>; // ship and lettering, premultiplied

fn starField(d: vec3f) -> vec3f {
  var col = vec3f(0.0);
  for (var L = 0; L < 2; L++) {
    let s = select(110.0, 230.0, L == 1);
    // Cube-face cells keep star size even across the sky.
    let a = abs(d); var uv: vec2f; var face = 0.0;
    if (a.x > a.y && a.x > a.z) { uv = d.yz / a.x; face = select(1.0, 2.0, d.x > 0.0); }
    else if (a.y > a.z) { uv = d.xz / a.y; face = select(3.0, 4.0, d.y > 0.0); }
    else { uv = d.xy / a.z; face = select(5.0, 6.0, d.z > 0.0); }
    let g = uv * s; let i = floor(g); let h = h33(vec3f(i, face * 19.0 + f32(L) * 7.0)); let h2 = h33(vec3f(i.yx, face * 31.0));
    let pxs = s * 2.0 * X.tanX / X.res.x; let r = length(g - i - 0.25 - h.xy * 0.5) / max(pxs, 0.02);
    let mag = pow(max(h.z - 0.93, 0.0) / 0.07, 6.0) * select(2.4, 1.1, L == 1) + pow(max(h.z - 0.93, 0.0) / 0.07, 2.0) * 0.03;
    let tint = mix(vec3f(1.0, 0.78, 0.58), vec3f(0.68, 0.82, 1.0), h2.x);
    col += tint * mag * exp(-r * r * 1.1);
  }
  let band = exp(-pow(dot(d, normalize(vec3f(0.62, 0.55, -0.56))) * 4.2, 2.0));
  let n = textureSampleLevel(shapeT, rep, d * 1.7, 0.0); let n2 = textureSampleLevel(shapeT, rep, d * 0.6 + 0.3, 0.0);
  col += band * mix(vec3f(0.55, 0.50, 0.62), vec3f(0.80, 0.66, 0.50), n2.b) * pow(n.b * n2.a * 1.6, 2.4) * 0.075;
  return col;
}

@fragment fn planet(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let near = textureLoad(localT, vec2i(pos.xy), 0);
  if (near.a > 0.998) { return vec4f(near.rgb, 1.0); }
  return vec4f(near.rgb + (1.0 - near.a) * world(pos), 1.0);
}
fn world(pos: vec4f) -> vec3f {
  let uv = pos.xy / X.res; let rd = exitRay(uv); let ro = X.camPos; let c = dot(rd, X.sun);
  var bg = starField(rd) * 0.034 * X.stars;
  let sd = acos(clamp(dot(rd, X.seen), -1.0, 1.0)); let disc = smoothstep(0.0062, 0.0052, sd);
  let atm = raySphere(ro, rd, RT); let gnd = raySphere(ro, rd, RP);
  let hit = gnd.y > gnd.x && gnd.x > 0.0;
  if (!hit) { bg += vec3f(1.0, 0.97, 0.92) * disc * 1400.0; }
  if (atm.y < max(atm.x, 0.0)) { return bg; }

  // Clouds: upsample, rejecting neighbors on the other side of the limb.
  let cl = textureSampleLevel(cloudT, samp, uv, 0.0); let cdim = vec2f(textureDimensions(cloudD));
  let dc = textureLoad(cloudD, vec2i(clamp(uv * cdim, vec2f(0.0), cdim - 1.0)), 0).r;

  var surf = vec3f(0.0); let px = 2.0 * X.tanY / X.res.y;
  if (hit) {
    let p = ro + rd * gnd.x; let up = normalize(p); let muv = mapUV(up); let mu = dot(up, X.sun);
    let foot = px * gnd.x / max(dot(-rd, up), 0.15); let lod = clamp(log2(foot / 0.75), 0.0, 9.0);
    let s = textureSampleLevel(surfT, samp, muv, lod); let n4 = textureSampleLevel(normT, samp, muv, lod);
    let tx = normalize(cross(vec3f(0.0, 0.0, 1.0), up)); let tz = normalize(cross(up, tx));
    let nn = n4.xy * 2.0 - 1.0; let n = normalize(up * sqrt(max(1.0 - dot(nn, nn), 0.05)) + tx * nn.x + tz * nn.y);
    var alb = s.rgb * s.rgb;
    let g3 = textureSampleLevel(detailT, rep, p / 9.0, clamp(log2(foot / 0.14), 0.0, 6.0)); // ground grain below the map's resolution
    let g4 = textureSampleLevel(detailT, rep, p / 31.0, clamp(log2(foot / 0.48), 0.0, 6.0));
    alb *= mix(1.0, (0.62 + 0.76 * g3.g) * (0.70 + 0.60 * g4.g), (1.0 - s.a) * smoothstep(3.5, 0.3, foot));
    let od = sunOD(muv, 0.3); let sh = 0.06 + 0.94 * exp(-od * 1.9); let S = SUN_E * sunTrans(RP + 0.1, mu); let sky = skyIrr(mu, 0.2);
    let ao = 1.0 - 0.35 * textureSampleLevel(weatherT, samp, muv, lod + 1.0).r;
    let slope = max(dot(n, X.sun), 0.0) * 0.8 + max(mu, 0.0) * 0.2; // each texel holds many smaller slopes, some of them lit
    let skyG = mix(sky, vec3f(dot(sky, vec3f(0.3, 0.6, 0.1))), 0.45);
    surf = alb / EXPI * (S * slope * smoothstep(-0.02, 0.06, mu) * sh * 1.25 + skyG * ao);
    if (s.a > 0.01) { // sea: rough mirror. Wind patches vary the roughness, which is what makes glint look alive.
      let wind = textureSampleLevel(shapeT, rep, p / 170.0, 0.0); let gust = textureSampleLevel(shapeT, rep, p / 38.0, 0.0);
      let al = clamp(0.060 + 0.15 * smoothstep(0.25, 0.75, wind.b) + 0.10 * (gust.b - 0.5), 0.045, 0.30); let a2 = al * al;
      let H = normalize(X.sun - rd); let nh = max(dot(up, H), 0.0); let nv = max(dot(up, -rd), 0.02); let nl = max(mu, 0.0);
      let D = a2 / (EXPI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0)); let k = al * 0.5;
      let V = 1.0 / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
      let F = 0.02 + 0.98 * pow(1.0 - max(dot(H, -rd), 0.0), 5.0);
      let Fv = 0.02 + 0.98 * pow(1.0 - nv, 5.0) * 0.55;
      surf += s.a * (S * nl * D * V * F * sh + sky / EXPI * Fv * 0.9);
    }
  }

  // One march gives the haze in front of the clouds and the haze in front of the ground.
  let a0 = max(atm.x, 0.0); let a1 = select(atm.y, gnd.x, hit); let N = 26.0;
  let pr = phaseR(c); let pm = phaseM(c); var T = vec3f(1.0); var I = vec3f(0.0); var Ic = vec3f(0.0); var Tc = vec3f(1.0); var got = false;
  let mid = select(0.5 * (a0 + a1), a1, hit); var tp = a0; let jit = ihash(pos.xy) - 0.5;
  let clear = select(1.0, mix(1.0, 0.56, smoothstep(0.0, 0.16, -dot(rd, normalize(ro + rd * gnd.x)))), hit); // a clean day: less veil over the ground than over the limb
  for (var i = 0.0; i < N; i += 1.0) {
    var f = (i + 1.0) / N; // dense samples where the air is thick: near the ground, or around the closest approach
    var t1: f32;
    if (hit) { t1 = a0 + (a1 - a0) * (1.0 - pow(max(1.0 - f, 0.0), 1.8)); }
    else { let g = f * 2.0 - 1.0; t1 = mid + (a1 - a0) * 0.5 * sign(g) * pow(abs(g), 1.7); }
    let dt = t1 - tp; let p = ro + rd * (tp + dt * (0.5 + 0.35 * jit)); let r = length(p); let h = r - RP; let m = medium(h); let mu = dot(p, X.sun) / r;
    if (!got && t1 > dc) { got = true; let e = exp(-m.ext * max(dc - tp, 0.0)); Ic = I; Tc = T * e; }
    var vis = 1.0; if (h < CLOUD_TOP && dt < 80.0) { vis = 0.18 + 0.82 * exp(-sunOD(mapUV(p / r), max(h, 0.3)) * 0.5); }
    let S = SUN_E * (sunTrans(r, mu) * vis * (m.sr * pr + m.sm * pm) + multi(mu, h) * (m.sr + m.sm));
    let st = exp(-m.ext * dt); I += T * S * clear * (vec3f(1.0) - st) / max(m.ext, vec3f(1e-7)); T *= st; tp = t1;
  }
  if (!got) { Ic = I; Tc = T; }
  let behind = I - Ic + T * select(bg, surf, hit);
  return Ic + Tc * cl.rgb + cl.a * behind;
}
