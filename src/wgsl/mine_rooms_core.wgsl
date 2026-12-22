// Scene 4 geometry: the lamps of the twist, the windows beside it, and the hall around the pillar.
// Included by mine_core, so the geometry pass and the fog pass agree. Built by world/hall.ts.
// Scene parameters, set by scenes/geometry.ts and only read by the flagged segments:
//   F.user[0]  room we are in (-1 = none), age of the last ripple in s, its strength, haze level of the gallery
//   F.user[1]  water time, frost glint, lamp swell of the third room, ice crackle
//   F.user[2]  route positions of four light pulses on the twist's lamps; F.user[3] their strengths

const F_NEON = 1048576u; const F_GALLERY = 2097152u; const F_GATE_IN = 4194304u; const F_GATE_OUT = 8388608u; const F_HALL_DOOR = 16777216u;
fn roomOf(flags: u32) -> u32 { return (flags >> 26u) & 3u; } // 0 flooded, 1 frozen, 2 upside down

const K_NEON = 40u; const K_GAL_WALL = 41u; const K_GAL_RIM = 42u; const K_GAL_LAMP = 43u;
const K_OUTER = 44u; const K_PILLAR = 45u; const K_LOW = 46u; const K_HIGH = 47u; const K_WATER = 48u;
const K_GATE = 49u; const K_ICICLE = 50u; const K_PILASTER = 51u; const K_GUARD = 52u; const K_BOARD = 53u; const K_DUCT = 54u; const K_RLAMP = 55u;

// ---- The hall. A quarter turn is a wedge between two diagonal cuts, so every wall is one plane ----
const RING_R = 11.936621; const PILLAR_HALF = 4.0; const HALL_HALF = 19.0;
const WATER_Y = -1.45; const HALL_TOP = 6.5; const HOME_TOP = 4.8; const HOME_LOW = -4.6;
const LAMP_U = 17.8; const LAMP_Y = 2.7;
const BOARD_Y = 2.45; // center of the lit sign on the pillar

/** x: distance from the pillar's axis toward the outer wall, y: height, z: along the wall, forward positive. */
fn wedge(p: vec3f) -> vec3f { let a = p.x - RING_R; return vec3f((p.z - a) * 0.70710678, p.y, (a + p.z) * 0.70710678); }
fn wedgeDir(d: vec3f) -> vec3f { return vec3f((d.z - d.x) * 0.70710678, d.y, (d.x + d.z) * 0.70710678); }
fn unwedgeDir(d: vec3f) -> vec3f { return vec3f((d.z - d.x) * 0.70710678, d.y, (d.x + d.z) * 0.70710678); }

fn roomTop(room: u32) -> f32 { return select(HALL_TOP, HOME_TOP, room == 2u); }
fn roomLow(room: u32) -> f32 { return select(WATER_Y, HOME_LOW, room == 2u); }

/** Icicles: one square spike per cell of the ceiling, cut off by nothing but its own cell. */
fn icicles(q: vec3f, top: f32) -> f32 {
  let drop = top - q.y; if (drop > 4.2) { return drop - 3.9; }
  let c = 1.7; let id = floor(q.xz / c); let f = q.xz - (id + 0.5) * c;
  let h = hash21(id + 17.3); let h2 = hash21(id * 1.7 + 4.1);
  let edge = 0.5 * c - max(abs(f.x), abs(f.y)) + 0.12;
  let mid = (id + 0.5) * c;
  // Only where the whole cell belongs to this quarter, or the cut would slice it.
  if (h < 0.42 || abs(mid.y) + c * 0.5 > mid.x - c * 0.5 || mid.x < PILLAR_HALF + 1.0 || mid.x > HALL_HALF - 1.4) { return max(edge, 0.12); }
  let L = 0.7 + 3.0 * h2 * h2; let r0 = 0.16 + 0.12 * L;
  let g = abs(f - (vec2f(h, h2) - 0.5) * 0.4);
  let r = max(max(g.x, g.y), (g.x + g.y) * 0.72);
  return min((r - r0 * (1.0 - drop / L)) * 0.93, edge);
}

fn ringMap(si: u32, p: vec3f) -> Surf {
  let S = &segs[si]; let fl = (*S).flags; let room = roomOf(fl); let q = wedge(p);
  let d0 = p.z; let d1 = dot((*S).xp - p, (*S).xf); let t = clamp(d0 / max(d0 + d1, 0.05), 0.0, 1.0);
  let out = HALL_HALF - q.x; let top = roomTop(room); let low = roomLow(room);
  // The pillar, its corner guards and the sign box: the same in every room.
  var r = Surf(q.x - PILLAR_HALF, K_PILLAR, 1u, 0.0, t);
  let g = max(q.x - PILLAR_HALF - 0.16, PILLAR_HALF - 1.05 - abs(q.z)); if (g < r.d) { r.d = g; r.kind = K_GUARD; }
  let bs = (*S).signAt.zw + 0.16;
  let b = box3(vec3f(q.x - PILLAR_HALF, q.y - BOARD_Y, q.z), vec3f(0.42, bs.y, bs.x)); if (b < r.d) { r.d = b; r.kind = K_BOARD; }
  // Floor or water, ceiling, outer wall.
  if (q.y - low < r.d) { r.d = q.y - low; r.kind = select(K_LOW, K_WATER, room == 0u); r.wall = 0u; }
  if (top - q.y < r.d) { r.d = top - q.y; r.kind = K_HIGH; r.wall = 2u; }
  var o = out;
  if (room == 1u && out < 3.2) { o = (out - facets(1u, q.z + 40.0, clamp((q.y - low) / (top - low), 0.0, 1.0) * 0.98 + 0.01) * 2.1) * 0.84; }
  if (o < r.d) { r.d = o; r.kind = K_OUTER; r.wall = 3u; }
  if (room != 2u) {
    let bay = abs(fract(q.z / 9.5) - 0.5) * 9.5; // pilasters and roof beams share one rhythm
    let c = max(bay - 0.8, out - 0.95); if (c < r.d) { r.d = c; r.kind = K_PILASTER; r.wall = 3u; }
    let beam = max(bay - 0.45, top - q.y - 0.7); if (beam < r.d) { r.d = beam; r.kind = K_PILASTER; r.wall = 2u; }
    let pipe = length(vec2f(out - 1.5, q.y - 4.7)) - 0.42; if (pipe < r.d) { r.d = pipe; r.kind = K_DUCT; }
  } else {
    // Skirting board along the overhead floor, cornice below.
    let sk = max(out - 0.14, top - 0.75 - q.y); if (sk < r.d) { r.d = sk; r.kind = K_PILASTER; r.wall = 3u; }
    let co = max(out - 0.4 + (q.y - low) * 0.5, q.y - low - 0.7) * 0.88; if (co < r.d) { r.d = co; r.kind = K_LOW; r.wall = 3u; }
  }
  if (room == 1u) { let k = icicles(q, top); if (k < r.d) { r.d = k; r.kind = K_ICICLE; } }
  if (room != 2u) { // a lamp on every pilaster; only one per quarter is a real light, the rest are painted
    let c = (round(q.z / 9.5 - 0.5) + 0.5) * 9.5;
    let k = box3(vec3f(q.x - LAMP_U, q.y - LAMP_Y, q.z - c), vec3f(0.22, 0.36, 0.95)) - 0.02; if (k < r.d) { r.d = k; r.kind = K_RLAMP; r.wall = 0u; }
  }
  // Gates between rooms, and the wall with the opening we come in through.
  if ((fl & (F_GATE_IN | F_GATE_OUT)) != 0u) {
    var d = 1e9; var rad = 0.0;
    if ((fl & F_GATE_IN) != 0u) { d = d0; rad = RING_R - p.x; }
    if ((fl & F_GATE_OUT) != 0u && d1 < d) { d = d1; rad = RING_R - dot(p - (*S).xp, (*S).xr); }
    let hd = min(min(rad - 6.7, 21.5 - rad), min(q.y + 1.15, 4.15 - q.y));
    let k = max(d - 0.55, hd); if (k < r.d) { r.d = k; r.kind = K_GATE; }
  }
  if ((fl & F_HALL_DOOR) != 0u) {
    let k = max(d0 - 0.5, min(3.85 - abs(p.x), min(3.35 - p.y, p.y + 1.15))); // the sill keeps the water in
    if (k < r.d) { r.d = k; r.kind = K_GATE; }
  }
  return r;
}

// ---- The twist: lamps along the upper right edge ---------------------------------------------------
fn neonD(p: vec3f, t: f32, a0: vec3f, b0: vec3f, len: f32) -> f32 {
  let ax = normalize(b0 - a0); let q = p - mix(a0, b0, t); let r = q - ax * dot(q, ax);
  return box3(vec3f(r.x, r.y, 0.0), vec3f(0.17, 0.17, 1.0)) * 0.9;
}

// ---- The windows: a hole through the left wall into a second corridor that twists with ours --------
const GAL_NEAR = 0.45; const GAL_FAR = 15.0; const WIN_LOW = 1.9; const WIN_HIGH = 6.0; const WIN_END = 0.85;
struct Gal { g: f32, v: f32, h: f32 } // distance beyond the left wall, height above its foot, height of that wall
fn galPos(si: u32, p: vec3f, t: f32) -> Gal {
  let S = &segs[si];
  let foot = mix(vec3f((*S).e01.xy, 0.0), (*S).x0, t); let head = mix(vec3f((*S).e23.zw, 0.0), (*S).x3, t);
  let e = head - foot; let h = length(e); let u = e / h;
  let along = mix((*S).x0 - vec3f((*S).e01.xy, 0.0), (*S).x3 - vec3f((*S).e23.zw, 0.0), 0.5);
  let n = normalize(cross(u, along)); // points into the gallery
  let sgn = select(-1.0, 1.0, dot(n, foot) > 0.0);
  let q = p - foot; return Gal(dot(q, n) * sgn, dot(q, u), h);
}
/** Free space is the union of the corridor, the window openings and the gallery: keep the largest distance. */
fn galleryMap(si: u32, p: vec3f, t: f32, d0: f32, d1: f32, r: Surf) -> Surf {
  let k = galPos(si, p, t); if (k.g < -2.5) { return r; }
  let len = segs[si].len; let z = t * len; var o = r;
  let win = min(min(z - WIN_END, len - WIN_END - z), min(k.v - WIN_LOW, WIN_HIGH - k.v));
  let open = min(win, k.g + 0.3);
  if (open > o.d) { o = Surf(open, K_GAL_RIM, 0u, win, t); }
  let rib = max(abs(fract(z / len * 3.0) - 0.5) * len / 3.0 - 0.3, GAL_FAR - k.g - 0.9);
  let shell = min(min(k.g - GAL_NEAR, GAL_FAR - k.g), min(k.v + 3.0, k.h + 3.0 - k.v));
  let inside = min(shell, max(rib, -10.0)) * 0.76;
  if (inside > o.d) { o = Surf(inside, K_GAL_WALL, select(0u, 1u, rib < shell), 0.0, t); }
  // The rim stands proud of the wall on our side.
  if (k.g < 0.1) { let rim = max(abs(win - 0.0) - 0.16, -k.g - 0.13); if (rim < o.d) { o = Surf(rim, K_GAL_RIM, 1u, win, t); } }
  return o;
}

// ---- Haze, in closed form where possible. Amounts are final brightness ----------------------------
fn roomHaze(a: ptr<function, Lit>, si: u32, o: vec3f, rd: vec3f, t0: f32, t1: f32) {
  let S = &segs[si]; let fl = (*S).flags; if (t1 <= t0) { return; }
  let unit = 1.0 / max(F.fog * 0.34, 1e-4); let L = t1 - t0;
  if ((fl & F_GALLERY) != 0u) { // backlight for the other ship: only the stretch of ray beyond the glass
    let p0 = o + rd * t0; let p1 = o + rd * t1; let len = (*S).len;
    let g0 = galPos(si, p0, clamp(p0.z / len, 0.0, 1.0)); let g1 = galPos(si, p1, clamp(p1.z / len, 0.0, 1.0));
    let x = clamp((g1.g - GAL_NEAR) / max(g1.g - g0.g, 1e-3), 0.0, 1.0); if (g1.g <= GAL_NEAR) { return; }
    let far = smoothstep(3.0, GAL_FAR, g1.g); let v = g1.v - 2.0;
    litAdd(a, F.user[0].w * (min(L * x, 9.0) * 0.004 + far * far * (0.10 + 0.20 * exp(-v * v * 0.03))) * unit, SODIUM, 1.0);
    return;
  }
  let room = roomOf(fl); let m = o + rd * mix(t0, t1, 0.5);
  if (room == 0u) {
    litAdd(a, L * 0.0016 * unit, ACID, 1.0);
  } else if (room == 1u) { // breath hanging over the ice
    var k = 0.0;
    for (var i = 0; i < 3; i++) {
      let q = o + rd * mix(t0, t1, (f32(i) + 0.5) / 3.0); let y = q.y - WATER_Y;
      k += exp(-max(y, 0.0) * 0.55) * smoothstep(0.30, 0.75, noise3(vec3f(wedge(q).xz * 0.28 + vec2f(F.song * 0.35, f32(si)), F.song * 0.12)));
    }
    litAdd(a, L * (0.0052 + 0.030 * k / 3.0) * unit, COLD, 0.7);
  } else {
    litAdd(a, L * 0.0026 * unit, SODIUM, 1.0);
  }
}
