// Half a million wall texels. Each position is a pure function of time and the texel's number.
// They feed the hull, stream into the cannon, splash on the wall, hang in the great burst, and fly home.
//#include "arena_bind1"
struct Spark { pos: vec3f, pack: u32 } // ramp 4 | tint 4 | brightness 12 | size 12
@group(1) @binding(1) var<storage, read> peelCells: array<u32, 256>;
@group(1) @binding(2) var<storage, read_write> sparks: array<Spark>;

fn curl(p: vec3f) -> vec3f { // divergence-free enough, cheap: cross of two smooth fields
  let a = vec3f(sin(p.y * 1.7 + p.z), sin(p.z * 1.5 + p.x * 1.1), sin(p.x * 1.6 + p.y));
  let b = vec3f(cos(p.z * 1.3 - p.y * 0.7), cos(p.x * 1.4 - p.z * 0.8), cos(p.y * 1.2 - p.x * 0.9));
  return cross(a, b);
}

// Where each part of the ship comes together, and when it locks.
fn yard(k: u32) -> vec4f {
  let p = array<vec4f, 10>(vec4f(0.0, 0.0, 12.0, 105.0), vec4f(0.0, 0.0, 30.0, 105.15), vec4f(-26.0, 8.0, 3.0, 105.25), vec4f(25.0, 6.0, 3.0, 105.4), vec4f(-13.0, 23.0, 4.0, 105.75),
    vec4f(13.0, 14.0, 2.0, 106.0), vec4f(-5.0, 11.0, -12.0, 106.25), vec4f(0.0, -14.0, -14.0, 106.5), vec4f(-38.0, 0.0, -20.0, 106.65), vec4f(34.0, 2.0, -16.0, 106.75));
  return p[k % 10u];
}
fn none(i: u32) { sparks[i] = Spark(vec3f(0.0), 0u); }
fn ball(r: vec4f) -> vec3f { let z = r.x * 2.0 - 1.0; let a = r.y * TAU; return vec3f(sqrt(1.0 - z * z) * vec2f(cos(a), sin(a)), z); }

@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let stride = u32(A.storm.w); let slotI = g.x + g.y * nw.x * 256u; let i = slotI * stride; // lower tiers skip texels and draw them larger
  let grow = sqrt(f32(stride));
  let cell = peelCells[(i >> 12u) & 255u]; let tx = vec2u(i & 63u, (i >> 6u) & 63u);
  let w = A.wall.x; let r = vec4f(uhashf(i * 4u + 1u), uhashf(i * 4u + 2u), uhashf(i * 4u + 3u), uhashf(i * 4u + 4u));
  let home = wallPoint(cell, (vec2f(tx) + 0.5) / 64.0); let tex = wallTexel(cell, tx);
  var shown = vec3f(1e9); var ramp = tex.ramp; var alb = tex.albedo; var emit = tex.emit; var size = 0.40; var p = home; var n = -normalize(home); var own = false;
  let bt = (w - A.boom.w) * 1.5; // seconds since the great burst, world time

  if (w < 108.0) {
    // Leaving the wall: straight out, then round the room like water down a drain, and into the part being built.
    let t0 = A.wall.y + peelDelay(cell, tx); if (w < t0) { none(slotI); return; }
    let y = yard(cell); let e = saturate((w - t0) / max(y.w - 0.05 + 0.5 * r.x - t0, 0.7)); if (e >= 1.0) { none(slotI); return; }
    let e2 = e * e * (3.0 - 2.0 * e); let tgt = y.xyz + ball(r) * vec3f(9.0, 5.0, 8.0); let lift = home * (1.0 - 0.13 * smoothstep(0.0, 0.25, e));
    let ra = length(lift.xz); let rb = length(tgt.xz); let aa = atan2(lift.z, lift.x); let da = fract((atan2(tgt.z, tgt.x) - aa) / TAU) * TAU;
    let ang = aa + da * e2; let rad = mix(ra, rb, e2 * e) + 9.0 * e * (1.0 - e); p = vec3f(cos(ang) * rad, mix(lift.y, tgt.y, e2), sin(ang) * rad);
    let arch = 4.0 * e * (1.0 - e); p += curl(home * 0.02 + vec3f(0.0, w * 0.35, 0.0)) * 7.0 * arch;
    p.y += select(24.0, -30.0, tgt.y < 0.0) * arch * smoothstep(-15.0, -60.0, p.z); // duck under the camera, or climb over it
    emit = max(emit, 0.13 * arch + 0.5 * smoothstep(0.8, 1.0, e)); n = normalize(mix(n, normalize(vec3f(r.xy - 0.5, -0.4)), e)); size = mix(0.42, 0.26, e) * (1.0 - smoothstep(0.74, 0.97, e));
  } else if (A.storm.z > 0.0 && w < A.muzzle.w + A.storm.z + 0.02 && (bt < 0.0 || w > 140.0)) {
    // Charging: color is torn off the walls and drawn down a long whirl into the cannon.
    // Ribbons, from one panel in three. The rest of the room only watches.
    if (hash1u(cell * 7u + 3u) > 0.36 || r.w > 0.62) { none(slotI); return; }
    let tl = A.muzzle.w - 0.1 + 0.35 * hash1u(cell) + r.x * (A.storm.z - 0.75); let e = (w - tl) / 0.72; if (e < 0.0 || e >= 1.0) { none(slotI); return; }
    let k = e * e * (1.6 - 0.6 * e); let ax = A.muzzle.xyz - home; let L = length(ax); let f = ax / L; let sx = normalize(cross(f, vec3f(0.13, 1.0, 0.09))); let sy = cross(sx, f);
    let ta = f32(cell) * 2.4 + k * 4.2 + w * 1.5; let mid = wallPoint(cell, vec2f(0.5)); let thin = mix(0.8, 0.10, smoothstep(0.0, 0.35, k));
    let bow = 15.0 * sin(PI * sqrt(k)) * (0.6 + 0.6 * hash1u(cell + 40u)); p = mix(mid + (home - mid) * thin, A.muzzle.xyz + (home - mid) * 0.05, k) + (sx * cos(ta) + sy * sin(ta)) * bow;
    ramp = ringRamp(f32(cell % 9u) + 0.3 * r.y); alb = 0.7; emit = 0.10 + 0.25 * r.y + 1.1 * k * k; size = 0.40 * (1.0 - 0.45 * k) * smoothstep(0.0, 0.08, e); own = true;
  } else if (w > A.splash.w && w < A.splash.w + 1.3) {
    // The great ball breaks on the wall: a crown of liquid color.
    let s = (w - A.splash.w) * 1.5; let ax = -normalize(A.splash.xyz); let sx = normalize(cross(vec3f(0.0, 1.0, 0.0), ax)); let sy = cross(ax, sx);
    let q9 = r.x * 9.0; let arm = floor(q9); let fa = abs(fract(q9) - 0.5) * 2.0; let th = (arm + fract(q9)) / 9.0 * TAU; let peak = 0.45 + 0.55 * pow(1.0 - fa, 1.5) + 0.15 * hash1u(u32(arm) + 9u); let u = pow(r.y, 0.7) * peak;
    let g = 1.0 - exp(-s * 3.2); let rad = (5.0 + 33.0 * u) * g; let hgt = max((26.0 * u) * g - 15.0 * s * s * (0.4 + u), 0.4 + 0.6 * r.z);
    p = A.splash.xyz + (sx * cos(th) + sy * sin(th)) * rad + ax * hgt; let l = length(p); if (l > 95.0) { p *= 95.0 / l; }
    n = normalize(ax * 0.6 - (sx * cos(th) + sy * sin(th))); ramp = ringRamp(arm + 0.5 + (r.w - 0.5) * 0.5); alb = 0.75; emit = 0.25 + 1.1 * exp(-s * 3.0); size = 0.52 * (1.0 - smoothstep(0.45, 0.75, s)); own = true;
    if (hash1u(u32(arm) * 97u + u32(u * 17.0) * 7u + u32(fa * 3.0)) < smoothstep(0.12, 0.6, s)) { none(slotI); return; } // it breaks into drops, and is gone before we look out
    if (size < 0.02) { none(slotI); return; }
  } else if (bt > 0.0 && bt < 8.2) {
    // Bar 134. Missile and plasma meet: a star of liquid color, a thin shock ring across their path, and
    // strings of drops. Then time stops around it. The colors keep crawling.
    let ax = normalize(A.boom.xyz - A.muzzle.xyz); let sx = normalize(cross(vec3f(0.0, 1.0, 0.0), ax)); let sy = cross(ax, sx);
    let grow = 1.0 - exp(-bt * 6.5); let late = max(bt - 0.55, 0.0); let part = i % 16u; var out = ball(r); own = true; alb = 0.6;
    if (part < 9u) { // spikes: thin, jagged, white at the root, its own hue, broken off toward the tip
      let j = u32(r.x * 150.0); let h = vec4f(hash1u(j * 5u + 70u), hash1u(j * 5u + 71u), hash1u(j * 5u + 72u), hash1u(j * 5u + 73u)); out = ball(h); let sq = normalize(cross(out, vec3f(0.31, 0.77, 0.55))); let sr = cross(out, sq);
      let L = mix(5.0, 30.0, pow(h.z, 2.6)) * (0.85 + 0.35 * h.w); let t = 1.0 - sqrt(r.y); let a = r.z * TAU; let q = floor(t * L * 0.9);
      if (hash1u(j * 31u + u32(q)) < smoothstep(0.35, 1.1, t)) { none(slotI); return; } // the gaps
      let side = sq * cos(a) + sr * sin(a); let facet = 0.72 + 0.28 * cos(floor(a / TAU * 5.0) / 5.0 * TAU * 2.0 + h.w * 9.0); let wide = (0.34 + 0.85 * h.w * h.z) * (1.0 - t) * facet * (0.7 + 0.6 * hash1u(j * 17u + u32(q)));
      p = A.boom.xyz + out * (2.5 + L * t) * grow + side * wide * grow + curl(out * 2.0 + t * 0.7) * 0.9 * t; n = normalize(side + out * 0.25);
      let lit = max(dot(n, normalize(vec3f(-0.35, 0.8, -0.5))), 0.0); let rim = 1.0 - abs(dot(n, normalize(F.camPos - p)));
      ramp = select(ringRamp(t * L * 0.23 + 0.7 * h.w), WHITE, t * L < 1.6 + r.w); emit = 0.06 + 2.2 * exp(-t * L * 0.5) + 0.5 * lit + 0.9 * rim * rim * rim; size = 0.33;
    } else if (part < 11u) { // the middle: still burning
      let m = noise3(out * 3.1 + 7.0); let m2 = noise3(out * 7.0); let R = (4.2 + 3.2 * m) * grow; p = A.boom.xyz + out * R; n = out; ramp = select(select(TRIM, SODIUM, m2 > 0.42), WHITE, m2 + m > 1.12); emit = 0.3 + 2.4 * pow(m2, 2.0) * (0.5 + m); size = 0.42;
    } else if (part < 14u) { // the shock: a thin disc of glitter, sharp at its outer edge
      let a = r.x * TAU; let fan = noise3(vec3f(cos(a) * 9.0, sin(a) * 9.0, 2.0)); let y = pow(r.y, 0.35); if (r.w > pow(fan, 3.0) * 1.6 + 0.05 && y < 0.95) { none(slotI); return; }
      out = sx * cos(a) + sy * sin(a); let R = mix(9.0, 33.0 + 4.0 * fan, y) * grow; p = A.boom.xyz + out * R + ax * ((r.z - 0.5) * 0.3 + 1.2 * sin(a * 3.0) * y); n = select(-ax, ax, r.w > 0.5); ramp = select(ringRamp(length(out * R) * 0.34), WHITE, y > 0.975); emit = 0.25 + 0.9 * pow(y, 8.0); size = 0.17 + 0.13 * y;
    } else { // shards, tumbling
      let j = u32(r.x * 210.0); let h = vec4f(hash1u(j * 5u + 570u), hash1u(j * 5u + 571u), hash1u(j * 5u + 572u), hash1u(j * 5u + 573u)); out = ball(h); let e0 = ball(h.zwxy); let e1 = normalize(cross(e0, out + 0.01)); let nn = cross(e0, normalize(cross(e1, e0)));
      let far = mix(11.0, 40.0, h.z) * grow; let big = 0.5 + 1.7 * h.w * h.w; var u = r.yz; if (u.x + u.y > 1.0) { u = 1.0 - u; } let edge = min(min(u.x, u.y), 1.0 - u.x - u.y);
      p = A.boom.xyz + out * far + (e0 * (u.x - 0.33) * 2.6 + e1 * (u.y - 0.33)) * big; n = nn; if (dot(n, F.camPos - p) < 0.0) { n = -n; }
      let shine = pow(max(dot(reflect(normalize(p - F.camPos), n), normalize(vec3f(-0.3, 0.8, -0.5))), 0.0), 6.0); ramp = select(ringRamp(far * 0.34), WHITE, shine > 0.6); emit = 0.10 + 0.8 * step(edge, 0.05) + 1.6 * shine + 0.25 * max(n.y, 0.0); size = 0.22;
    }
    // When time comes back it is torn apart, and gone in a moment.
    p += (out * 1.5 + (r.zwx - 0.5) * 0.5) * late * 66.0; let ql = length(p); if (ql > 92.0) { p *= 92.0 / ql; }
    size *= 1.0 - smoothstep(0.7, 2.6, bt); if (size < 0.01) { none(slotI); return; }
  } else if (w < 149.9) { none(slotI); return; }
  // The end: color runs out of the core like water and flies back to the walls it came from.
  if (w >= 149.9) {
    let d0 = (w - 150.05 - r.x * r.x * 1.25); if (d0 < 0.0 || w > 152.4) { none(slotI); return; }
    let s = d0 * 1.5; let ring = floor(r.y * 9.0); let a = (ring + 0.35 * (r.z - 0.5)) / 9.0 * TAU + 0.35;
    // Nine colored streams leave the core, one per hue, and arc outward past us.
    let dir = normalize(vec3f(cos(a), sin(a) * 0.8 - 0.15, -0.42));
    var q = dir * (5.0 + 46.0 * s) + vec3f(0.0, -7.0 * s * s, 0.0) + curl(dir * 3.0 + s * 1.3) * (0.4 + 3.4 * s) + (r.wzx - 0.5) * (1.6 + 5.0 * s);
    let hm = smoothstep(0.75, 1.55, s + r.w * 0.2); q = mix(q, home, hm * hm);
    p = q; ramp = select(ringRamp(ring), tex.ramp, hm > 0.9); emit = mix(1.3 * exp(-s * 0.7), tex.emit, hm); size = 0.34; n = -normalize(home);
  }

  var v = p - F.camPos;
  if (A.paF.w > 0.5) { // visible through the hole? then that is where it is drawn
    let q = nearPoint(p); let d = q - F.camPos; let h = holeHit(F.camPos, normalize(d));
    if (h > 0.0 && h < length(d) && dot(q - A.pa.xyz, A.paF.xyz) > 0.0) { shown = q; v = d; }
  }
  let z = dot(v, F.camFwd);
  if (z < 0.6) { none(slotI); return; }
  let ndc = vec2f(dot(v, F.camRight) / F.tanX, dot(v, F.camUp) / F.tanY) / z;
  if (any(abs(ndc) > vec2f(1.05))) { none(slotI); return; }
  var l = Lit(F.ambient * alb, 0.0, 255u);
  coreLight(p, n, &l, alb * 1.2);
  let rim = max(dot(n, normalize(vec3f(0.0, 0.5, 1.0))), 0.0); litAdd(&l, rim * A.misc.w * 0.35 * alb, COLD, 0.5);
  litAdd(&l, alb * 0.10 * A.misc.z, SODIUM, 0.2);
  if ((F.flags & STRIP_LIGHT) != 0u) { l = Lit(alb * 0.34, 0.0, 255u); }
  let lum = clamp((l.lum + emit) * 512.0, 1.0, 4095.0);
  let near = select(smoothstep(3.0, select(26.0, 9.0, bt > 0.0 && w < 141.0), z), smoothstep(select(26.0, 58.0, w < 108.0), select(60.0, 92.0, w < 108.0), z + select(14.0, 26.0, w < 108.0) * length(ndc * vec2f(1.0, 0.7))), (w > 104.8 && w < 108.0) || (w > 115.0 && w < 119.1)); // never between us and the ship
  if (size * near < 0.02) { none(slotI); return; } // gone, not a two-pixel speck
  let sz = clamp(size * grow * near * 512.0, 0.0, 4095.0);
  let tint = select(ramp, l.tintRamp & 15u, !own && litWeight(l) * l.lum > (l.lum + emit) * (0.35 + 0.4 * r.y));
  sparks[slotI] = Spark(select(p, shown, shown.x < 1e8), tint | (u32(select(0.0, 1.0, emit > 0.2)) << 4u) | (u32(lum) << 8u) | (u32(sz) << 20u));
}
