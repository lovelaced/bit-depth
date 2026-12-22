// Bolts, plasma, smoke, fire and splashes. Every piece is a true capsule or sphere, found per pixel
// inside a quad that just covers it, so shots look solid from any side, even straight on.
//#include "arena_bind1"
struct Fx { a: vec4f, b: vec4f, k: vec4f, p: vec4f } // ends + radii; kind, ramp, second ramp, brightness; seed, three extras
@group(1) @binding(1) var<storage, read> fx: array<Fx>;
struct VO {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) a: vec4f, @location(1) @interpolate(flat) b: vec4f,
  @location(2) @interpolate(flat) k: vec4f, @location(3) @interpolate(flat) p: vec4f,
  @location(4) @interpolate(flat) thru: u32,
}
const HALO = 1.45;

@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let n = max(u32(A.storm.y), 1u); let x = fx[ii % n]; var a = x.a; var b = x.b; let kind = u32(x.k.x); let thru = ii / n;
  if (thru == 1u) { a = vec4f(nearPoint(a.xyz), a.w); b = vec4f(nearPoint(b.xyz), b.w); }
  var o: VO; o.a = a; o.b = b; o.k = x.k; o.p = x.p; o.thru = thru; o.pos = vec4f(0.0, 0.0, -1.0, 1.0);
  if (a.w <= 0.0) { return o; }
  // View space, clipped at a hand's width in front of the lens.
  let da = a.xyz - F.camPos; var va = vec3f(dot(da, F.camRight), dot(da, F.camUp), dot(da, F.camFwd));
  var vb = va; var ra = a.w; var rb = a.w;
  if (kind == 0u || kind == 2u || kind == 5u) { let db = b.xyz - F.camPos; vb = vec3f(dot(db, F.camRight), dot(db, F.camUp), dot(db, F.camFwd)); rb = b.w; }
  if (kind == 1u) { ra *= HALO; rb = ra; } if (kind == 7u) { ra *= 1.25; rb = ra; } if (kind == 8u) { ra *= 1.6; rb = ra; }
  let zn = 0.25;
  if (va.z < zn && vb.z < zn) { return o; }
  if (va.z < zn) { let t = (zn - va.z) / (vb.z - va.z); va = mix(va, vb, t); ra = mix(ra, rb, t); }
  if (vb.z < zn) { let t = (zn - vb.z) / (va.z - vb.z); vb = mix(vb, va, t); rb = mix(rb, ra, t); }
  // Square screen units, so the box around both ends is a real rectangle.
  let asp = F.res.x / F.res.y; let s = vec2f(asp / F.tanX, 1.0 / F.tanY);
  let pa = va.xy * s / va.z; let pb = vb.xy * s / vb.z; let px = 1.8 / F.res.y;
  let qa = max(ra * s.y / max(va.z - ra * 0.6, zn), px) * 1.12; let qb = max(rb * s.y / max(vb.z - rb * 0.6, zn), px) * 1.12;
  var d = pb - pa; let l = length(d); d = select(vec2f(1.0, 0.0), d / max(l, 1e-6), l > 1e-5); let e = vec2f(-d.y, d.x);
  let v = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0; let end = v.x > 0.0;
  let c = select(pa, pb, end) + d * v.x * select(qa, qb, end) + e * v.y * max(qa, qb);
  // The fragment writes the real depth. This one only has to be in front of it.
  o.pos = vec4f(c / vec2f(asp, 1.0), 0.5, 1.0);
  return o;
}

struct FO { @builtin(frag_depth) depth: f32, @location(0) lum: vec4f, @location(1) idx: vec4u, @location(2) nrm: vec4f }
fn emitAt(t: f32, k: f32, lum: f32, glow: f32, ramp: u32, n: vec3f, id: f32) -> FO {
  return FO(deviceDepth(t / k), vec4f(lum, glow, 0.0, t), vec4u(ramp, ramp, FLAG_NOEDGE, 0u), vec4f(octEncode(n), id, 0.0));
}
fn capsule(ro: vec3f, rd: vec3f, pa: vec3f, pb: vec3f, r: f32) -> f32 {
  let ba = pb - pa; let oa = ro - pa; let baba = dot(ba, ba); let bard = dot(ba, rd); let baoa = dot(ba, oa); let rdoa = dot(rd, oa); let oaoa = dot(oa, oa);
  let a = baba - bard * bard; var b = baba * rdoa - baoa * bard; var c = baba * oaoa - baoa * baoa - r * r * baba; var h = b * b - a * c;
  if (h >= 0.0) {
    let t = (-b - sqrt(h)) / max(a, 1e-6); let y = baoa + t * bard; if (y > 0.0 && y < baba) { return t; }
    let oc = select(ro - pb, oa, y <= 0.0); b = dot(rd, oc); c = dot(oc, oc) - r * r; h = b * b - c; if (h > 0.0) { return -b - sqrt(h); }
  }
  return -1.0;
}

@fragment fn fs(v: VO) -> FO {
  let ray = viewRay(v.pos.xy); let k = length(ray); let rd = ray / k; let ro = F.camPos; let kind = u32(v.k.x);
  let ramp = u32(v.k.y); let ramp2 = u32(v.k.z); let bare = (F.flags & STRIP_SURF) != 0u; let plain = (F.flags & STRIP_TEX) != 0u;
  if (v.thru == 1u) { if (holeHit(ro, rd) < 0.0 || dot(v.a.xyz - A.pa.xyz, A.paF.xyz) < 0.0) { discard; } }
  switch kind {
    case 0u, 5u: { // a solid rod of light: white inside, one pure color outside
      let ba = v.b.xyz - v.a.xyz; let mid = (v.a.xyz + v.b.xyz) * 0.5;
      // Never thinner than a pixel and a half.
      let r = max(max(v.a.w, v.b.w), distance(mid, ro) * F.tanY * 1.6 / F.res.y);
      let t = capsule(ro, rd, v.a.xyz, v.b.xyz, r); if (t < 0.02) { discard; }
      let p = ro + rd * t; let y = saturate(dot(p - v.a.xyz, ba) / max(dot(ba, ba), 1e-5)); let n = normalize(p - v.a.xyz - ba * y);
      let nv = abs(dot(n, rd)); let beam = kind == 5u; let hot = nv > select(0.62, 0.5, beam);
      if (bare) { // vector lasers: an outline up close, a bright stroke far away
        let inside = nv > 0.55 && r * F.res.y / (t * F.tanY) > 5.0; return emitAt(t, k, select(1.7, 0.0, inside), select(0.7, 0.0, inside), ramp, n, 0.0);
      }
      if (plain) { return emitAt(t, k, 1.5, 0.4, ramp, n, 0.0); }
      let l = v.k.w * select(1.15, 3.2, hot) * select(0.35 + 0.65 * smoothstep(0.0, 0.5, y), 0.85 + 0.3 * hash21(vec2f(floor(y * 60.0), floor(F.world * 60.0))), beam);
      return emitAt(t, k, l, l * 0.5, select(ramp, WHITE, hot && (beam || y > 0.12)), n, 0.0);
    }
    case 1u: { // plasma: bands of color crawl over a bright ball, arcs jump off its edge
      let R = v.a.w; let oc = ro - v.a.xyz; let b = dot(oc, rd); let h = b * b - dot(oc, oc) + R * R; let T = F.world + v.p.x; let many = v.k.z < 0.5;
      if (h > 0.0 && -b - sqrt(h) > 0.02) {
        let t = -b - sqrt(h); let n = (oc + rd * t) / R; let nv = abs(dot(n, rd));
        var q = n; q += 0.5 * sin(q.yzx * 3.1 + vec3f(T * 5.0, -T * 4.0, T * 3.0)); q += 0.3 * sin(q.zxy * 5.3 - T * 6.0);
        let f = 0.5 + 0.5 * sin(q.x * 4.0 + q.y * 5.0 + q.z * 3.0 + T * 4.0);
        let rmp = select(ramp, ringRamp(q.y * 2.4 + q.x * 1.6 + T * 3.0), many);
        if (bare) { // a globe of wire
          let lat = abs(fract((asin(clamp(n.y, -1.0, 1.0)) / PI) * 6.0 + 0.5) - 0.5); let lon = abs(fract(atan2(n.z, n.x) / TAU * 10.0 + T) - 0.5) * length(n.xz);
          let e = select(0.0, 1.5, nv < 0.22 || lat < 0.07 || lon < 0.07); return emitAt(t, k, e, e * 0.3, rmp, n, 0.0);
        }
        if (plain) { return emitAt(t, k, 0.7 + 0.8 * step(0.5, nv), 0.3, rmp, n, 0.0); }
        let core = smoothstep(0.45, 0.95, nv * 0.7 + f * 0.45); let l = v.k.w * (0.55 + 0.6 * f + 1.9 * core);
        return emitAt(t, k, l, l * 0.42, select(rmp, WHITE, core > 0.72), n, 0.0);
      }
      // The halo is made of texels: they thin out and flicker away from the ball.
      let t = -b; if (bare || plain || t < 0.1) { discard; }
      let p = oc + rd * t; let d = length(p) / R; let a = atan2(dot(p, F.camUp), dot(p, F.camRight));
      let arc = noise3(vec3f(cos(a) * 2.6, sin(a) * 2.6, T * 7.0)); let keep = (HALO - d) / (HALO - 1.0) * (0.25 + 1.1 * arc);
      if (hash31(floor(p / R * 11.0) + floor(T * 24.0)) > keep) { discard; }
      return emitAt(t, k, v.k.w * 0.9, 0.3, select(ramp, ringRamp(a * 1.4 + T * 2.0), many), -rd, 0.0);
    }
    case 2u: { // smoke ribbon, dithered away in world texels
      let ba = v.b.xyz - v.a.xyz; let d1 = dot(ba, rd); let oa = v.a.xyz - ro;
      let s = saturate((d1 * dot(oa, rd) - dot(oa, ba)) / max(dot(ba, ba) - d1 * d1, 1e-5)); let c = v.a.xyz + ba * s; let t = dot(c - ro, rd);
      if (bare || t < 0.2) { discard; }
      let p = ro + rd * t; let x = distance(p, c) / mix(v.a.w, v.b.w, s); if (x > 1.0) { discard; }
      let dens = mix(v.p.y, v.p.z, s); let cloud = noise3(p * 0.9 + v.p.x) * 0.7 + 0.45;
      let cell = exp2(round(log2(90.0 / t))); if (hash31(floor(p * cell)) > dens * dens * (1.15 - x * x) * cloud * 1.25) { discard; }
      return emitAt(t, k, v.k.w * (0.55 + 0.75 * (1.0 - x) * cloud), select(0.0, 0.25, dens > 0.88), ramp2, -rd, 0.3);
    }
    case 3u: { // one square texel
      let z = dot(v.a.xyz - ro, F.camFwd); let q = ro + ray * z - v.a.xyz; if (max(abs(dot(q, F.camRight)), abs(dot(q, F.camUp))) > max(v.a.w * 0.5, z * F.tanY * 0.9 / F.res.y)) { discard; }
      return emitAt(z * k, k, v.k.w, v.k.w * 0.3, ramp, -rd, 0.4);
    }
    case 4u: { // fire: a sphere eaten away from its cool side
      let R = v.a.w; let oc = ro - v.a.xyz; let b = dot(oc, rd); let h = b * b - dot(oc, oc) + R * R; if (h < 0.0) { discard; }
      let t = -b - sqrt(h); if (t < 0.1) { discard; } let n = (oc + rd * t) / R; let age = v.p.y; let nv = abs(dot(n, rd));
      let q = floor(n * 9.0) / 9.0; let f = noise3(q * 2.1 + v.p.x + vec3f(0.0, -age * 2.4, 0.0)) * 0.65 + noise3(q * 5.3 + v.p.x * 1.7) * 0.35;
      let body = f + 0.5 * nv - age * 0.85; let rim = 0.22 + 0.25 * (1.0 - nv); if (body < rim) { discard; }
      if (bare) { return emitAt(t, k, select(0.0, 1.2, body < rim + 0.08), 0.0, TRIM, n, 0.0); }
      let heat = body * 1.5 - age * 1.3 + 0.35 * n.y; let rmp = select(select(select(SLATE, TRIM, heat > 0.12), SODIUM, heat > 0.42), WHITE, heat > 0.95);
      let l = v.k.w * max(0.09, heat * heat * 0.9 + 0.12); return emitAt(t, k, l, l * 0.35, rmp, n, 0.35);
    }
    case 6u: { // a star of light, always facing us
      let z = dot(v.a.xyz - ro, F.camFwd); let q = (ro + ray * z - v.a.xyz) / v.a.w; let x = dot(q, F.camRight); let y = dot(q, F.camUp); let r = length(vec2f(x, y));
      let a = atan2(y, x) + v.p.x; let spike = pow(abs(cos(a * 2.0)), 14.0) * 0.7 + pow(abs(cos(a * 3.0 + 1.0)), 20.0) * 0.4; let e = 0.34 + 0.66 * spike - r;
      if (e < 0.0 || hash21(floor(v.pos.xy)) > 0.25 + e * 5.0 || (bare && r > 0.12)) { discard; }
      let l = v.k.w * v.p.y * (0.7 + 2.0 * max(0.3 - r, 0.0)); return emitAt(max(z - 0.6, 0.1) * k, k, l, l * 0.5, select(ramp2, ramp, r < 0.24), -rd, 0.0);
    }
    case 8u: { // the gunner's frame: four corners, a cross of ticks, and a diamond once it is locked
      let z = dot(v.a.xyz - ro, F.camFwd); let q = (ro + ray * z - v.a.xyz) / v.a.w; let p = abs(vec2f(dot(q, F.camRight), dot(q, F.camUp))); let px = max(z * F.tanY * 2.2 / (F.res.y * v.a.w), 0.03);
      let m = max(p.x, p.y); let lo = min(p.x, p.y); let corner = abs(m - 1.0) < px && lo > 0.58; let tick = lo < px * 0.6 && m > 1.12 && m < 1.42; let gem = v.p.z > 0.5 && abs(p.x + p.y - 0.80) < px * 0.8;
      if (!(corner || tick || gem)) { discard; }
      return emitAt(max(z - 6.0, 0.5) * k, k, v.k.w * v.p.y, 0.4, ramp, -rd, 0.0);
    }
    default: { // a round door in the wall
      let n = normalize(v.b.xyz - v.a.xyz); let den = dot(rd, n); let t = dot(v.a.xyz + n * 0.6 - ro, n) / select(den, 1e-4, abs(den) < 1e-4); if (t < 0.1) { discard; }
      let r = distance(ro + rd * t, v.a.xyz) / v.a.w; if (r > 1.2) { discard; }
      if (r < 1.0) { return emitAt(t, k, 0.0, 0.0, SLATE, n, 0.9); }
      return emitAt(t, k, v.k.w * (1.2 - (r - 1.0) * 3.0), 0.7, ramp, n, 0.9);
    }
  }
}
