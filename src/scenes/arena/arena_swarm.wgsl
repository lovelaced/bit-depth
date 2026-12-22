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
fn mouthPos(i: u32) -> vec3f { let k = f32(i % 14u) + 0.5; let y = 1.0 - 2.0 * k / 14.0; let a = k * 2.399963; let s = sqrt(1.0 - y * y); return normalize(vec3f(cos(a) * s, y * 0.92 - 0.18, sin(a) * s)) * 84.0; }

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
  var ramp = tex.ramp; var alb = tex.albedo; var emit = tex.emit; var size = 0.30;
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
  for (var k = 0u; k < 3u; k++) {
    let sw = w - (124.0 + f32(k)); if (sw < -0.2 || sw > 1.35 || i % 4u == 3u || skin) { continue; }
    let mi = mouthPos(uhash(i * 3u + k) % 14u); let d = -normalize(mi - F.shipPos * 0.55);
    let life = sw - r.x * 0.55; let inn = smoothstep(-0.2, 0.0, sw); let out = 1.0 - smoothstep(0.75, 1.3, sw);
    let run = max(life, 0.0) * 120.0; let cone = (r.yzw - 0.5) * (3.5 + run * 0.32);
    var q = mi + d * run + cone + curl((mi + d * run + cone) * 0.045 + w) * run * 0.07;
    let ql = length(q); if (ql > 90.0) { q *= 90.0 / ql; }
    p = mix(p, q, inn * out * step(0.0, life + 0.2)); if (life > 0.0) { emit = max(emit, 0.55 * out * exp(-life * 1.3)); ramp = select(ACID, ramp, life > 0.35 + r.z * 0.4); size = mix(size, 0.34, out); }
  }
  // Geometry phase: the frozen explosion takes nearly half of them.
  let bt = (w - A.boom.w) * 1.5; // seconds since the blast, world time
  if (bt > 0.0 && r.y < 0.62 && w < 140.6) {
    let sh = normalize(vec3f(uhashf(i * 9u + 1u), uhashf(i * 9u + 2u), uhashf(i * 9u + 3u)) - 0.5 + vec3f(0.0, 0.0, -0.10));
    // Filaments: speed depends on direction, so the cloud grows arms instead of a ball.
    let arm = pow(noise3(sh * 3.1 + 5.0), 2.2) * 2.6; let sp = (16.0 + 95.0 * arm) * (0.25 + 0.75 * sqrt(r.x));
    let run = sp / 1.25 * (1.0 - exp(-bt * 1.25)); let hot = exp(-run * 0.075) ;
    let q = A.boom.xyz + sh * run + curl(sh * 2.6 + run * 0.05) * run * 0.16;
    let back = smoothstep(139.4, 140.6, w); p = mix(q, p, back);
    let c = clamp(run / 26.0, 0.0, 1.0);
    ramp = select(select(select(select(COLD, VEIN_C, c < 0.82), VEIN_A, c < 0.62), TRIM, c < 0.42), SODIUM, c < 0.24);
    if (r.z > 0.8) { ramp = tex.ramp; }
    emit = (0.35 + 1.5 * hot) * (1.0 - 0.8 * back) ; size = mix(0.40, 0.24, c); n = -sh;
  }
  // Desperation: the textures are swallowed by the core.
  let sw2 = (w - 140.0 - r.x * 0.9 - 0.4 * r.y) / 0.9;
  if (sw2 > 0.0 && w < 149.9) {
    let k = saturate(sw2); if (k >= 1.0) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
    let a = k * k * 5.0; let q = p * (1.0 - k * k); let xz = rot2(a) * q.xz; p = vec3f(xz.x, q.y, xz.y); emit = max(emit, k * 0.7); size *= 1.0 - 0.5 * k;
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

  let v = p - F.camPos; let z = dot(v, F.camFwd);
  if (z < 0.6) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
  let ndc = vec2f(dot(v, F.camRight) / F.tanX, dot(v, F.camUp) / F.tanY) / z;
  if (any(abs(ndc) > vec2f(1.05))) { sparks[slotI] = Spark(vec3f(0.0), 0u); return; }
  var l = Lit(F.ambient * alb, 0.0, 255u);
  coreLight(p, n, &l, alb * 1.2);
  let rim = max(dot(n, normalize(vec3f(0.0, 0.5, 1.0))), 0.0); litAdd(&l, rim * A.misc.w * 0.35 * alb, COLD, 0.5);
  litAdd(&l, alb * 0.10 * A.misc.z, SODIUM, 0.2);
  if ((F.flags & STRIP_LIGHT) != 0u) { l = Lit(alb * 0.34, 0.0, 255u); }
  let lum = clamp((l.lum + emit) * 512.0, 1.0, 4095.0);
  let birth = 1.0 - smoothstep(106.4, 107.4, w); let near = smoothstep(3.0 + 24.0 * birth, 26.0 + 36.0 * birth, z); // do not slap the lens
  let sz = clamp(size * grow * near * 512.0, 0.0, 4095.0);
  let tint = select(ramp, l.tintRamp & 15u, litWeight(l) * l.lum > (l.lum + emit) * (0.35 + 0.4 * r.y));
  sparks[slotI] = Spark(p, tint | (u32(select(0.0, 1.0, emit > 0.2)) << 4u) | (u32(lum) << 8u) | (u32(sz) << 20u));
}
