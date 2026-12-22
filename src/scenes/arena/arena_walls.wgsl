// The chamber: skewed panels, liquid, eyes in the rock, the marks of every shot, portals, and the core or reactor sphere.
// One full-screen pass that writes real depth, so plates and texels sort against it.
//#include "arena_bind1"
@group(1) @binding(2) var<storage, read> marks: array<vec4f>;    // two per stain: where + radius; bar, ramp, kind. Then the beam's burned line
@group(1) @binding(3) var<storage, read> markCells: array<u32>;  // twelve per panel, 0 ends the list
const BURN_AT = 1024u; const BURN_N = 48u;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

// ---- Eyes in the wall --------------------------------------------------------------------------------
// The room was built around them. Six armored shutters cover each one and slide apart along a seam.
struct EyeHit { q: vec2f, h: f32, i: u32, edge: f32, slab: f32, part: u32 } // place on the eye, height in meters, which one, distance to the gap's edge, distance to the housing's edge, which shutter
fn eyeOpen(i: u32, part: u32) -> f32 {
  let e = EYES[i]; let far = acos(clamp(dot(normalize(e.xyz), normalize(EYES[0].xyz)), -1.0, 1.0)); // they open outward from the splash
  let own = 0.10 * hash1u(i * 6u + part); // every shutter starts in its own time
  let up = smoothstep(0.0, 0.16, A.misc.x - 120.05 - far * 0.42 - own); let shut = 1.0 - smoothstep(126.9, 127.12, A.misc.x + 0.1 * hash1u(i) - own * 0.6);
  let bl = fract(A.misc.x * 0.37 + hash1u(i * 7u + 3u)) - own * 0.2; let blink = 1.0 - smoothstep(0.0, 0.02, bl) * (1.0 - smoothstep(0.03, 0.07, bl)) * select(1.0, 0.0, i == 0u && A.misc.x < 124.0);
  return up * shut * blink;
}
fn eyeNear(w: vec3f) -> u32 {
  var best = 1e9; var bi = 0u;
  for (var i = 0u; i < EYE_COUNT; i++) { let e = EYES[i]; let d = (1.0 - dot(w, e.xyz)) / (e.w * e.w); if (d < best) { best = d; bi = i; } }
  return bi;
}
fn wallEye(w: vec3f) -> EyeHit {
  let i = eyeNear(w); let f = normalize(EYES[i].xyz); let size = EYES[i].w; let turn = EYE_KIND[i].x;
  let r = normalize(cross(vec3f(0.0, 1.0, 0.0), f)); let u = cross(f, r); let c = cos(turn); let s = sin(turn);
  let at = vec2f(dot(w, r), dot(w, u)) / max(dot(w, f), 0.2) / size; let q = vec2f(c * at.x + s * at.y, c * at.y - s * at.x);
  let slab = max(max(abs(q.x) - 1.26, abs(q.y) - 1.12), (abs(q.x + 0.1) + abs(q.y)) * 0.75 - 1.36);
  if (slab > 0.0) { return EyeHit(q, 0.0, i, 9.0, slab, 0u); }
  let x = q.x + select(-0.10, 0.14, q.y > 0.0); let col = clamp(floor(x / 0.8 + 1.5), 0.0, 2.0); let part = u32(col) + select(0u, 3u, q.y > 0.0);
  let gap = eyeOpen(i, part) * (select(0.46, 0.80, col == 1.0) - 0.14 * hash1u(i * 11u + part)); // the middle pair travels farthest
  let edge = max(abs(q.y) - gap, abs(q.x) + 0.4 * abs(q.y) - 1.04);
  let ball = 0.60 * sqrt(max(1.25 - dot(q, q), 0.0)) - 0.42;
  let joint = 0.4 - abs(x - (col - 1.0) * 0.8); // to the next shutter in the row
  let plate = (0.17 + 0.05 * hash1u(i * 13u + part)) * smoothstep(0.0, -0.05, slab) - 0.07 * smoothstep(0.035, 0.015, abs(joint));
  return EyeHit(q, mix(plate, ball, smoothstep(0.0, -0.03, edge)) * size * 62.0 * smoothstep(0.0, 0.25, A.wall.z), i, edge, slab, part);
}
fn eyeTexel(e: EyeHit, tx: ptr<function, Texel>) {
  let size = EYES[e.i].w; let kind = EYE_KIND[e.i]; let q = select((floor(e.q * size * 330.0) + 0.5) / (size * 330.0), e.q, e.i == 0u); // small eyes are made of the wall's own texels
  if (e.edge > 0.0) { // shutters: bare steel, a painted lip, and light in the seam
    let n = hash1u(e.i * 17u + e.part); (*tx).ramp = select(STEEL, SLATE, n > 0.62); (*tx).albedo = 0.34 + 0.20 * n; (*tx).emit = 0.0;
    let grain = hash21(floor(q * max(size * 150.0, 7.0))); (*tx).albedo *= 0.86 + 0.22 * grain;
    if (abs(e.q.y) > 0.92 && fract(e.q.x * 2.5) < 0.10) { (*tx).albedo = 0.10; } // bolts
    if (e.edge < 0.13) { let stripe = fract((q.x + q.y) * 3.2) < 0.5; (*tx).ramp = select(SLATE, HAZARD, stripe); (*tx).albedo = select(0.12, 0.62, stripe); }
    if (e.edge < 0.022) { (*tx).ramp = EYE_HUE[u32(kind.y)]; (*tx).emit = 0.9; }
    return;
  }
  let f = normalize(EYES[e.i].xyz); let r = normalize(cross(vec3f(0.0, 1.0, 0.0), f)); let u = cross(f, r); let to = normalize(F.shipPos - f * 92.0);
  let c = cos(kind.x); let s = sin(kind.x); let g2 = vec2f(dot(to, r), dot(to, u)) * 0.5; let look = vec2f(c * g2.x + s * g2.y, c * g2.y - s * g2.x);
  let d = q - look; let a = length(d); let ang = atan2(d.y, d.x); let g = floor(q * 44.0) / 44.0; let n = noise3(vec3f(g * 5.0, f32(e.i)));
  let iris = EYE_HUE[u32(kind.y)];
  (*tx).ramp = FLESH; (*tx).albedo = 0.85; (*tx).emit = 0.16;
  if (e.i == 0u && abs(n - 0.5) < 0.035 && a > 0.55) { (*tx).ramp = VEIN_A; (*tx).emit = 0.3; (*tx).albedo = 0.5; } // veins
  let R = select(0.62, 0.46, e.i == 0u);
  if (a < R) {
    let fib = 0.5 + 0.5 * step(0.42, noise3(vec3f(cos(ang) * 8.0, sin(ang) * 8.0, a * 5.0 + f32(e.i)))); let ring = 1.0 - abs(a / R - 0.65) / 0.37;
    (*tx).ramp = iris; (*tx).albedo = 0.5; (*tx).emit = select((0.25 + 0.9 * ring) * fib, 0.06, a > 0.91 * R);
    // A slit, a hole, a bar, three points.
    var pupil = length(d / vec2f(0.10, 0.30)); let p = u32(kind.z);
    if (p == 1u) { pupil = a / 0.21; } else if (p == 2u) { pupil = max(abs(d.x) / 0.36, abs(d.y) / 0.11); }
    else if (p == 3u) { pupil = min(min(length(d - vec2f(0.0, 0.2)), length(d - vec2f(0.19, -0.12))), length(d + vec2f(0.19, 0.12))) / 0.11; }
    if (pupil < 1.0) { (*tx).albedo = 0.02; (*tx).emit = 0.0; }
  }
  if (distance(q, look + vec2f(-0.17, 0.19)) < 0.06) { (*tx).ramp = WHITE; (*tx).emit = 1.8; }
  (*tx).emit *= smoothstep(0.0, -0.06, e.edge); (*tx).albedo *= mix(0.35, 1.0, smoothstep(0.0, -0.10, e.edge)); // the shutters shade it
}
// From 120 the liquid runs off the wall, outward from the splash, and leaves the panels bare.
fn liquidAt(w: vec3f) -> f32 {
  if (A.misc.x < 120.0) { return A.look.w; }
  let far = acos(clamp(dot(w, normalize(EYES[0].xyz)), -1.0, 1.0)); return A.look.w * smoothstep(0.0, 0.22, far + 0.10 * sin(w.x * 23.0 + 5.0 * w.y) - (A.misc.x - 119.98) * 2.4);
}

// ---- Marks of the fight -------------------------------------------------------------------------------
fn stained(cell: u32, ti: vec2u, q: vec3f, tx: ptr<function, Texel>) {
  let h = hash21(vec2f(ti) + f32(cell) * 1.7); let ragged = noise3(vec3f(vec2f(ti) * 0.21, f32(cell)));
  for (var k = 0u; k < 12u; k++) {
    let m = markCells[cell * 12u + k]; if (m == 0u) { return; }
    let p = marks[m * 2u - 2u]; let c = marks[m * 2u - 1u]; let age = A.wall.x - c.x; if (age < 0.0 || age > 9.0) { continue; }
    let grow = smoothstep(-0.02, select(0.10, 0.45, c.z > 1.5), age); let R = p.w * grow * (0.62 + 0.62 * ragged); let d = distance(q, p.xyz); if (d > R) { continue; }
    if (h < smoothstep(5.0, 9.0, age)) { continue; } // the wall's own texels come back
    let x = d / R; let ramp = u32(c.y);
    if (c.z > 1.5) { (*tx).ramp = ringRamp(d * 0.55 - age * 1.5 + 3.0 * ragged); (*tx).albedo = 0.7; (*tx).emit = (0.45 + 0.8 * exp(-age * 2.0)) * (1.0 - 0.6 * x) + 0.1; }
    else if (c.z > 0.5) { // scorched, with a cooling rim in the missile's color
      (*tx).albedo *= mix(0.22, 0.7, x * x); (*tx).ramp = select(SLATE, ramp, x > 0.72); (*tx).emit = select(0.8 * exp(-age * 3.0), 0.55 * exp(-age * 0.8), x > 0.72) * step(0.35, h); }
    else { (*tx).ramp = ramp; (*tx).albedo = 0.62; (*tx).emit = (0.12 + 1.3 * exp(-age * 5.0)) * (1.0 - 0.5 * x); }
  }
}
fn burned(q: vec3f, tx: ptr<function, Texel>) { // the beam's line: molten, then a dark scar
  let now = A.wall.x; if (now < marks[BURN_AT].w || now > 128.4) { return; }
  var best = 1e9; var when = 0.0;
  for (var i = 0u; i + 1u < BURN_N; i++) {
    let a = marks[BURN_AT + i]; if (a.w > now) { break; } let b = marks[BURN_AT + i + 1u]; let e = b.xyz - a.xyz; if (dot(e, e) > 900.0) { continue; }
    let h = saturate(dot(q - a.xyz, e) / max(dot(e, e), 1e-4)); let d = distance(q, a.xyz + e * h); if (d < best) { best = d; when = mix(a.w, b.w, h); }
  }
  let w = 1.5 + 0.7 * noise3(q * 0.8); if (best > w * 1.7 || when > now) { return; }
  let heat = exp(-(now - when) * 0.75);
  if (best > w) { (*tx).albedo *= 0.35; (*tx).emit *= 0.3; return; }
  let k = heat * (1.15 - 0.6 * best / w) + 0.12 * noise3(q * 1.7 + now); (*tx).ramp = select(select(select(RUST, TRIM, k > 0.28), SODIUM, k > 0.55), WHITE, k > 0.98); (*tx).albedo = 0.2; (*tx).emit = 0.12 + 2.1 * k * k;
}
fn liquidWave(w: vec3f) -> f32 {
  let t = F.world; // pours upward: the pattern slides toward +y
  let a = atan2(w.z, w.x);
  let col = sin(a * 9.0 + sin(w.y * 4.0 + t) * 0.8);
  let v = sin(w.y * 15.0 - t * 5.2 + col * 1.6 + sin(a * 5.0) * 2.0);
  let s = sin(a * 23.0 + sin(w.y * 7.0 - t * 3.0) * 1.5);
  return v * 1.5 + col * 1.4 + s * 0.6;
}

struct Surf { d: f32, mat: u32, id: u32, st: vec2f }
fn wallDist(p0: vec3f) -> f32 {
  let p = foldSpace(p0); let r = length(p);
  if (r < 62.0) { return 74.0 - r; }
  let w = p / r; let c = cubeUV(w); let pl = cellPlane(c.id);
  var h = pl.r / dot(w, pl.n);
  let e = min(min(c.st.x, c.st.y), min(1.0 - c.st.x, 1.0 - c.st.y)) * 18.0; // meters to the panel edge
  let liq = liquidAt(w);
  if (liq < 0.99) {
    h += (1.0 - liq) * (1.6 * (1.0 - smoothstep(0.25, 0.75, e)) - 0.5 * hash1u(c.id * 17u + 1u) * step(1.0, e));
    let k = cellKind(c.id);
    if (k >= 4u && k != 7u) { let q = abs(c.st - 0.5); h -= (1.0 - liq) * 0.7 * step(max(q.x, q.y * 2.4), 0.40); }
  }
  if (A.wall.z > 0.01) { h -= wallEye(w).h; }
  if (liq > 0.01) { h -= liq * (liquidWave(w) + 1.0); }
  // The tunnel out.
  var room = (h - r) * 0.86;
  if (p.z > 0.0) {
    let q = abs(p.xy) - vec2f(4.0, 3.5); let hole = max(q.x, q.y);
    if (p.z > 80.0) { room = min(room, max(max(95.6 - p.z, hole - 1.3), -hole)); } // a square collar around the mouth
    if (p.z > 60.0) { // the room and the tunnel are one open space
      let rib = select(0.0, 0.35, fract((p.z - 99.0) / 6.0) < 0.16 && p.z > 100.0);
      room = max(room, min(-hole - rib, 300.0 - p.z) * 0.9);
    }
  }
  return room;
}
fn wallNormal(p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy * wallDist(p + k.xyy * e) + k.yyx * wallDist(p + k.yyx * e) + k.yxy * wallDist(p + k.yxy * e) + k.xxx * wallDist(p + k.xxx * e));
}

// ---- Core and reactor -----------------------------------------------------------------------------
fn sphereHit(ro: vec3f, rd: vec3f, r: f32) -> f32 {
  let b = dot(ro, rd); let c = dot(ro, ro) - r * r; let h = b * b - c;
  if (h < 0.0) { return -1.0; } let t = -b - sqrt(h); return select(-1.0, t, t > 0.0);
}
fn coreShape(p: vec3f) -> f32 {
  let r = length(p); let d = p / max(r, 0.01); let t = A.misc.y;
  let n = sin(d.x * 4.0 + t * 1.3) * sin(d.y * 4.6 - t * 1.1) * sin(d.z * 4.2 + t * 0.9) + 0.4 * sin(d.x * 9.0 - t * 2.1) * sin(d.y * 8.0 + t * 1.7);
  return r - A.core.x * (1.0 + 0.10 * n);
}

struct Hit { t: f32, n: vec3f, lum: f32, glow: f32, ramp: u32, tint: u32, w: f32, id: f32, flags: u32 }

fn shadeCore(p: vec3f, n: vec3f, v: vec3f, h: ptr<function, Hit>) {
  let d = normalize(p); let f = coreField(d); let fr = fract(f.x);
  (*h).ramp = ringRamp(f.x); (*h).tint = ringRamp(f.x + 1.0);
  (*h).w = smoothstep(0.25, 0.95, fr);
  let nv = max(dot(n, v), 0.0);
  // Bright in the middle, a dark seam between bands, a hot rim: reads as a solid ball of light.
  let seam = 0.72 + 0.28 * smoothstep(0.0, 0.12, abs(fr - 0.5) + 0.02);
  var lum = (0.42 + 0.95 * pow(nv, 0.8) + 0.5 * f.y * nv) * seam + pow(1.0 - nv, 4.0) * 0.9;
  lum *= A.core.y;
  if (A.core.z > 0.0) {
    let drained = step(1.0 - A.core.z, 0.55 + 0.45 * d.y + 0.12 * sin(d.x * 14.0 + d.z * 11.0)); // empties from the top
    if (drained > 0.5) { (*h).ramp = STEEL; (*h).w = 0.0; lum = 0.10 + 0.22 * nv; }
  }
  (*h).lum = lum; (*h).glow = lum * 0.34;
}

fn crackLine(d: vec3f) -> vec2f { // x: distance from the crack center line (radians), y: how far around from the impact 0..1
  let a = atan2(d.x, -d.z); let zig = 0.10 * sin(a * 7.0) + 0.05 * sin(a * 17.0 + 1.0) + 0.03 * sin(a * 31.0);
  return vec2f(asin(clamp(d.y, -1.0, 1.0)) - zig * (0.35 + abs(a) / PI), abs(a) / PI);
}
fn reactor(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) -> bool {
  let R = 6.0; let t = sphereHit(ro, rd, R); if (t < 0.0) { return false; }
  let p = ro + rd * t; let n = p / R; (*h).t = t; (*h).n = n; (*h).id = 1.0; (*h).flags = FLAG_NOEDGE;
  if (A.crack.x > 0.0) {
    let c = crackLine(n); let run = step(c.y, A.crack.x);
    let lens = pow(saturate(1.0 - c.y * 2.6), 0.7);
    let half = (0.012 + A.crack.y * (0.03 + 0.40 * lens)) * run;
    if (abs(c.x) < half) { // looking inside
      let ti = sphereHit(ro, rd, 5.1);
      (*h).ramp = SLATE; (*h).lum = 0.0; (*h).glow = 0.0; (*h).w = 0.0; (*h).n = -n;
      if (ti > 0.0 && A.crack.w > 0.0) {
        let q = normalize(ro + rd * ti); let a = acos(clamp(dot(q, A.look.xyz), -1.0, 1.0));
        let ang = atan2(q.y - A.look.y, q.x - A.look.x);
        (*h).t = ti;
        if (a < 0.13) { (*h).lum = 0.0; let g = distance(q, A.look.xyz + vec3f(-0.05, 0.06, 0.0)); if (g < 0.035) { (*h).lum = 2.0; (*h).ramp = WHITE; } }
        else if (a < 0.42) {
          let spoke = 0.6 + 0.4 * step(0.4, fract(ang * 14.0 / TAU + 0.3 * sin(a * 30.0)));
          (*h).ramp = select(SODIUM, TRIM, a > 0.33); (*h).lum = (1.5 - 2.2 * abs(a - 0.24)) * spoke * A.crack.w; (*h).glow = (*h).lum * 0.3;
        } else { (*h).ramp = WHITE; (*h).lum = 0.42 * A.crack.w * (1.0 - smoothstep(0.42, 1.0, a)) + 0.05; if (abs(sin(ang * 9.0 + a * 6.0)) < 0.05) { (*h).ramp = VEIN_A; } }
      }
      return true;
    }
    shadeCore(p, n, -rd, h);
    if (abs(c.x) < half + 0.03 && run > 0.5) { (*h).lum *= 2.0; (*h).ramp = WHITE; (*h).w = 0.0; } // broken edge catches light
    return true;
  }
  shadeCore(p, n, -rd, h);
  return true;
}
fn core(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) -> bool {
  let R = A.core.x * 1.2; if (R < 0.05) { return false; }
  let b = dot(ro, rd); let c = dot(ro, ro) - R * R; let q = b * b - c; if (q < 0.0) { return false; }
  var t = max(-b - sqrt(q), 0.0); let far = -b + sqrt(q); if (far < 0.0) { return false; }
  for (var i = 0; i < 20; i++) {
    let p = ro + rd * t; let d = coreShape(p);
    if (d < 0.02) {
      let e = 0.08; let k = vec2f(1.0, -1.0);
      let n = normalize(k.xyy * coreShape(p + k.xyy * e) + k.yyx * coreShape(p + k.yyx * e) + k.yxy * coreShape(p + k.yxy * e) + k.xxx * coreShape(p + k.xxx * e));
      (*h).t = t; (*h).n = n; (*h).id = 1.0; (*h).flags = FLAG_NOEDGE; shadeCore(p, n, -rd, h); return true;
    }
    t += d * 0.8; if (t > far) { break; }
  }
  return false;
}

struct FOut { @builtin(frag_depth) depth: f32, @location(0) lum: vec4f, @location(1) idx: vec4u, @location(2) nrm: vec4f }
@fragment fn fs(@builtin(position) pos: vec4f) -> FOut {
  let ray = viewRay(pos.xy); let k = length(ray); var rd = ray / k; var ro = F.camPos;
  var h = Hit(1e4, vec3f(0.0), 0.0, 0.0, SLATE, SLATE, 0.0, 0.0, 0u);
  var o: FOut;

  // March to the wall, stepping through a portal if one is in the way.
  var base = 0.0; var t = 0.05; var hitWall = false; var usedPortal = false; var rim = 0.0;
  var tp = -1.0;
  if (A.paF.w > 0.5) {
    let den = dot(rd, A.paF.xyz); let q = dot(A.pa.xyz - ro, A.paF.xyz) / den;
    if (q > 0.0 && den > 0.0) { let e = distance(ro + rd * q, A.pa.xyz); if (e < A.pa.w) { tp = q; } else if (e < A.pa.w * 1.16) { rim = q; } }
  }
  if (tp > 0.0) {
    let e = ro + rd * tp - A.pa.xyz; let aU = cross(A.paF.xyz, A.paR.xyz); let bU = cross(A.pbF.xyz, A.pbR.xyz);
    let l = vec3f(dot(e, A.paR.xyz), dot(e, aU), 0.0); let v = vec3f(dot(rd, A.paR.xyz), dot(rd, aU), dot(rd, A.paF.xyz));
    ro = A.pb.xyz + A.pbR.xyz * l.x + bU * l.y; rd = A.pbR.xyz * v.x + bU * v.y + A.pbF.xyz * v.z;
    base = tp; t = 7.0; usedPortal = true;
  }
  var p = ro;
  for (var i = 0; i < 90; i++) {
    p = ro + rd * t; let d = wallDist(p);
    if (d < 0.03 + t * 0.0006) { hitWall = true; break; }
    t += max(d, 0.04); if (t > 420.0) { break; }
  }
  hitWall = hitWall || t < 420.0; // out of steps while grazing a fold: call it the wall
  let view = -rd;
  if (hitWall) {
    h.t = t; let n = wallNormal(p, 0.12 + t * 0.001); h.n = n;
    let q = foldSpace(p); let r = length(q); let w = q / r; let c = cubeUV(w);
    h.id = (f32(c.id % 200u) + 5.0) / 255.0;
    let inTunnel = q.z > 97.5 && max(abs(q.x) - 4.0, abs(q.y) - 3.5) < 0.25 && r > 98.0;
    var tx: Texel; var gloss = 0.15;
    var ti = vec2u(clamp(c.st * 64.0, vec2f(0.0), vec2f(63.0)));
    let liq = liquidAt(w);
    if ((F.flags & (STRIP_TEX | GRAPHIC)) != 0u) { tx = Texel(0.45, array<u32, 4>(ROCK, SLATE, STEEL, RUST)[c.id % 4u], 0.0, 0u); }
    else { tx = wallTexel(c.id, ti); }
    // Texels that have left for the swarm leave a hole: dark ribs, and the glow of what was behind.
    let slot = slots[c.id];
    if (slot >= 0 && A.extra.z > 0.5 && A.wall.x > A.wall.y + peelDelay(c.id, ti)) {
      // Bare rock with a few struts: what the mine was hung on.
      let rough = noise3(vec3f(vec2f(ti / 2u) * 0.21, f32(c.id) * 5.1)); tx = Texel(0.05 + 0.16 * floor(rough * 5.0) / 5.0, SLATE, 0.0, 0u);
      let hs = hash1u(c.id * 23u); let q = select(vec2f(ti), vec2f(ti.yx), hs > 0.5); let sl = q.x + floor(q.y * (hs - 0.4)) - 20.0;
      if (hs > 0.35 && sl >= 0.0 && sl < 4.0) { tx.albedo = select(0.42, 0.2, sl > 2.5); tx.ramp = RUST; }
      if (hash21(vec2f(ti / 4u) + f32(c.id)) > 0.996) { tx.emit = 0.3; tx.ramp = COLD; }
    }
    if (liq > 0.0) {
      let wv = liquidWave(w); let flow = fract(wv * 0.16 + w.y * 1.5 - F.world * 0.35);
      if (hash21(floor(c.st * 40.0) + f32(c.id)) < liq * 1.2) {
        tx.ramp = FLESH; tx.albedo = 0.25 + 0.5 * floor(flow * 5.0) / 5.0; gloss = 0.95; tx.emit = 0.0;
      }
    }
    stained(c.id, ti, q, &tx);
    burned(q, &tx);
    if (A.wall.z > 0.0) {
      let e = wallEye(w);
      if (e.slab < 0.0) { eyeTexel(e, &tx); gloss = select(0.35, 0.9, e.edge < 0.0); h.id = select(200.0 + f32((e.part * 7u + e.i * 5u) % 40u), 241.0, e.edge < 0.0) / 255.0; }
    }
    var l = arenaLit(q, n, view, tx.albedo, gloss);
    l.lum *= A.boomK.z; l.tintLum *= A.boomK.z; // the room steps back so the warship stands out
    shotLight(q, n, &l, tx.albedo * min(1.0, A.boomK.z * 2.0));
    // Light fixtures wash their own panel.
    let ck = cellKind(c.id);
    if (ck == 4u && liq < 0.5) {
      let f = (c.st - 0.5) * vec2f(16.0, 18.0); let fx = max(abs(f.x) - 6.0, 0.0);
      litAdd(&l, A.misc.z * 0.55 * tx.albedo / (1.0 + fx * fx * 0.15 + f.y * f.y * 0.12), select(SODIUM, COLD, hash1u(c.id * 11u) > 0.72), 0.9);
    }
    // Bright haze behind the warship.
    let back = pow(max(w.z, 0.0), 2.0) * A.misc.w; litAdd(&l, back * tx.albedo * 0.10, COLD, 0.6);
    if (A.storm.x > 0.5 && q.z > 98.5 && max(abs(q.x) - 4.0, abs(q.y) - 3.5) < 0.5) { discard; } // the mine itself is drawn here
    if (inTunnel) { // steel sleeve: ribs every 6 m, a lamp strip on the ceiling of every other bay
      let z = q.z - 99.0; let bay = floor(z / 6.0); let side = abs(q.x) - 4.0 > abs(q.y) - 3.5; let a = select(q.x, q.y, side);
      let g = floor(vec2f(z, a) * 3.2); let seam = fract(z / 3.0) < 0.10 || abs(fract(a / 2.0 + 0.5) - 0.5) < 0.05;
      let rib = fract(z / 6.0) < 0.16; tx = Texel(select(0.42, 0.14, seam) * (0.8 + 0.4 * hash21(g + bay)), select(STEEL, HAZARD, rib && fract((z + a) * 0.9) < 0.5), 0.0, 0u);
      let zl = (floor(bay / 2.0) * 2.0 + 0.58) * 6.0; let dl = length(vec3f(q.x, q.y - 3.3, z - zl));
      l = Lit(tx.albedo * (0.05 + 2.6 / (2.0 + dl * dl) * A.tune.w), 0.0, 255u);
      litAdd(&l, tx.albedo * 5.0 / (6.0 + 0.12 * h.t * h.t) , WHITE, 0.0);
      if (!side && q.y > 0.0 && abs(q.x) < 1.0 && abs(z - zl) < 1.5) { tx.emit = 1.3 * A.tune.w; tx.ramp = SODIUM; }
      h.id = (220.0 + fract(bay * 0.5) * 8.0 + select(0.0, 2.0, side)) / 255.0;
    }
    else if (q.z > 60.0 && max(abs(q.x) - 4.0, abs(q.y) - 3.5) < 1.3) { let s = fract((q.x + q.y) * 0.5) < 0.5; tx.ramp = select(HAZARD, SLATE, s); l.lum = max(l.lum, 0.0) * select(1.0, 0.3, s) + 0.05; h.id = 0.88; }
    if ((F.flags & STRIP_LIGHT) != 0u) { l = Lit(tx.albedo * 0.07, 0.0, 255u); tx.emit *= 0.4; }
    h.lum = l.lum + tx.emit; h.glow = tx.emit; h.ramp = tx.ramp; h.tint = l.tintRamp & 15u; h.w = litWeight(l) * mix(0.85, 0.42, A.boomK.w); // rock stays rock, tinted by a scatter of lit texels
    if ((F.flags & STRIP_SURF) != 0u) { h.lum = 0.0; h.glow = 0.0; }
  }
  if (rim > 0.0 && rim < h.t) { // portal frame: a ring of blue-hot metal
    let e = (distance(F.camPos + (ray / k) * rim, A.pa.xyz) / A.pa.w - 1.0) / 0.16;
    h.t = rim; h.n = -A.paF.xyz; h.lum = 0.4 + 1.6 * (1.0 - e); h.glow = h.lum * 0.5; h.ramp = COLD; h.w = 0.0; h.id = 0.95;
  }
  // The core sits in front of everything on its ray.
  var hc = Hit(1e4, vec3f(0.0), 0.0, 0.0, SLATE, SLATE, 0.0, 0.0, 0u); var got = false;
  if (A.crack.z > 0.5) { got = reactor(ro, rd, &hc); } else { got = core(ro, rd, &hc); }
  if (got && hc.t < h.t) { h = hc; }
  if (A.extra.w > 0.5) { h.lum = 3.0; h.glow = 0.0; h.ramp = WHITE; h.w = 0.0; if (got) { h.lum = 0.0; } }
  let total = h.t + base;
  if (h.t >= 1e4) { o.depth = 0.0; o.lum = vec4f(0.0, 0.0, 0.0, 1e4); o.idx = vec4u(SLATE, 0u, FLAG_NOFOG, 0u); o.nrm = vec4f(0.5, 0.5, 0.0, 0.0); return o; }
  o.depth = deviceDepth(total / k);
  o.lum = vec4f(h.lum, h.glow, h.w, total);
  o.idx = vec4u(h.ramp, h.tint, h.flags, 0u);
  o.nrm = vec4f(octEncode(h.n), h.id, 0.0);
  return o;
}
@group(1) @binding(1) var<storage, read> slots: array<i32, 384>;
