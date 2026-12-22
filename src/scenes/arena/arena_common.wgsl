// Shared by every arena shader: parameters, the wall's panel layout, the core's color field, light.
//#include "gbuffer"

struct Arena {
  core: vec4f,    // radius, brightness, grey 0..1, unused
  crack: vec4f,   // crack length 0..1, crack width 0..1, reactor shell present 0/1, reactor eye open 0..1
  look: vec4f,    // where the reactor eye looks (xyz), liquid amount
  wall: vec4f,    // world bar, peel start bar, eyes in the rock 0..1, how hard the lens hunts 0..1
  misc: vec4f,    // song bar, hue phase, wall lamp level, backdrop light
  fold: array<vec4f, 3>, // mirror planes: normal, distance (>150 = off)
  pa: vec4f, paF: vec4f, paR: vec4f,   // portal entrance: position + radius, forward + active, right
  pb: vec4f, pbF: vec4f, pbR: vec4f,   // portal exit
  tune: vec4f,    // aperture radius (screen, <0 off), haze, god rays, exit door open 0..1
  storm: vec4f,   // mine behind the exit 0/1, number of effects, how much color is being drawn into the cannon 0..1, texel tier step
  boom: vec4f,    // the great burst of bar 134: center xyz, start bar
  boomK: vec4f,   // core light on surfaces, its color strength, wall darkness, unused
  extra: vec4f,   // death 0..1, drain 0..1, swarm mode, flat 0/1
  muzzle: vec4f,  // the cannon's mouth, start bar of the charge
  splash: vec4f,  // where the plasma of bar 119 bursts on the wall, bar
  flash: vec4f,   // the brightest shot right now: position, brightness (0 = none)
  flashK: vec4f,  // its ramp, how pure its color is
  body: array<vec4f, 24>, // twelve capsules standing in for the warship: end + radius, end + radius
}
// `A` is declared by arena_bind1.wgsl or arena_bind2.wgsl, depending on which group is free.

const GRID = 8.0;
const WALL_R = 97.0;

fn hash1u(n: u32) -> f32 { // mirrors math.ts hash()
  var v = n * 747796405u + 2891336453u;
  v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return f32((v >> 22u) ^ v) / 4294967296.0;
}
fn hashS(n: u32) -> f32 { return hash1u(n) * 2.0 - 1.0; }

struct CellUV { id: u32, st: vec2f, uv: vec2f, face: u32 }
fn cubeUV(d: vec3f) -> CellUV {
  let a = abs(d); var f = 0u; var q = vec2f(0.0);
  if (a.x >= a.y && a.x >= a.z) { f = select(1u, 0u, d.x > 0.0); q = vec2f(d.z, d.y) / a.x; }
  else if (a.y >= a.z) { f = select(3u, 2u, d.y > 0.0); q = vec2f(d.x, d.z) / a.y; }
  else { f = select(5u, 4u, d.z > 0.0); q = vec2f(d.x, d.y) / a.z; }
  let w = atan(q) * (4.0 / PI);
  let g = clamp((w * 0.5 + 0.5) * GRID, vec2f(0.0), vec2f(GRID - 0.0001));
  let i = vec2u(g);
  return CellUV(f * 64u + i.y * 8u + i.x, fract(g), w, f);
}
fn faceDir(f: u32, w: vec2f) -> vec3f {
  let q = tan(w * (PI / 4.0));
  switch f {
    case 0u: { return normalize(vec3f(1.0, q.y, q.x)); }
    case 1u: { return normalize(vec3f(-1.0, q.y, q.x)); }
    case 2u: { return normalize(vec3f(q.x, 1.0, q.y)); }
    case 3u: { return normalize(vec3f(q.x, -1.0, q.y)); }
    case 4u: { return normalize(vec3f(q.x, q.y, 1.0)); }
    default: { return normalize(vec3f(q.x, q.y, -1.0)); }
  }
}
struct CellPlane { n: vec3f, r: f32 }
fn cellPlane(id: u32) -> CellPlane {
  let f = id / 64u;
  let c = (vec2f(f32(id % 8u), f32((id / 8u) % 8u)) + 0.5) / GRID * 2.0 - 1.0;
  let d = faceDir(f, c);
  let n = normalize(d + vec3f(hashS(id * 7u), hashS(id * 7u + 1u), hashS(id * 7u + 2u)) * 0.11);
  return CellPlane(n, WALL_R + hashS(id * 7u + 3u) * 2.6);
}
fn wallPoint(id: u32, st: vec2f) -> vec3f {
  let c = (vec2f(f32(id % 8u), f32((id / 8u) % 8u)) + st) / GRID * 2.0 - 1.0;
  let d = faceDir(id / 64u, c); let p = cellPlane(id);
  return d * (p.r / dot(d, p.n));
}

// What a panel is made of. 64 x 64 texels, each about 30 cm: big enough to read from across the room.
struct Texel { albedo: f32, ramp: u32, emit: f32, tint: u32 }
fn cellKind(id: u32) -> u32 { // 0 rock, 1 strata, 2 steel, 3 tech, 4 light, 5 vent, 6 door, 7 rust
  let h = hash1u(id * 13u + 77u);
  if (h < 0.30) { return 0u; } if (h < 0.42) { return 1u; } if (h < 0.62) { return 2u; }
  if (h < 0.72) { return 3u; } if (h < 0.80) { return 4u; } if (h < 0.87) { return 5u; } if (h < 0.93) { return 6u; }
  return 7u;
}
fn wallTexel(id: u32, t: vec2u) -> Texel {
  let kind = cellKind(id); let p = vec2f(t);
  let n1 = hash21(p + f32(id) * 3.1); let e = min(min(p.x, p.y), min(63.0 - p.x, 63.0 - p.y));
  var a = 0.5; var ramp = ROCK; var emit = 0.0; var tint = SODIUM;
  let big = noise3(vec3f(p * 0.11, f32(id) * 7.7)); let mid = noise3(vec3f(p * 0.29, f32(id) * 3.3 + 9.0));
  switch kind {
    case 0u, 1u: {
      // Angular rock: a few flat tones with cracks, like a hand-drawn tile.
      let f = floor((big * 0.65 + mid * 0.35) * 6.0) / 6.0;
      a = 0.26 + 0.55 * f + (n1 - 0.5) * 0.09;
      if (kind == 1u) { a *= 0.75 + 0.35 * step(0.5, fract((p.y + big * 14.0) / 11.0)); ramp = SLATE; }
      if (abs(big - 0.5) < 0.018) { a *= 0.35; }
      let v = abs(noise3(vec3f(p * 0.07, f32(id) * 1.9)) - 0.5);
      if (v < 0.022 && hash1u(id * 5u) > 0.45) { ramp = VEIN_A + u32(hash1u(id * 3u) * 3.0); a = 0.75; emit = 0.10; }
    }
    case 2u, 7u: {
      let q = fract(p / vec2f(32.0, 16.0)) * vec2f(32.0, 16.0);
      a = 0.5 + 0.14 * hash21(floor(p / vec2f(32.0, 16.0)) + f32(id)) + (n1 - 0.5) * 0.05;
      if (q.y < 1.0 || q.x < 1.0) { a *= 0.45; } else if (q.y < 2.0 || q.x < 2.0) { a *= 1.35; }
      if (distance(fract(p / 8.0) * 8.0, vec2f(4.0, 4.0)) < 1.0 && (q.y < 7.0 || q.y > 11.0)) { a *= 1.4; }
      a *= 1.0 - 0.35 * smoothstep(0.52, 0.72, mid) ; ramp = select(STEEL, RUST, kind == 7u || mid > 0.66);
    }
    case 3u: {
      ramp = SLATE; a = 0.32; let c = floor(p / 8.0); let q = p - c * 8.0; let h = hash21(c + f32(id) * 1.7);
      if (q.x < 1.0 || q.y < 1.0) { a = 0.14; } else if (h > 0.55 && q.y > 2.0 && q.y < 5.0 && q.x > 1.0 && q.x < 7.0) {
        ramp = select(PHOSPHOR, COLD, h > 0.8); a = 0.6;
        emit = step(0.4, hash21(c * 1.3 + floor(A.misc.x * 2.0 + h * 4.0))) * 0.8 * step(0.3, n1);
      }
    }
    case 4u: {
      ramp = STEEL; a = 0.45 - 0.2 * step(e, 2.0);
      let q = abs(p - vec2f(31.5, 31.5));
      if (q.x < 25.0 && q.y < 5.0) { emit = 1.7 * A.misc.z; ramp = select(SODIUM, COLD, hash1u(id * 11u) > 0.72); a = 1.0; if (q.y > 3.5) { emit *= 0.5; } if (fract(p.x / 8.0) < 0.12) { emit *= 0.35; } }
      else if (q.x < 28.0 && q.y < 8.0) { a = 0.22; }
    }
    case 5u: { ramp = STEEL; a = select(0.55, 0.12, fract(p.y / 6.0) < 0.5); if (e < 5.0) { a = 0.5; } }
    default: {
      ramp = STEEL; a = 0.5 + (n1 - 0.5) * 0.05; if (e < 7.0) { ramp = HAZARD; a = select(0.65, 0.10, fract((p.x + p.y) / 12.0) < 0.5); ramp = select(HAZARD, SLATE, fract((p.x + p.y) / 12.0) < 0.5); }
      if (abs(p.x - 31.5) < 1.0) { a = 0.1; } let q = abs(p - vec2f(31.5)); if (max(q.x * 0.7, q.y) < 9.0) { a = 0.72; ramp = TRIM; } if (max(q.x * 0.7, q.y) < 6.0) { a = 0.3; ramp = STEEL; }
    }
  }
  if (e < 1.0) { a *= 0.55; } else if (e < 2.0 && (p.y < 3.0 || p.x < 3.0)) { a *= 1.3; }
  return Texel(clamp(a, 0.03, 1.0), ramp, emit, tint);
}

// Peel clock shared by the wall (which shows the hole) and the swarm (which draws the texel).
fn peelDelay(cell: u32, tx: vec2u) -> f32 {
  // Tears start in the middle of a panel and run outward along a ragged front.
  let c = f32(tx.x) - 31.5; let r = f32(tx.y) - 31.5;
  let ragged = noise3(vec3f(vec2f(tx) * 0.16, f32(cell) * 2.3));
  return hash1u(cell * 31u + 3u) * 1.15 + (max(abs(c), abs(r)) / 32.0) * 0.28 + ragged * 0.30 + hash21(vec2f(tx) + f32(cell)) * 0.03;
}

// ---- The core: the raw color of the world -------------------------------------------------------
fn ringRamp(h: f32) -> u32 {
  var r = array<u32, 9>(VEIN_A, TRIM, SODIUM, HAZARD, ACID, PHOSPHOR, VEIN_B, COLD, VEIN_C);
  return r[u32(floor(fract(h / 9.0) * 9.0)) % 9u];
}
fn coreField(d: vec3f) -> vec2f { // hue 0..9 around the ring, brightness 0..1
  var q = d; let t = A.misc.y;
  q += 0.42 * sin(q.yzx * 2.1 + vec3f(t * 0.9, t * 0.7, -t * 0.8));
  q += 0.25 * sin(q.zxy * 3.7 + vec3f(-t * 1.1, t * 0.6, t * 0.9));
  let h = q.y * 2.9 + 1.4 * sin(q.x * 1.7 + t * 0.5) + 0.8 * q.z + t * 1.2;
  let b = 0.5 + 0.5 * sin(q.y * 9.0 + q.x * 3.0 + t * 1.6);
  return vec2f(h, b);
}

fn coreLight(p: vec3f, n: vec3f, l: ptr<function, Lit>, albedo: f32) {
  let r = length(p); let d = p / max(r, 0.01);
  let f = coreField(d * 0.8); // softened by distance
  let a = A.core.y * A.boomK.x * 1500.0 / (600.0 + r * r) * max(dot(n, -d), 0.0) * albedo;
  // Neighboring hues meet in a scatter of texels, not on a hard line.
  let j = hash31(floor(p * 3.3)) - 0.5;
  litAdd(l, a, ringRamp(f.x + j * 0.9), (1.0 - A.core.z) * A.boomK.y);
}
fn arenaLit(p: vec3f, n: vec3f, v: vec3f, albedo: f32, gloss: f32) -> Lit {
  var l = lightMesh(p, n, v, albedo, gloss);
  coreLight(p, n, &l, albedo);
  return l;
}

// The brightest shot in the room, with the warship's shadow. Added to walls only.
fn shotLight(p: vec3f, n: vec3f, l: ptr<function, Lit>, albedo: f32) {
  if (A.flash.w <= 0.0 || (F.flags & STRIP_LIGHT) != 0u) { return; }
  let e = A.flash.xyz - p; let d2 = dot(e, e); let d = sqrt(d2); let nl = dot(n, e) / d; if (nl <= 0.0) { return; }
  let power = min(A.flash.w / (300.0 + d2), 5.0) * nl * albedo; if (power < 0.004) { return; }
  let r = e / d;
  for (var i = 0u; i < 12u; i++) {
    let a = A.body[i * 2u]; let b = A.body[i * 2u + 1u]; if (a.w <= 0.0) { continue; }
    // Nearest points of the ray to the lamp and of the capsule's axis.
    let u = b.xyz - a.xyz; let w0 = p - a.xyz; let uu = dot(u, u); let ur = dot(u, r); let rw = dot(r, w0); let uw = dot(u, w0); let den = uu - ur * ur;
    var h = saturate(select((uw - ur * rw) / den, 0.0, den < 1e-3)); let s = clamp(h * ur - rw, 0.0, d); h = saturate((uw + s * ur) / uu);
    let g = p + r * s - a.xyz - u * h; let rad = mix(a.w, b.w, h); if (dot(g, g) < rad * rad && s < d - rad * 1.02) { return; }
  }
  litAdd(l, power, u32(A.flashK.x), A.flashK.y);
}

// ---- Space folding and portals ------------------------------------------------------------------
fn foldSpace(p0: vec3f) -> vec3f {
  var p = p0;
  for (var i = 0; i < 3; i++) { let d = dot(p, A.fold[i].xyz) - A.fold[i].w; if (d > 0.0) { p -= 2.0 * d * A.fold[i].xyz; } }
  return p;
}

// Where eyes open in the wall: direction and size (one giant, where the plasma hits, and many small ones), then
// turn, color and pupil. Placed by a search over every camera position from 120 to 127, so that no two on
// screen share a size, a height and a turn: they never read as a pair.
const EYE_COUNT = 24u;
const EYES = array<vec4f, 24>(
    vec4f(0.020, -0.301, -0.953, 0.38),
    vec4f(-0.013, -0.966, 0.258, 0.18),
    vec4f(0.795, -0.174, 0.581, 0.165),
    vec4f(0.910, -0.392, -0.137, 0.15),
    vec4f(-0.725, -0.685, -0.080, 0.135),
    vec4f(0.744, -0.581, 0.331, 0.125),
    vec4f(0.319, -0.939, -0.129, 0.115),
    vec4f(0.799, 0.510, 0.320, 0.105),
    vec4f(0.698, -0.355, -0.622, 0.1),
    vec4f(0.478, -0.826, 0.297, 0.095),
    vec4f(0.645, -0.620, -0.447, 0.09),
    vec4f(0.505, 0.557, 0.659, 0.085),
    vec4f(0.485, -0.661, 0.573, 0.08),
    vec4f(-0.459, -0.889, 0.001, 0.075),
    vec4f(-0.869, -0.139, 0.475, 0.075),
    vec4f(-0.586, 0.000, -0.810, 0.07),
    vec4f(0.591, -0.775, -0.226, 0.07),
    vec4f(-0.305, 0.682, 0.665, 0.065),
    vec4f(0.351, -0.446, 0.823, 0.065),
    vec4f(0.970, 0.125, -0.208, 0.06),
    vec4f(-0.164, 0.925, -0.344, 0.06),
    vec4f(0.601, -0.006, -0.799, 0.055),
    vec4f(-0.439, 0.196, -0.877, 0.055),
    vec4f(-0.612, -0.287, -0.737, 0.05));
const EYE_KIND = array<vec3f, 24>(
    vec3f(1.13, 0.0, 0.0), vec3f(5.82, 5.0, 1.0), vec3f(3.96, 1.0, 3.0), vec3f(5.68, 4.0, 2.0), vec3f(3.97, 2.0, 3.0), vec3f(5.02, 3.0, 1.0), vec3f(3.17, 6.0, 3.0), vec3f(5.70, 2.0, 1.0), vec3f(0.08, 5.0, 1.0), vec3f(1.58, 2.0, 2.0), vec3f(0.47, 1.0, 3.0), vec3f(1.42, 6.0, 2.0), vec3f(5.70, 4.0, 0.0), vec3f(2.76, 3.0, 2.0), vec3f(2.07, 1.0, 1.0), vec3f(5.78, 4.0, 1.0), vec3f(1.09, 3.0, 1.0), vec3f(1.49, 5.0, 3.0), vec3f(2.13, 6.0, 1.0), vec3f(1.17, 6.0, 3.0), vec3f(0.66, 3.0, 2.0), vec3f(0.38, 2.0, 2.0), vec3f(4.46, 6.0, 3.0), vec3f(3.45, 5.0, 2.0));
const EYE_HUE = array<u32, 7>(SODIUM, ACID, COLD, TRIM, VEIN_B, PHOSPHOR, VEIN_C);

// ---- Portal: the hole `pa` in this wall looks out of `pb` across the room ----
fn holeHit(ro: vec3f, rd: vec3f) -> f32 { // distance to the open hole along a ray, or -1
  if (A.paF.w < 0.5) { return -1.0; }
  let den = dot(rd, A.paF.xyz); if (den <= 0.0) { return -1.0; }
  let q = dot(A.pa.xyz - ro, A.paF.xyz) / den; if (q <= 0.0) { return -1.0; }
  return select(-1.0, q, distance(ro + rd * q, A.pa.xyz) < A.pa.w);
}
fn farDir(v: vec3f) -> vec3f { // a direction seen in the hole, as it is in the room beyond
  return A.pbR.xyz * dot(v, A.paR.xyz) + cross(A.pbF.xyz, A.pbR.xyz) * dot(v, cross(A.paF.xyz, A.paR.xyz)) + A.pbF.xyz * dot(v, A.paF.xyz);
}
fn farPoint(p: vec3f) -> vec3f { return A.pb.xyz + farDir(p - A.pa.xyz); }
fn nearPoint(p: vec3f) -> vec3f { // the other way: where something beyond appears from here
  let v = p - A.pb.xyz;
  return A.pa.xyz + A.paR.xyz * dot(v, A.pbR.xyz) + cross(A.paF.xyz, A.paR.xyz) * dot(v, cross(A.pbF.xyz, A.pbR.xyz)) + A.paF.xyz * dot(v, A.pbF.xyz);
}
