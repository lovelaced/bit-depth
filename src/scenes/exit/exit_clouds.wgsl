// Volumetric clouds. Writes light before the atmosphere is applied, transmittance and mean distance.
//#include "exit_scene"
struct COut { @location(0) c: vec4f, @location(1) d: vec4f }

fn density(p: vec3f, r: f32, w: vec4f, lod: f32) -> f32 {
  let h = r - RP;
  let top = deckTop(w);
  let x = (h - CLOUD_BASE) / max(top - CLOUD_BASE, 0.05);
  if (x <= 0.0 || x >= 1.0) { return 0.0; }
  let n = textureSampleLevel(shapeT, rep, p / 34.0, max(lod - 1.0, 0.0));
  let prof = smoothstep(0.0, 0.10, x) * smoothstep(1.0, 0.55, x);
  var d = w.r * (0.55 + 0.45 * prof) - (1.0 - n.r) * 0.55;
  if (d <= 0.0) { return 0.0; }
  if (lod < 3.0) {
    let e = textureSampleLevel(detailT, rep, p / 7.5, lod).r; let e2 = n.g;
    d -= (1.0 - mix(e, e2, 0.35)) * 0.42 * (1.0 - smoothstep(0.25, 0.9, d)) * mix(0.75, 1.0, x);
  }
  return clamp(d * 2.6, 0.0, 1.0) * prof;
}
fn powder(od: f32) -> f32 { return 1.0 - exp(-od * 2.0); }

@fragment fn clouds(@builtin(position) pos: vec4f) -> COut {
  let uv = pos.xy / X.cloudRes; let rd = exitRay(uv); let ro = X.camPos;
  let outer = raySphere(ro, rd, RP + CLOUD_TOP);
  var res = COut(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(1e6, 0.0, 0.0, 0.0));
  if (outer.y < max(outer.x, 0.0)) { return res; }
  let t0 = max(outer.x, 0.0);
  let gnd = raySphere(ro, rd, RP + CLOUD_BASE * 0.95);
  let solid = raySphere(ro, rd, RP); // rays that only dip under the cloud base come out again on the far side
  let t1 = select(outer.y, gnd.x, solid.y > solid.x && solid.x > 0.0);
  let c = dot(rd, X.sun);
  // Three scattering orders with ever softer phase functions (after Wrenninge).
  let ph0 = mix(hg(c, 0.80), hg(c, -0.18), 0.30) * 1.0; let ph1 = mix(hg(c, 0.45), hg(c, -0.1), 0.35); let ph2 = 1.0 / (4.0 * EXPI);
  let px = 2.0 * X.tanY / X.cloudRes.y; // km of pixel per km of distance
  let span = t1 - t0;
  let fine = clamp(max(span / 110.0, px * t0 * 1.1), 0.18, 1.7); // no finer than the pixels can show
  var t = t0 + fine * ihash(pos.xy) * 0.35; var last = t; var inside = false; var T = 1.0; var L = vec3f(0.0); var dw = 0.0; var ds = 0.0;
  let sigma = 1.7;
  for (var i = 0; i < 220 && t < t1; i++) {
    let p = ro + rd * t; let r = length(p); let h = r - RP; let up = p / r;
    let foot = px * t; let muv = mapUV(up);
    let wl = clamp(log2(foot / 0.75), 0.0, 6.0); let w = textureSampleLevel(weatherT, samp, muv, wl);
    let top = deckTop(w);
    if (h > top) { // above the local deck: fall toward it
      inside = false; last = t; t += max(fine, min((h - top) * 0.34 / max(abs(dot(rd, up)), 0.03), 2.2 + (h - top) * 1.3)); continue;
    }
    if (!inside) { // just crossed the deck: find the exact surface so silhouettes stay clean
      inside = true; var a = last; var b = t;
      for (var k = 0; k < 5; k++) {
        let m = 0.5 * (a + b); let q = ro + rd * m; let qr = length(q); let qw = textureSampleLevel(weatherT, samp, mapUV(q / qr), wl);
        if (qr - RP > deckTop(qw)) { a = m; } else { b = m; }
      }
      if (b < t - fine * 0.1) { t = b; continue; }
    }
    let lod = clamp(log2(foot / 0.12), 0.0, 5.0);
    let d = density(p, r, w, lod);
    if (d > 0.004) {
      let mu = dot(up, X.sun);
      var od = sunOD(mapUV((p + X.sun * 1.6) / length(p + X.sun * 1.6)), h + 1.6 * mu);
      // Two near steps with full detail give crisp self-shadowing on top of the baked long shadows.
      for (var k = 0; k < 2 && foot < 2.0; k++) {
        let q = p + X.sun * (0.35 + 0.9 * f32(k)); let qr = length(q);
        let qw = textureSampleLevel(weatherT, samp, mapUV(q / qr), 0.0);
        od += density(q, qr, qw, lod) * sigma * select(0.45, 0.9, k == 1);
      }
      let S = SUN_E * sunTrans(r, mu);
      let direct = S * (ph0 * exp(-od * 1.5) + ph1 * 0.60 * exp(-od * 0.60) + ph2 * 0.85 * exp(-od * 0.22)) * 2.6;
      let sky = skyIrr(mu, h) / (4.0 * EXPI) * (0.35 + 1.5 * smoothstep(CLOUD_BASE, top, h));
      let bounce = S * max(mu, 0.0) * 0.010;
      let src = (direct * mix(0.55, 1.0, powder(d * 1.6 + od * 0.2)) + sky + bounce);
      let a = 1.0 - exp(-d * sigma * fine);
      L += T * a * src; dw += T * a * t; ds += T * a; T *= 1.0 - a;
      if (T < 0.012) { T = 0.0; break; }
    }
    t += fine;
  }
  // Cirrus: a thin sheet, with ice that scatters strongly forward.
  let cs = raySphere(ro, rd, RP + 17.0); var tc = cs.x; if (tc < 0.0) { tc = cs.y; }
  if (cs.y > cs.x && tc > 0.0) {
    let p = ro + rd * tc; let up = p / length(p); let muv = mapUV(up); let mu = dot(up, X.sun);
    let w = textureSampleLevel(weatherT, samp, muv, clamp(log2(px * tc / 0.75 / sqrt(max(abs(dot(rd, up)), 0.01))), 0.0, 6.0));
    let g = textureSampleLevel(shapeT, rep, p / vec3f(26.0, 26.0, 90.0), 0.0);
    let od = pow(w.b, 1.7) * (0.45 + 0.8 * g.b) * 0.55 / max(abs(dot(rd, up)), 0.12);
    let a = 1.0 - exp(-od); let S = SUN_E * sunTrans(RP + 17.0, mu);
    let Lc = S * (mix(hg(c, 0.75), ph2, 0.5) * 1.5) + skyIrr(mu, 17.0) / (4.0 * EXPI) * 2.0;
    L = L * (1.0 - a) + Lc * a; dw += a * tc * (1.0 - ds); ds += a * (1.0 - ds); T *= 1.0 - a;
  }
  res.c = vec4f(L, T); if (ds > 1e-4) { res.d = vec4f(dw / ds, 0.0, 0.0, 0.0); }
  return res;
}
