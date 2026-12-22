// Shading for scenes 1 to 3: the title sign, thin veins, eyes, melting panels, rivers of color, liquid walls.
// Everything is drawn on the wall's own texel grid, so it stays as chunky as the textures it replaces.

// ---- The sign over the mouth --------------------------------------------------------------------
/** tone: painted tone from the atlas. x, y: -1..1 across the sign. The only colorful thing in scene 1, and gently lit. */
fn titlePaint(m: ptr<function, Mat>, tone: f32, x: f32, y: f32) {
  (*m).ramp = STEEL; (*m).ramp2 = 0u; (*m).mask = 0.0; (*m).emit = 0.0;
  if (tone > 0.995) { // bulbs: all one warm white. A few are dead, one cannot decide.
    let u = x * 0.5 + 0.5; let i = floor(u * U.boot.z - 0.4) + 50.0 * step(0.0, y); let h = hash11(i + 2.0);
    (*m).ramp = SODIUM; (*m).albedo = 0.35;
    (*m).emit = select(1.15, 0.02, h < 0.14);
    if (h > 0.95) { (*m).emit = 1.2 * step(0.35, noise3(vec3f(F.world * 9.0, i, 0.0))); }
    if (u > U.boot.x) { (*m).emit = 0.0; } // still loading
    return;
  }
  if (tone < 0.42 || abs(y) > 0.74 || abs(x) > 0.94) { return; }
  // Eight letters, eight bits: color drains out of the word from left to right.
  var k = 0u;
  for (var i = 0u; i < 7u; i++) { k += select(0u, 1u, x > U.letters[i / 4u][i % 4u]); }
  (*m).ramp = array<u32, 8>(VEIN_A, SODIUM, ACID, VEIN_B, VEIN_C, COLD, HULL, WHITE)[k];
  let on = f32((u32(U.boot.y) >> (7u - k)) & 1u);
  (*m).albedo *= mix(0.22, 0.9, on); (*m).emit = on * (0.05 + (0.15 + U.boot.w) * (*m).albedo);
}
/** The number painted across the steel beside the mouth: worn paint, so the plates show through. */
fn facadePaint(m: ptr<function, Mat>, x: f32, y: f32) {
  let q = (vec2f(x, -y) - vec2f(U.paintAt.x, -U.paintAt.y)) / max(U.paintAt.zw, vec2f(0.001)) * 0.5 + 0.5;
  if (U.paint.z <= 0.0 || any(q < vec2f(0.0)) || any(q >= vec2f(1.0))) { return; }
  let v = textureLoad(signs, vec2i(U.paint.xy + floor(q * U.paint.zw)), 0).r;
  if (v < 0.4) { return; }
  (*m).ramp = HAZARD; (*m).mask = 0.0; (*m).emit = 0.0;
  (*m).albedo = clamp(0.30 + 0.75 * (*m).albedo, 0.0, 0.85);
}

// ---- Veins ----------------------------------------------------------------------------------------
/** Strip the rims off a painted seam, so only a thin line of it carries color. The rims stay as gray crystal. */
fn thinVein(m: ptr<function, Mat>, uv: vec2f, foot: f32, s: f32, wall: f32) {
  let layer = i32(U.mat[2].x); let size = f32(textureDimensions(materials).x);
  let lod = clamp(i32(floor(log2(max(foot * size, 1.0)) + 0.25)), 0, 6); let k = f32(1 << u32(lod));
  let tx = vec2i(floor(uv * size / k)); let e = i32(round(U.vein.x / k));
  var core = (*m).mask;
  if (e > 0) { core = min(core, min(texAt(layer, tx + vec2i(0, e), lod).a, texAt(layer, tx - vec2i(0, e), lod).a)); }
  // Color wakes in stretches: most of the seam is still asleep at first.
  if (noise3(vec3f(s * 0.21, wall * 5.0, 3.0)) > U.vein.z && pulseAt(s).x < 0.06) { core = 0.0; }
  if ((*m).mask > 0.5 && core <= 0.5) { (*m).albedo *= 0.62; }
  (*m).mask = core;
}

// ---- Eyes -----------------------------------------------------------------------------------------
fn eyeShade(q0: vec2f, open: f32, k: f32, part: f32, gloss: ptr<function, f32>) -> Mat {
  let g = 13.0; let q = (floor(q0 / k * g) + 0.5) / g; // chunky, but the outline stays the geometry's own
  let gap0 = eyeLids(q.x, open); let gap = min(gap0.x - q.y, q.y - gap0.y);
  var m = Mat(0.4, FLESH, VEIN_A, 0.0, 0.0, 0.5, vec2f(0.0), floor(q * g)); (*gloss) = 0.5;
  if (part > 1.5) { // lids: the old door leaves, hazard paint still on the lip
    let d = -gap; let st = fract((q.x + select(q.y, -q.y, q.y < 0.0)) * 0.9);
    if (d < 0.10) { m.albedo = 0.75; m.ramp = VEIN_A; m.emit = 0.10; (*gloss) = 1.0; } // wet rim
    else if (d < 0.17) { m.albedo = 0.02; }
    else if (d < 0.52) { m.ramp = select(STEEL, HAZARD, st < 0.5); m.albedo = select(0.06, 0.62, st < 0.5); }
    else if (d < 0.60) { m.albedo = 0.05; }
    else {
      let c = fract((d + 0.10 * sin(q.x * 2.1 + q.y)) * 1.9); // folds that follow the lid
      m.albedo = 0.20 + 0.42 * c * c; if (c < 0.12) { m.albedo = 0.05; }
      if (hash21(floor(q * g)) > 0.94) { m.albedo *= 0.6; }
      let bolt = length(vec2f(fract(q.x * 0.55 + 0.5) - 0.5, d - 0.98) * vec2f(1.82, 1.0)); // rivets survive in the skin
      if (bolt < 0.13) { m.ramp = STEEL; m.albedo = select(0.62, 0.2, bolt > 0.085); }
    }
    return m;
  }
  if (part < 0.5) { // socket: skin stretched to the frame
    let r = length(q); let c = fract(r * 1.6 + 0.12 * sin(atan2(q.y, q.x) * 9.0));
    m.albedo = 0.12 + 0.34 * c * c; if (c < 0.14) { m.albedo = 0.03; }
    let x = (r - open * 3.75) / 0.85;
    if (open > 0.5 && x < 1.0) { // wide open, the iris is a bright ring stretched around the hole
      let f = (atan2(q.y, q.x) / TAU + 0.5) * 72.0; let h = hash11(floor(f) + 3.0);
      let tone = select(0.40 + 0.5 * h, 0.12, fract(f) < 0.16 || x > 0.86) * smoothstep(0.5, 0.8, open);
      m = Mat(tone, u32(U.eye.z), u32(U.eye.z), 0.0, tone * 0.55, 1.0, vec2f(0.0), m.texel);
    }
    return m;
  }
  (*gloss) = 1.0;
  let b = normalize(vec3f(q, sqrt(max(EYE_R * EYE_R - dot(q, q), 0.01)))); let l = eyeDir(open);
  let d = acos(clamp(dot(b, l), -1.0, 1.0)) * EYE_R;
  let t = normalize(cross(vec3f(0.0, 1.0, 0.0), l)); let u = cross(l, t); let a = atan2(dot(b, u), dot(b, t));
  let hole = open * 3.75; let pr = max(U.eye.x, hole + 0.42 * step(0.001, open)); let ir = max(U.eye.y, pr + 0.95);
  if (d < pr) { m = Mat(0.012, SLATE, SLATE, 0.0, 0.0, 1.0, vec2f(0.0), m.texel); }
  else if (d < ir) {
    let x = (d - pr) / (ir - pr); let n = 54.0; let id = floor((a / TAU + 0.5) * n); let h = hash11(id + 3.0);
    let f = fract((a / TAU + 0.5) * n);
    var tone = 0.34 + 0.42 * h + 0.14 * sin(x * 9.0 + h * 7.0);
    if (f < 0.16) { tone *= 0.45; }                       // gaps between fibers
    if (x < 0.13 + 0.06 * h) { tone = 0.92; }             // bright ruff around the pupil
    else if (x > 0.84) { tone = 0.05; }                    // dark rim
    m = Mat(tone, u32(U.eye.z), u32(U.eye.z), 0.0, tone * select(0.50, 0.0, x > 0.84), 1.0, vec2f(0.0), m.texel);
    if (x > 0.36 && x < 0.60 && h > 0.55) { m.ramp = u32(U.eye.w); }
  } else {
    // The white, with vessels that branch in from the corners.
    let shade = smoothstep(ir, ir + 0.35, d);
    m = Mat(0.55 + 0.30 * shade, WHITE, VEIN_A, 0.0, 0.05, 1.0, vec2f(0.0), m.texel);
    let far = saturate((d - ir) / 2.0); let wob = 0.22 * noise3(vec3f(d * 2.4, a * 3.0, 1.0)) + 0.10 * noise3(vec3f(d * 6.0, a * 7.0, 5.0));
    let n1 = 11.0; let v1 = abs(fract((a / TAU + wob) * n1) - 0.5); let r1 = hash11(floor((a / TAU + wob) * n1) + 9.0);
    let v2 = abs(fract((a / TAU - wob * 0.7) * 23.0 + 0.3) - 0.5); let r2 = hash11(floor((a / TAU - wob * 0.7) * 23.0 + 0.3));
    if ((v1 < 0.045 + 0.05 * far && far > 0.25 * r1) || (v2 < 0.05 && far > 0.35 + 0.5 * r2)) { m.ramp = TRIM; m.albedo = 0.42; m.emit = 0.02; }
  }
  // The light in the wet of it. It belongs to the lamp, so it does not turn with the eye.
  let cl = b.xy * EYE_R - vec2f(-0.95, 1.05); let cl2 = b.xy * EYE_R - vec2f(0.9, -0.85);
  if ((abs(cl.x) < 0.42 && abs(cl.y) < 0.30 && abs(cl.x + 0.05) > 0.05) || length(cl2) < 0.16) { m = Mat(1.0, WHITE, WHITE, 0.0, 1.3 * (1.0 - U.look.z), 1.0, vec2f(0.0), m.texel); }
  // Shadow of the upper lid.
  m.albedo *= mix(0.45, 1.0, smoothstep(0.0, 0.75, gap0.x - q.y)); m.emit *= smoothstep(-0.1, 0.5, gap0.x - q.y);
  return m;
}

// ---- Melting: the panels stay readable, stretched like taffy, and everything drifts toward us -----
fn meltUv(uv0: vec2f, wall: f32) -> vec2f {
  var uv = uv0; let v = uv.y * TAU; let T = F.world;
  // Tongues: a few broad streams run ahead of the rest. Bounded, so nothing ever shreds into noise.
  let tongue = pow(0.5 + 0.5 * sin(v * 2.0 + wall * 2.1 + 0.5 * sin(T * 0.5)), 3.0) + 0.55 * pow(0.5 + 0.5 * sin(v * 5.0 - wall + 1.0), 4.0);
  uv.x += (U.ooze.x / 8.0) + U.melt * (0.62 * tongue + 0.06 * sin(v * 9.0 + T * 1.1));
  uv.y += U.melt * (0.050 * sin(uv0.x * TAU + T * 1.2 + wall) + 0.022 * sin(uv0.x * TAU * 3.0 - T * 1.9));
  return uv;
}

// ---- Wall coordinates that join at the corners ------------------------------------------------------
struct Wrap { s: f32, w: f32, a: f32 } // along, across in meters (snapped to texels), angle around the corridor
fn wrapAt(s: f32, w: f32, width: f32, wall: u32, foot: f32) -> Wrap {
  let cell = 0.0625 * exp2(max(0.0, ceil(log2(max(foot, 0.0001) / 0.0625)))); // never finer than a pixel
  let ws = (floor(w * width / cell) + 0.5) * cell; let ss = (floor(s / cell) + 0.5) * cell;
  return Wrap(ss, ws, (f32(wall) + saturate(ws / width)) * TAU * 0.25);
}
fn relief(x: f32) -> f32 { let k = 2.0 * x - 1.0; return 0.22 + 0.68 * (1.0 - k * k) + 0.28 * step(0.14, x) * step(x, 0.30); } // a ridge of thick paint, lit from one side

/** Rivers of color that have broken out of the veins and run back toward us. */
fn rivers(m: ptr<function, Mat>, q: Wrap, wall: u32, width: f32) {
  for (var i = 0; i < 2; i++) {
    let k = f32(i) + f32(wall) * 2.0; let h = hash11(k + 1.0);
    let mid = width * (0.28 + 0.44 * f32(i) + 0.10 * sin(q.s * 0.23 + k * 2.0) + 0.045 * sin(q.s * 0.61 + k));
    let slug = 0.5 + 0.5 * sin((q.s + U.ooze.x * (1.6 + 0.5 * h)) * 0.55 + k * 3.0);
    let half = (0.16 + 0.34 * slug * slug) * U.ooze.y * (0.75 + 0.5 * h);
    let d = (q.w - mid) / max(half, 0.001);
    if (abs(d) < 1.0) {
      let pl = pulseAt(q.s);
      (*m).ramp2 = VEIN_A + (u32(i) + u32(floor(q.s / 31.0)) + u32(pl.y)) % 3u; (*m).ramp = (*m).ramp2; (*m).mask = 1.0; (*m).tilt = vec2f(0.0);
      let f = relief(d * 0.5 + 0.5); (*m).albedo = f; (*m).gloss = 1.0;
      (*m).emit = f * (0.20 + 0.30 * slug + 1.5 * pl.x);
    } else if (abs(d) < 1.0 + 0.10 / max(half, 0.05)) { (*m).albedo *= 0.12; (*m).emit = 0.0; }
  }
}

/** Marbled paint: broad bands with dark seams. `amount` floods the texture from the low ground up. */
fn marble(m: ptr<function, Mat>, q: Wrap, amount: f32) {
  let c = vec3f(cos(q.a) * 1.25, sin(q.a) * 1.25, q.s * 0.085 + U.ooze2.x); // long bands: short ones flicker at this speed
  let n1 = noise3(c); let n2 = noise3(c * 1.9 + vec3f(n1 * 2.3, 4.0 - n1 * 1.7, F.world * 0.07));
  let h = n1 * 0.55 + n2 * 0.45;
  if (h > amount * 1.15) { return; }
  let x = h * 11.0; let band = u32(floor(x)); let f = fract(x);
  let inks = array<u32, 6>(VEIN_A, FLESH, VEIN_B, FLESH, VEIN_C, SLATE);
  let r = inks[band % 6u]; let hot = band % 2u == 0u;
  var tone = relief(f) * select(0.42, 1.0, hot); if (f < 0.09) { tone = 0.02; }
  (*m) = Mat(tone, r, r, 0.0, select(0.0, tone * 0.27, hot), 1.0, vec2f(0.0), (*m).texel);
}

/** Liquid metal. One bounce into a clean version of the corridor: dark floor, bright strip lights, the color pipe. */
fn chrome(m: ptr<function, Mat>, si: u32, p: vec3f, t: f32, n: vec3f, v: vec3f, amount: f32, q: Wrap) {
  if (noise3(vec3f(cos(q.a) * 2.0, sin(q.a) * 2.0, q.s * 0.35)) > amount * 1.2) { return; }
  let S = &segs[si]; let r = reflect(-v, n); let c = p - (*S).xp * t;
  let hw = ((*S).e01.z - (*S).e01.x) * 0.5; let hh = ((*S).e23.y - (*S).e01.y) * 0.5;
  let tx = max(hw - c.x * sign(r.x), 0.0) / max(abs(r.x), 1e-3); let ty = max(hh - c.y * sign(r.y), 0.0) / max(abs(r.y), 1e-3);
  let d = min(min(tx, ty), 40.0); let h = c + r * d; let x = h.x / hw; let y = h.y / hh; let z = q.s + r.z * d;
  let far = exp(-d * 0.035); let fr = pow(1.0 - saturate(dot(n, v)), 3.0);
  var tone = 0.0; var ramp = STEEL;
  if (ty < tx) {
    if (r.y > 0.0) { tone = 0.16; if (abs(x) < 0.30) { tone = select(0.30, 1.5, fract(z / 6.0) < 0.62); ramp = WHITE; } }
    else { tone = 0.02 + 0.10 * step(0.5, fract(z / 3.0)); }
  } else {
    let up = y * 0.5 + 0.5; tone = 0.03 + 0.62 * up * up; // a clear horizon is what makes metal read as metal
    if (up < 0.46) { tone = 0.02 + 0.10 * up; ramp = SLATE; }
    if (r.x < 0.0 && up > 0.70 && up < 0.84) { let i = floor((z - U.flow) * 0.55); ramp = VEIN_A + u32(hash11(i) * 3.0) % 3u; tone = 0.75; }
    if (fract(z / 6.0) < 0.07) { tone *= 0.15; }
  }
  tone = tone * far + 0.35 * fr;
  (*m) = Mat(0.06, ramp, ramp, 0.0, tone * 0.72, 1.0, vec2f(0.0), (*m).texel);
}

/** Everything scene 3 does to a wall, after its texture has been read. */
fn infectWall(m: ptr<function, Mat>, si: u32, wall: u32, s: f32, w: f32, t: f32, width: f32, p: vec3f, n: vec3f, v: vec3f, foot: f32) {
  let q = wrapAt(s, w, width, wall, foot);
  if (U.ooze.y > 0.0) { rivers(m, q, wall, width); }
  if (U.ooze.z > 0.0) { marble(m, q, U.ooze.z); }
  if (U.ooze.w > 0.0) { chrome(m, si, p, t, n, v, U.ooze.w, q); }
}
