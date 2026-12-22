// A million wall texels. Each position is a pure function of time and the texel's number.
//#include "arena_bind1"
struct Inst { x: vec4f, y: vec4f, z: vec4f, p: vec4f }
struct Sample { p: vec4f, n: vec4f } // position on a plate, plate number; normal, unused
struct Spark { pos: vec3f, pack: u32 } // ramp 4 | tint 4 | brightness 12 | size 12
@group(1) @binding(1) var<storage, read> inst: array<Inst>;
@group(1) @binding(2) var<storage, read> samples: array<Sample>;
@group(1) @binding(3) var<storage, read> peelCells: array<u32, 256>;
@group(1) @binding(4) var<storage, read_write> sparks: array<Spark>;

fn curl(p: vec3f) -> vec3f { // divergence-free enough, cheap: cross of two smooth fields
  let a = vec3f(sin(p.y * 1.7 + p.z), sin(p.z * 1.5 + p.x * 1.1), sin(p.x * 1.6 + p.y));
  let b = vec3f(cos(p.z * 1.3 - p.y * 0.7), cos(p.x * 1.4 - p.z * 0.8), cos(p.y * 1.2 - p.x * 0.9));
  return cross(a, b);
}

// Texels keep their neighbors: a 64 x 64 panel becomes a patch of the disc or a length of cape, so the
// wall's own picture stays readable while it is worn by the Keeper.
fn orbitPos(i: u32, r: vec4f, w: f32) -> vec3f {
  let cell = i >> 12u; let q = (vec2f(f32(i & 63u), f32((i >> 6u) & 63u)) + 0.5) / 64.0; let c = cell % 16u;
  if (c < 9u) { // a thin tilted disc around the waist
    let k = (cell / 16u) * 9u + c; // 0..143: three bands of 24, two layers
    let band = f32(k % 3u); let layer = f32((k / 72u) % 2u); let sector = f32((k / 3u) % 24u);
    let R = 29.0 + band * 10.5 + q.y * 8.6 + layer * 1.1;
    let a = (sector + layer * 0.5 + q.x * 0.93) / 24.0 * TAU + w * 0.62 * pow(36.0 / R, 1.1) * TAU * 0.35;
    let p = vec3f(cos(a) * R, 0.8 * sin(a * 6.0 + w * 3.0) + layer * 1.6 + (r.w - 0.5) * 0.35, sin(a) * R);
    let yz = rot2(-0.22) * p.yz; let xy = rot2(0.10) * vec2f(p.x, yz.x);
    return vec3f(xy.x, xy.y - 10.0, yz.y);
  }
  let k = (cell / 16u) * 7u + c - 9u; // 0..111: seven streamers of sixteen lengths
  let s = f32(k % 7u); let side = (s - 3.0) / 3.0; let u = (f32(k / 7u) + q.y) / 16.0; let across = q.x - 0.5;
  let root = vec3f(side * 16.0, 13.0 + 5.0 * (1.0 - abs(side)), 7.0);
  let wave = vec3f(sin(u * 6.0 - w * 2.4 + s) * 5.0 * u, cos(u * 5.0 - w * 2.0 + s * 1.7) * 3.0 * u, cos(u * 4.0 - w * 1.6 + s * 2.0) * 5.0 * u);
  let width = across * (1.6 + 9.0 * u); let tw = u * 3.0 + s + w * 0.7;
  return root + vec3f(side * 44.0 * u + width * cos(tw), 36.0 * u - 24.0 * u * u * abs(side) + width * 0.35, 40.0 * u + width * sin(tw)) + wave;
}

@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let stride = u32(A.storm.w); let slotI = g.x + g.y * nw.x * 256u; let i = slotI * stride; // lower tiers skip texels and draw them larger
  let grow = sqrt(f32(stride));
  let cell = peelCells[(i >> 12u) & 255u]; let tx = vec2u(i & 63u, (i >> 6u) & 63u);
  let w = A.wall.x; let t0 = A.wall.y + peelDelay(cell, tx);
  if (w < t0 || w >= 152.4) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
  let r = vec4f(uhashf(i * 4u + 1u), uhashf(i * 4u + 2u), uhashf(i * 4u + 3u), uhashf(i * 4u + 4u));
  let home = wallPoint(cell, (vec2f(tx) + 0.5) / 64.0);
  let tex = wallTexel(cell, tx);
  var shown = vec3f(1e9); var ramp = tex.ramp; var alb = tex.albedo; var emit = tex.emit; var size = 0.30;
  var n = -normalize(home);

  // Leaving the wall: straight out into the room, then around it like water down a drain, until each
  // sheet settles into the disc or the cape. The middle of the room stays clear for the body.
  let skin = false; let clingN = vec3f(0.0); let tgt = orbitPos(i, r, w);
  let e = smoothstep(0.0, 1.0, saturate((w - t0) / (1.5 + 0.1 * r.y))); let e2 = e * e * (3.0 - 2.0 * e);
  let lift = home * (1.0 - 0.13 * smoothstep(0.0, 0.25, e));
  let ra = length(lift.xz); let rb = length(tgt.xz); let aa = atan2(lift.z, lift.x);
  let da = fract((atan2(tgt.z, tgt.x) - aa) / TAU) * TAU;
  let ang = aa + da * e2; let rad = mix(ra, rb, e2) + 9.0 * e * (1.0 - e);
  var p = vec3f(cos(ang) * rad, mix(lift.y, tgt.y, e2), sin(ang) * rad);
  let arch = 4.0 * e * (1.0 - e);
  p += curl(home * 0.02 + vec3f(0.0, w * 0.35, 0.0)) * 7.0 * arch;
  // Sheets that would cross in front of the camera duck under the view or climb over it.
  p.y += select(24.0, -30.0, tgt.y < 0.0) * arch * smoothstep(-15.0, -60.0, p.z);
  emit = max(emit, 0.13 * arch);
  n = normalize(mix(n, select(normalize(vec3f(r.xy - 0.5, -0.4)), clingN, dot(clingN, clingN) > 0.1), e));
  size = mix(0.30, 0.22 + 0.16 * r.z, e);

  // Texture phase: mouths in the walls breathe texel storms across the room.
  if (i % 4u == 1u) {
    for (var k = 0u; k < 3u; k++) {
      let sw = w - (124.0 + f32(k)); if (sw < -0.2 || sw > 1.35) { continue; }
      let mi = faceDirN(uhash(i * 3u + k) % FACES) * 88.0; let d = -normalize(mi - F.shipPos * 0.55);
      let life = sw - r.x * 0.6; let inn = smoothstep(-0.2, 0.0, sw); let out = 1.0 - smoothstep(0.75, 1.3, sw);
      let run = max(life, 0.0) * 105.0; let disc = sqrt(r.y); let ta = r.z * TAU + run * 0.05;
      // A ribbed plume: texels keep to rings and spokes, so the breath has a grain to it.
      let ring = (0.35 + 0.65 * floor(disc * 4.0 + 0.5) / 4.0) * (3.0 + run * 0.24);
      let sx = normalize(cross(d, vec3f(0.12, 1.0, 0.07))); let sy = cross(sx, d);
      var q = mi + d * run + (sx * cos(ta) + sy * sin(ta)) * ring + curl((mi + d * run) * 0.045 + w) * run * 0.09;
      let ql = length(q); if (ql > 90.0) { q *= 90.0 / ql; }
      let on = inn * out * step(0.0, life); p = mix(p, q, on);
      if (life > 0.0) { emit = max(emit, out * (0.05 + 0.9 * step(0.93, r.w)) * exp(-life * 1.1)); ramp = select(ACID, tex.ramp, r.z > 0.72); alb = 0.3 + 0.4 * r.w; size = mix(size, 0.30, out); }
    }
  }
  // Geometry phase: the missile bursts the painter's palette on the Keeper's arm. Seven colors of paint leave
  // as one crown-shaped splash, and time stops around it. The colors keep walking round the rim.
  let bt = (w - A.boom.w) * 1.5; // seconds since the blast, world time
  let paint = i % 8u != 7u && i % 2u == 0u;
  if (bt > 0.0 && w < 152.0 && paint) {
    let ax = normalize(vec3f(-0.10, 0.20, -1.0)); let bx = normalize(cross(vec3f(0.0, 1.0, 0.0), ax)); let by = cross(ax, bx);
    let q7 = (r.x * 7.0); let arm = floor(q7); let fa = fract(q7) - 0.5; // seven peaks
    let grow = 1.0 - exp(-bt * 6.5); let late = max(bt - 0.55, 0.0);
    let peak = 0.55 + 0.45 * pow(1.0 - abs(fa) * 2.0, 1.6) + 0.10 * hash1u(u32(arm) + 40u);
    var u = r.y * peak; // along the sheet from the shield to the rim
    let drop = r.w > 0.86; var th = (arm + 0.5 + fa * mix(1.0, 0.55, smoothstep(0.55, 1.0, u))) / 7.0 * TAU + 0.3;
    if (drop) { // beads thrown off the tips, in strings
      let bead = floor(r.y * 9.0); u = 1.0 + 0.09 * bead + 0.05 * hash1u(u32(arm * 9.0 + bead)); th = (arm + 0.5 + 0.10 * (hash1u(u32(arm * 13.0 + bead * 3.0)) - 0.5)) / 7.0 * TAU + 0.3;
    }
    let rad = (7.0 + 21.0 * pow(u, 1.7)) * grow; let hgt = (34.0 * pow(u, 0.85) - 5.0) * grow;
    let wob = 0.9 * sin(th * 21.0 + u * 9.0) * u;
    let c2 = vec2f(cos(th), sin(th)); let radial = bx * c2.x + by * c2.y;
    var q = A.boom.xyz + radial * (rad + wob) + ax * hgt;
    var sn = normalize(radial * 0.75 - ax * 0.65 + bx * 0.25 * cos(th * 21.0 + u * 9.0)); // outside of the bowl
    let thick = mix(0.5, 1.5, smoothstep(0.75, 1.0, u / peak)) * select(1.0, 0.0, drop); let face = select(-1.0, 1.0, (i & 8u) == 0u);
    q += sn * thick * face * 0.5; sn *= face;
    if (drop) {
      let br = 0.55 + 0.7 * hash1u(u32(arm * 31.0 + floor(r.y * 9.0) * 7.0)); let a1 = fract(r.w * 97.0) * TAU; let z1 = fract(r.w * 431.0) * 2.0 - 1.0;
      sn = vec3f(sqrt(1.0 - z1 * z1) * vec2f(cos(a1), sin(a1)), z1); q += sn * br;
    }
    // When time comes back the crown tears apart and is gone in a moment.
    q += (radial * 1.3 + ax * 0.9 + (r.zwx - 0.5) * 0.9) * late * 60.0;
    let ql = length(q); if (ql > 92.0) { q *= 92.0 / ql; }
    p = q; n = sn; size = 0.36 * (1.0 - smoothstep(0.7, 3.2, bt)); if (size < 0.01) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
    let hues = array<u32, 7>(VEIN_A, TRIM, SODIUM, ACID, PHOSPHOR, COLD, VEIN_C);
    // Paint mixes where two colors meet, as a ragged seam rather than a blend.
    let seam = u32(clamp(floor(q7 + (hash21(floor(vec2f(th * 26.0, u * 30.0))) - 0.5) * 0.35), 0.0, 6.99));
    ramp = hues[seam]; alb = 0.75;
    let spec = pow(max(dot(reflect(normalize(p - F.camPos), sn), normalize(vec3f(-0.3, 0.8, -0.5))), 0.0), 18.0);
    let facing = abs(dot(sn, normalize(F.camPos - p)));
    emit = 0.10 + 0.34 * facing * (0.55 + 0.45 * u) + 1.1 * spec + 0.5 * exp(-u * 7.0);
  }
  // Desperation: the textures are swallowed by the core, in a thin whirl that never hides the body.
  let sw2 = (w - 140.0 - 0.8 * r.x) / 0.7;
  if (w > 140.0 && w < 149.9) {
    if (i % 8u != 1u) { size *= 1.0 - smoothstep(140.0, 140.7, w + 0.3 * r.y); if (size < 0.02) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; } }
    else if (sw2 > 0.0) {
      let k = saturate(sw2); if (k >= 1.0) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
      let a = k * k * 6.0; let q = p * (1.0 - k * k * (3.0 - 2.0 * k)); let xz = rot2(a) * q.xz; p = vec3f(xz.x, q.y, xz.y); emit = max(emit, k * k * 0.5); size *= 1.0 - 0.7 * k;
    }
  }
  // The end: color runs out of the core like water and flies back to the walls it came from.
  if (w >= 149.9) {
    let d0 = (w - 150.05 - r.x * r.x * 1.25); if (d0 < 0.0) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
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
  if (z < 0.6) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
  let ndc = vec2f(dot(v, F.camRight) / F.tanX, dot(v, F.camUp) / F.tanY) / z;
  if (any(abs(ndc) > vec2f(1.05))) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
  var l = Lit(F.ambient * alb, 0.0, 255u);
  coreLight(p, n, &l, alb * 1.2);
  let rim = max(dot(n, normalize(vec3f(0.0, 0.5, 1.0))), 0.0); litAdd(&l, rim * A.misc.w * 0.35 * alb, COLD, 0.5);
  litAdd(&l, alb * 0.10 * A.misc.z, SODIUM, 0.2);
  if ((F.flags & STRIP_LIGHT) != 0u) { l = Lit(alb * 0.34, 0.0, 255u); }
  let lum = clamp((l.lum + emit) * 512.0, 1.0, 4095.0);
  let birth = max(1.0 - smoothstep(106.4, 107.4, w), smoothstep(126.2, 126.6, w) * (1.0 - smoothstep(127.4, 127.9, w))); let near = smoothstep(3.0 + 24.0 * birth, 26.0 + 36.0 * birth, z); // do not slap the lens
  if (size * near < 0.02) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; } // gone, not a two-pixel speck
  let sz = clamp(size * grow * near * 512.0, 0.0, 4095.0);
  let own = bt > 0.0 && paint && w < 149.9;
  let tint = select(ramp, l.tintRamp & 15u, !own && litWeight(l) * l.lum > (l.lum + emit) * (0.35 + 0.4 * r.y));
  sparks[slotI] = Spark(select(p, shown, shown.x < 1e8), tint | (u32(select(0.0, 1.0, emit > 0.2)) << 4u) | (u32(lum) << 8u) | (u32(sz) << 20u));
}
