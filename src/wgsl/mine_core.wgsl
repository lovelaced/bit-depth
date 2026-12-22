// The mine: segments, portals, distance functions. Included by the geometry and fog passes.
// MINE_GROUP and WORLD_B are defined at link time.
//#include "gbuffer"
//#include "mine_infect_geo"

struct Seg {
  e01: vec4f, e23: vec4f,                         // entry corners: BL, BR, TR, TL (z = 0)
  x0: vec3f, next: i32, x1: vec3f, prev: i32,     // exit corners in local space
  x2: vec3f, side: i32, x3: vec3f, flags: u32,
  xr: vec3f, s0: f32, xu: vec3f, len: f32,        // exit frame
  xf: vec3f, facet: f32, xp: vec3f, seed: f32,
  pr: vec3f, doorIn: u32, pu: vec3f, doorOut: u32, // this segment's frame in its parent
  pf: vec3f, doorRampIn: u32, pp: vec3f, doorRampOut: u32,
  mats: vec4u,
  hole: vec4f,
  lampA: vec4f, lampB: vec4f,                     // position, luminance
  lampRamp: vec4u,                                // A, B, side wall, sign wall
  sign: vec4f, signAt: vec4f,                     // atlas rect in texels; along m, across 0..1, half width m, half height m
}
struct MineU {
  pulses: array<vec4f, 8>, // route position, strength, ramp offset, width
  breatheAt: f32, breathe: f32, infect: f32, melt: f32,
  liquid: f32, wet: f32, flow: f32, dry: f32,       // flow: distance the pipe color has moved
  outside: f32, hurt: f32, exitAperture: f32, veins: f32,
  look: vec4f,                                     // where the eyes look (portal plane), blink, dread
  shipS: f32, gfx: f32, startSeg: f32, white: f32, // white: the yard floods with light (escape)
  title: vec4f,                                    // free, pipe glow, crumble, fire
  toSegR: vec4f, toSegU: vec4f, toSegF: vec4f,     // camera space to the starting segment: rows, w = offset
  // Scenes 1 to 3 (see mine_infect.wgsl). All zero elsewhere.
  vein: vec4f,                                     // texels stripped off each side of a seam, resting glow, share awake, free
  eye: vec4f,                                      // pupil radius, iris radius, iris ramp, fleck ramp
  panel: vec4f,                                    // breathing panel: half length m, center and half height across the wall
  ooze: vec4f,                                     // meters the melt has run, rivers, marble, chrome (0..1)
  ooze2: vec4f,                                    // marble drift, wave height, access door light, free
  mat: array<vec4f, 24>,                           // texture layer, ramp, second ramp, gloss
  letters: array<vec4f, 2>,                        // title sign: right edge of each letter's cell, -1..1
  boot: vec4f,                                     // title sign: share of bulbs lit, letters lit (8 bits), bulbs per row, extra glow
  paint: vec4f, paintAt: vec4f,                    // number painted on the facade: atlas rect in texels; center x, y, half width, half height in m
}
@group(MINE_GROUP) @binding(0) var<storage, read> segs: array<Seg>;
@group(MINE_GROUP) @binding(1) var<storage, read> dyn: array<vec4f>; // door open 0..1, lamp level, flash, numeral glow
@group(MINE_GROUP) @binding(2) var<uniform> U: MineU;

const F_FRAME_IN = 1u; const F_FRAME_OUT = 2u; const F_CAP_IN = 4u; const F_CAP_OUT = 8u;
const F_PIPES = 16u; const F_CABLES = 32u; const F_YARD = 64u; const F_ROUTE = 128u;
const F_RING = 256u; const F_LAMP_A = 512u; const F_LAMP_B = 1024u; const F_BEAMS = 2048u;
const F_FACADE = 4096u; const F_LAMPBOX = 8192u;

const K_WALL = 0u; const K_FRAME = 1u; const K_DOOR = 2u; const K_PIPE = 3u; const K_GLASS = 4u;
const K_LAMP = 5u; const K_CABLE = 6u; const K_BEAM = 7u; const K_CAP = 8u; const K_COLLAR = 9u;

//#include "mine_escape"

struct Surf { d: f32, kind: u32, wall: u32, w: f32, t: f32 }

fn wallD(p: vec3f, Ea: vec3f, Eb: vec3f, Xa: vec3f, Xb: vec3f, t: f32) -> vec2f {
  let Ca = mix(Ea, Xa, t); let Cb = mix(Eb, Xb, t);
  let e = Cb - Ca; let w = clamp(dot(p - Ca, e) / dot(e, e), 0.0, 1.0);
  let n = normalize(cross(mix(Xa - Ea, Xb - Eb, w), e));
  return vec2f(dot(p - Ca, n), w);
}
fn facetH(wall: u32, iu: f32, iv: f32, seed: f32) -> f32 {
  if (iv <= 0.0 || iv >= 4.0) { return 0.0; }
  return hash31(vec3f(iu, iv + f32(wall) * 7.0, 3.0));
}
fn facets(wall: u32, along: f32, w: f32) -> f32 { // triangulated bumps: flat planes, hard creases
  let u = along / 2.9; let v = w * 4.0;
  let iu = floor(u); let iv = floor(v); let f = vec2f(u - iu, v - iv);
  let a = facetH(wall, iu, iv, 0.0); let b = facetH(wall, iu + 1.0, iv, 0.0);
  let c = facetH(wall, iu, iv + 1.0, 0.0); let d = facetH(wall, iu + 1.0, iv + 1.0, 0.0);
  if (((i32(iu) + i32(iv)) & 1) == 0) {
    if (f.x + f.y < 1.0) { return a + f.x * (b - a) + f.y * (c - a); }
    return d + (1.0 - f.x) * (c - d) + (1.0 - f.y) * (b - d);
  }
  if (f.x > f.y) { return a + f.x * (b - a) + f.y * (d - b); }
  return a + f.y * (c - a) + f.x * (d - c);
}
fn box3(p: vec3f, h: vec3f) -> f32 { let q = abs(p) - h; return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0); }
fn quadPoint(a: vec3f, b: vec3f, c: vec3f, d: vec3f, u: f32, v: f32) -> vec3f { return mix(mix(a, b, u), mix(d, c, u), v); }

fn doorD(style: u32, q: vec2f, along: f32, open: f32) -> f32 { // q: portal plane, along: distance from the plane
  let slab = abs(along) - 0.2;
  if (style == 1u || style == 5u) { // 5: color-keyed access door
    let tooth = abs(fract(q.y * 0.35 + 0.25) - 0.5) * 0.9 - 0.22;
    return max(slab, (open * 4.6 - abs(q.x + tooth * sign(1.0 - open))) * 0.85);
  }
  if (style == 4u) { return max(slab, U.exitAperture - length(q)); }
  // Iris: six blades that swing as they open.
  let r = length(q); let blade = abs(fract((atan2(q.y, q.x) + open * 1.4) / TAU * 6.0) - 0.5);
  return max(slab, (open * 3.6 - 0.05 + blade * 0.45 * (1.0 - open) * step(0.02, open) - r) * 0.8);
}

//#include "mine_rooms_core"
fn map(si: u32, p: vec3f) -> Surf {
  let S = &segs[si];
  let fl = (*S).flags;
  if ((fl & F_RING) != 0u) { return ringMap(si, p); } // scene 4: the pillar hall
  let d0 = p.z; let d1 = dot((*S).xp - p, (*S).xf);
  let t = clamp(d0 / max(d0 + d1, 0.05), 0.0, 1.0);
  let E0 = vec3f((*S).e01.xy, 0.0); let E1 = vec3f((*S).e01.zw, 0.0);
  let E2 = vec3f((*S).e23.xy, 0.0); let E3 = vec3f((*S).e23.zw, 0.0);
  let X0 = (*S).x0; let X1 = (*S).x1; let X2 = (*S).x2; let X3 = (*S).x3;
  var w0 = wallD(p, E0, E1, X0, X1, t); var w1 = wallD(p, E1, E2, X1, X2, t);
  var w2 = wallD(p, E2, E3, X2, X3, t); var w3 = wallD(p, E3, E0, X3, X0, t);
  let len = (*S).len;
  let raw = vec4f(w0.x, w1.x, w2.x, w3.x);
  let s = (*S).s0 + t * len;

  // A side passage cuts an opening in one wall.
  var collar = 1e9;
  if ((*S).side >= 0) {
    let sw = (*S).lampRamp.z; let h = (*S).hole;
    var w = w0; if (sw == 1u) { w = w1; } else if (sw == 2u) { w = w2; } else if (sw == 3u) { w = w3; }
    let width = select(length(E2 - E1), length(E1 - E0), sw == 0u || sw == 2u);
    let hd = max(abs(t - (h.x + h.y) * 0.5) * len - (h.y - h.x) * 0.5 * len, abs(w.y - (h.z + h.w) * 0.5) * width - (h.w - h.z) * 0.5 * width);
    collar = max(abs(hd - 0.12) - 0.28, w.x - 0.26);
    let cut = max(w.x, -hd);
    if (sw == 0u) { w0.x = cut; } else if (sw == 1u) { w1.x = cut; } else if (sw == 2u) { w2.x = cut; } else { w3.x = cut; }
  }
  var r = Surf(w0.x, K_WALL, 0u, w0.y, t);
  if (w1.x < r.d) { r = Surf(w1.x, K_WALL, 1u, w1.y, t); }
  if (w2.x < r.d) { r = Surf(w2.x, K_WALL, 2u, w2.y, t); }
  if (w3.x < r.d) { r = Surf(w3.x, K_WALL, 3u, w3.y, t); }

  let facet = (*S).facet;
  let rocky = (*S).mats[r.wall] <= 2u || (*S).mats[r.wall] == 15u || (*S).mats[r.wall] == 16u || (*S).mats[r.wall] == 18u;
  if (facet > 0.0 && r.d < facet + 0.6 && rocky) { r.d = (r.d - facets(r.wall, s, r.w) * facet) * 0.86; }
  if (U.title.z > 0.0 && r.d < 2.0 && (fl & F_YARD) == 0u && U.shipS - s < 76.0 && U.shipS - s > -14.0) {
    r.d = crumbleD(r.d, crumbleAt(r.wall, s, r.w, 8.0));
  }
  if (U.liquid > 0.0 && r.d < 2.0) { // waves use the perimeter so they join at corners
    let c = (f32(r.wall) + r.w) * TAU / 4.0; let T = F.world;
    let wv = sin(s * 0.9 - T * 5.0 + sin(c * 2.0 + T) * 1.4) * 0.5 + sin(s * 0.43 + c * 3.0 + T * 2.3) * 0.35 + sin(s * 2.3 - T * 7.0 + c * 5.0) * 0.12;
    r.d = (r.d - (wv + 0.7) * (0.42 + U.ooze2.y) * U.liquid) * mix(1.0, 0.72, U.liquid);
  }
  if (U.breathe > 0.0 && r.wall == 3u && r.d < 1.0) {
    r.d = (r.d - U.breathe * panelSwell(s, r.w)) * 0.92;
  }
  let shellD = min(raw.x, min(raw.y, min(raw.z, raw.w)));
  if (collar < r.d) { r.d = collar; r.kind = K_COLLAR; }

  // Structural rings at portals, with chamfered corners.
  if ((fl & (F_FRAME_IN | F_FRAME_OUT)) != 0u) {
    let ch = min(min(raw.x + raw.y, raw.y + raw.z), min(raw.z + raw.w, raw.w + raw.x)) * 0.7071 - 1.15;
    let ring = min(shellD - 0.36, ch);
    if ((fl & F_FRAME_IN) != 0u) { let k = max(d0 - 0.34, ring); if (k < r.d) { r.d = k; r.kind = K_FRAME; } }
    if ((fl & F_FRAME_OUT) != 0u) { let k = max(d1 - 0.34, ring); if (k < r.d) { r.d = k; r.kind = K_FRAME; } }
  }
  if ((fl & F_FACADE) != 0u) {
    let q = p - (*S).xp; let e = vec2f(dot(q, (*S).xr), dot(q, (*S).xu)); let h = (*S).hole;
    let hd = max(max(h.x - e.x, e.x - h.y), max(h.z - e.y, e.y - h.w));
    let k = max(d1, -hd); if (k < r.d) { r.d = k; r.kind = K_CAP; r.wall = 4u; }
    let rim = max(abs(hd - 0.35) - 0.35, d1 - 0.5); if (rim < r.d) { r.d = rim; r.kind = K_COLLAR; }
  }
  if ((fl & F_CAP_OUT) != 0u && d1 < r.d) { r.d = d1; r.kind = K_CAP; }
  if ((fl & F_CAP_IN) != 0u && d0 < r.d) { r.d = d0; r.kind = K_CAP; }

  if ((fl & F_PIPES) != 0u) {
    let A = quadPoint(E0, E1, E2, E3, 0.085, 0.83); let B = quadPoint(X0, X1, X2, X3, 0.085, 0.83);
    let ax = normalize(B - A); let q = p - mix(A, B, t); let rr = length(q - ax * dot(q, ax));
    let joint = min(min(d0, d1), abs(d0 - len * 0.5));
    let g = rr - 0.27; let j = max(rr - 0.37, joint - 0.13);
    if (g < r.d) { r.d = g; r.kind = K_GLASS; }
    if (j < r.d) { r.d = j; r.kind = K_FRAME; }
    let A2 = quadPoint(E0, E1, E2, E3, 0.93, 0.13); let B2 = quadPoint(X0, X1, X2, X3, 0.93, 0.13);
    let ax2 = normalize(B2 - A2); let q2 = p - mix(A2, B2, t); let r2 = length(q2 - ax2 * dot(q2, ax2));
    let k = min(r2 - 0.17, max(r2 - 0.25, joint - 0.1));
    if (k < r.d) { r.d = k; r.kind = K_PIPE; }
  }
  if ((fl & F_CABLES) != 0u) {
    let sag = sin(t * PI) * 0.09;
    let A = quadPoint(E0, E1, E2, E3, 0.70, 0.965 - sag); let B = quadPoint(X0, X1, X2, X3, 0.70, 0.965 - sag);
    let ax = normalize(B - A); let q = p - mix(A, B, t); let k = length(q - ax * dot(q, ax)) - 0.055;
    if (k < r.d) { r.d = k * 0.8; r.kind = K_CABLE; }
  }
  if ((fl & F_BEAMS) != 0u) {
    let u = abs(d0 - len * 0.5);
    let k = max(max(u - 0.24, raw.z - 0.62), -max(raw.z - 0.44, 0.09 - u));
    if (k < r.d) { r.d = k; r.kind = K_BEAM; }
  }
  if ((fl & F_LAMPBOX) != 0u) { let k = box3(p - (*S).lampA.xyz, vec3f(0.62, 0.10, 0.20)) - 0.02; if (k < r.d) { r.d = k; r.kind = K_LAMP; r.wall = 0u; } }
  if ((fl & F_LAMP_B) != 0u) { let k = box3(p - (*S).lampB.xyz, vec3f(0.12, 0.42, 0.26)) - 0.02; if (k < r.d) { r.d = k; r.kind = K_LAMP; r.wall = 1u; } }

  // Do not let a long step jump over a door that is still out of range.
  if ((*S).doorOut != 0u && d1 >= 3.0) { r.d = min(r.d, d1 - 1.0); }
  if ((*S).doorIn != 0u && d0 >= 3.0) { r.d = min(r.d, d0 - 1.0); }
  // Eyes bulge up to 2.3 m out of their doors, so rays have to slow down sooner.
  if ((*S).doorOut == 3u && d1 >= 3.0) { r.d = min(r.d, d1 - 2.5); }
  if ((*S).doorIn == 3u && d0 >= 3.0) { r.d = min(r.d, d0 - 2.5); }
  if ((*S).doorOut != 0u && d1 < 3.0) {
    let q = p - (*S).xp;
    let e = vec2f(dot(q, (*S).xr), dot(q, (*S).xu)); var k = doorD((*S).doorOut, e, d1, dyn[si].x);
    var part = r.w; if ((*S).doorOut == 3u) { let y = eyeD(e, d1, dyn[si].x, length(X3 - X0) / 7.0); k = y.x; part = y.y; }
    if ((fl & F_FACADE) != 0u) { let h = (*S).hole; k = max(k, max(max(h.x - e.x, e.x - h.y), max(h.z - e.y, e.y - h.w))); }
    if (k < r.d) { r.d = k; r.kind = K_DOOR; r.wall = 1u; r.w = part; }
  }
  if ((*S).doorIn != 0u && d0 < 3.0 && (*S).prev >= 0) {
    var k = doorD((*S).doorIn, p.xy, d0, dyn[u32((*S).prev)].x);
    var part = r.w; if ((*S).doorIn == 3u) { let y = eyeD(p.xy, d0, dyn[u32((*S).prev)].x, length(E3 - E0) / 7.0); k = y.x; part = y.y; }
    if (k < r.d) { r.d = k; r.kind = K_DOOR; r.wall = 0u; r.w = part; }
  }
  if ((fl & F_NEON) != 0u) { // scene 4: lamps along one edge of the twist, then the windows
    let k = neonD(p, t, quadPoint(E0, E1, E2, E3, 0.965, 0.96), quadPoint(X0, X1, X2, X3, 0.965, 0.96), len);
    if (k < r.d) { r.d = k; r.kind = K_NEON; }
    if ((fl & F_GALLERY) != 0u) { r = galleryMap(si, p, t, d0, d1, r); }
  }
  return r;
}

struct Hit {
  ok: bool, seg: u32, p: vec3f, rd: vec3f, T: f32, M: mat3x3f, s: Surf, steps: f32,
}
struct Walk { seg: u32, p: vec3f, rd: vec3f, M: mat3x3f }

/** Move a point through any portal plane it has crossed. Returns true if it moved. */
fn cross_portal(w: ptr<function, Walk>) -> bool {
  let S = &segs[(*w).seg];
  if ((*w).p.z < 0.0 && (*S).prev >= 0 && ((*S).flags & F_CAP_IN) == 0u) {
    let Q = mat3x3f((*S).pr, (*S).pu, (*S).pf);
    (*w).p = Q * (*w).p + (*S).pp; (*w).rd = Q * (*w).rd; (*w).M = (*w).M * transpose(Q);
    (*w).seg = u32((*S).prev); return true;
  }
  let q = (*w).p - (*S).xp;
  if (dot(q, (*S).xf) > 0.0 && (*S).next >= 0 && ((*S).flags & F_CAP_OUT) == 0u) {
    let Q = mat3x3f((*S).xr, (*S).xu, (*S).xf);
    (*w).p = q * Q; (*w).rd = (*w).rd * Q; (*w).M = (*w).M * Q;
    (*w).seg = u32((*S).next); return true;
  }
  if ((*S).side >= 0) {
    let C = &segs[u32((*S).side)]; let k = (*w).p - (*C).pp;
    if (dot(k, (*C).pf) > 0.0) {
      let Q = mat3x3f((*C).pr, (*C).pu, (*C).pf); let l = k * Q;
      if (l.x > (*C).e01.x && l.x < (*C).e01.z && l.y > (*C).e01.y && l.y < (*C).e23.y) {
        (*w).p = l; (*w).rd = (*w).rd * Q; (*w).M = (*w).M * Q; (*w).seg = u32((*S).side); return true;
      }
    }
  }
  return false;
}
/** Distance along the ray to the nearest portal plane ahead. */
fn to_portal(w: ptr<function, Walk>) -> f32 {
  let S = &segs[(*w).seg]; var m = 1e9;
  if ((*w).rd.z < -1e-5) { m = max((*w).p.z, 0.0) / -(*w).rd.z; }
  let k = dot((*w).rd, (*S).xf);
  if (k > 1e-5) { m = min(m, max(dot((*S).xp - (*w).p, (*S).xf), 0.0) / k); }
  if ((*S).side >= 0) {
    let C = &segs[u32((*S).side)]; let v = dot((*w).rd, (*C).pf);
    let g = dot((*C).pp - (*w).p, (*C).pf);
    if (v > 1e-5 && g > -0.001) { m = min(m, max(g, 0.0) / v); }
  }
  return m;
}

fn identity3() -> mat3x3f { return mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0); }

fn trace(w0: Walk, T0: f32, tmax: f32, maxSteps: i32) -> Hit {
  var w = w0; var T = T0; var s = Surf(1e9, 0u, 0u, 0.0, 0.0);
  let px = F.tanX * F.invRes.x; // half a pixel per meter
  var i = 0;
  for (; i < maxSteps; i++) {
    if (cross_portal(&w)) { continue; }
    s = map(w.seg, w.p);
    if (s.d < 0.0015 + px * T * 0.7) { return Hit(true, w.seg, w.p, w.rd, T, w.M, s, f32(i)); }
    if (T > tmax) { break; }
    let st = min(max(s.d, 0.01), to_portal(&w) + 0.002);
    w.p += w.rd * st; T += st;
  }
  // Out of steps while skimming a wall: accept the surface rather than leave a hole.
  return Hit(T < tmax, w.seg, w.p, w.rd, T, w.M, s, f32(i));
}
fn mapN(si: u32, p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy * map(si, p + k.xyy * e).d + k.yyx * map(si, p + k.yyx * e).d
                 + k.yxy * map(si, p + k.yxy * e).d + k.xxx * map(si, p + k.xxx * e).d);
}

/** Set up the walk for a camera ray. The camera may sit beyond the last portal, looking in. */
fn start(rd: vec3f, w: ptr<function, Walk>, T0: ptr<function, f32>) -> bool {
  let Q = mat3x3f(U.toSegR.xyz, U.toSegU.xyz, U.toSegF.xyz); // columns are the rows of the transform
  let o = F.camPos * Q + vec3f(U.toSegR.w, U.toSegU.w, U.toSegF.w); let d = rd * Q;
  (*w) = Walk(u32(U.startSeg), o, d, Q); (*T0) = 0.0;
  if (U.outside > 0.5) {
    let S = &segs[u32(U.startSeg)]; let k = dot((*S).xp - o, (*S).xf) / dot(d, (*S).xf);
    let q = o + d * k - (*S).xp; let e = vec2f(dot(q, (*S).xr), dot(q, (*S).xu));
    if (k < 0.0 || abs(e.x) > 4.3 || abs(e.y) > 3.8) { return false; }
    (*w).p = o + d * (k + 0.004); (*T0) = k + 0.004;
  }
  return true;
}
