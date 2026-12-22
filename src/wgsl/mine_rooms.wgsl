// Scene 4 surfaces: what the twist's lamps, the window gallery and the three rooms look like.
// Included by mine.wgsl. Everything sits on the 6.25 cm texel grid of the other walls.

struct RoomSurf { m: Mat, tu: vec3f, tv: vec3f, uv: vec2f, emit: f32, id: f32 }

/** Pixels of a room we are not in yet use palette B, so the next room is seen in its own colors. */
fn roomPalette(si: u32) -> u32 {
  let fl = segs[si].flags;
  if ((fl & F_RING) != 0u && f32(roomOf(fl)) != F.user[0].x) { return FLAG_ALT; }
  return 0u;
}
/** The pillar takes light but not its color, so its yellow is the same yellow in every room. */
fn keepsColor(kind: u32) -> bool { return kind == K_PILLAR || kind == K_GUARD || kind == K_BOARD; }
/** Like material(), for any texture layer with any ramps. uv in tiles of 8 m. */
fn layerMat(layer: u32, ramp: u32, ramp2: u32, gloss: f32, uv: vec2f, foot: f32) -> Mat {
  let L = i32(layer); let size = 128.0;
  let lod = clamp(i32(floor(log2(max(foot * size, 1.0)) + 0.25)), 0, i32(textureNumLevels(materials)) - 1);
  let tx = vec2i(floor(uv * size / f32(1 << u32(lod))));
  let c = texAt(L, tx, lod);
  let hx = texAt(L, tx + vec2i(1, 0), lod).g - texAt(L, tx - vec2i(1, 0), lod).g;
  let hy = texAt(L, tx + vec2i(0, 1), lod).g - texAt(L, tx - vec2i(0, 1), lod).g;
  return Mat(c.r, ramp, ramp2, c.a, c.b, gloss, vec2f(hx, hy) * 1.1, floor(uv * size));
}
fn flatMat(albedo: f32, ramp: u32, gloss: f32, texel: vec2f) -> Mat { return Mat(albedo, ramp, ramp, 0.0, 0.0, gloss, vec2f(0.0), texel); }

/** Light through moving water: thin bright lines that split and join. */
fn caustic(p: vec2f, t: f32) -> f32 {
  let q = (p * 0.9) % vec2f(TAU) - 250.0; var i = q; var c = 1.0;
  for (var n = 0; n < 4; n++) {
    let k = t * (1.0 - 3.5 / f32(n + 1));
    i = q + vec2f(cos(k - i.x) + sin(k + i.y), sin(k - i.y) + cos(k + i.x));
    c += 1.0 / length(vec2f(q.x / (sin(i.x + k) * 200.0), q.y / (cos(i.y + k) * 200.0)));
  }
  let v = 1.17 - pow(c / 4.0, 1.4); return smoothstep(0.10, 0.85, pow(abs(v), 9.0));
}
fn grid(x: vec2f, n: f32) -> vec2f { return (floor(x * n) + 0.5) / n; }

/** The painted face of the pillar. x runs left to right as you read it, y up. */
fn pillarFace(x: f32, y: f32, foot: f32) -> Mat {
  var m = layerMat(M_RIVETED_STEEL, STEEL, RUST, 0.45, vec2f(x, -y) / 8.0, foot);
  let q = grid(vec2f(x, y + 0.56), 16.0) / 0.62; let a = abs(q);
  if (a.x < 2.35 && a.y < 2.3) { // yellow panel, black number
    let chip = hash21(floor(q * 12.16)); let wear = noise3(vec3f(q * 1.9, 3.0));
    var tone = 0.62 * (0.75 + 0.6 * m.albedo); var ramp = HAZARD;
    let leg = q.x - (0.52 + (q.y - 0.75) * 0.52); // the slanted stroke
    var ink = (a.x < 1.55 && q.y > 0.75 && q.y < 1.75) || (q.y <= 0.75 && q.y > -1.8 && leg > -0.52 && leg < 0.62);
    if (abs(q.y + 0.35) < 0.10) { ink = false; } // stencil bridge
    if (a.x > 2.12 || a.y > 2.07) { ink = true; }
    if (ink) { tone = 0.02; }
    if (wear + 0.25 * chip > 0.93) { tone = m.albedo; ramp = STEEL; }
    m.albedo = tone; m.ramp = ramp; m.ramp2 = ramp; m.mask = 0.0; m.gloss = 0.3;
  }
  return m;
}
fn stripes(a: f32, foot: f32) -> bool { return fract(a / 1.1) < 0.5; }

fn signBoard(si: u32, x: f32, y: f32) -> vec2f { // coverage, tone
  let S = &segs[si]; let uv = vec2f(x / (*S).signAt.z, -y / (*S).signAt.w) * 0.5 + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0)) || (*S).sign.z <= 0.0) { return vec2f(0.0); }
  let v = textureLoad(signs, vec2i((*S).sign.xy + floor(uv * (*S).sign.zw)), 0).r; return vec2f(1.0, v);
}

/** The third room's wall, given in that room's own up: x along the wall, y height above its floor. */
fn wallpaper(x: f32, y: f32, H: f32, id: f32, foot: f32) -> RoomSurf {
  var o: RoomSurf; o.emit = 0.0; let q = grid(vec2f(x, y), 16.0); let tx = floor(q * 16.0);
  // Paper: broad stripes with a small gold motif on every other one.
  let sx = q.x / 0.75; let k = floor(sx); let odd = (i32(k) & 1) == 0; let f = vec2f(fract(sx) - 0.5, fract(q.y / 0.9 + select(0.0, 0.5, (i32(k) & 2) == 0)) - 0.5) * vec2f(0.75, 0.9);
  o.m = flatMat(select(0.42, 0.27, odd), SLATE, 0.05, tx);
  let d = abs(f.x) * 1.5 + abs(f.y);
  if (odd && d < 0.24 && d > 0.10) { o.m = flatMat(0.50, HAZARD, 0.4, tx); }
  if (abs(f.x) > 0.31) { o.m.albedo *= 0.72; }
  o.m.albedo *= 1.0 - 0.18 * step(0.86, hash21(tx));
  let fade = smoothstep(0.35, 0.12, foot); o.m.albedo = mix(0.33, o.m.albedo, fade);
  // Dado: dark wood panels up to waist height.
  if (q.y < 1.9) {
    o.m = layerMat(M_WOOD, RUST, ROCK, 0.3, vec2f(q.y, q.x) / 8.0, foot / 8.0); let c = abs(fract(q.x / 1.5) - 0.5) * 1.5;
    if (c > 0.66 || q.y > 1.72 || q.y < 0.9) { o.m.albedo *= 1.25; } else if (c > 0.6 || q.y > 1.62 || q.y < 1.0) { o.m.albedo *= 0.35; }
  }
  // A door, a window with night outside, and two pictures.
  let u = vec2f(q.x + 9.0, q.y);
  if (abs(u.x) < 1.6 && u.y < 5.2) {
    o.m = layerMat(M_WOOD, RUST, ROCK, 0.4, vec2f(q.y, q.x) / 8.0, foot / 8.0);
    let a = abs(vec2f(abs(u.x) - 0.62, u.y - select(1.35, 3.6, u.y > 2.4))) - vec2f(0.42, select(0.75, 1.05, u.y > 2.4));
    let e = max(a.x, a.y); if (abs(u.x) > 1.35 || u.y > 4.95) { o.m.albedo = 0.55; o.m.ramp = ROCK; o.m.mask = 0.0; } else if (e < 0.0) { o.m.albedo *= 0.6; } else if (e < 0.08) { o.m.albedo *= 1.7; }
    if (length(u - vec2f(1.05, 2.35)) < 0.16) { o.m = flatMat(0.8, HAZARD, 1.0, tx); }
  }
  let w = vec2f(q.x - 2.4, q.y - 4.3);
  if (abs(w.x) < 1.9 && abs(w.y) < 1.7) {
    let e = max(abs(w.x) - 1.6, abs(w.y) - 1.4);
    if (e > 0.0 || min(abs(w.x), abs(w.y)) < 0.07) { o.m = flatMat(0.6, ROCK, 0.2, tx); }
    else {
      o.m = flatMat(0.1, COLD, 1.0, tx); o.emit = 0.16 + 0.10 * (w.y + 1.4) / 2.8;
      if (length(w - vec2f(0.8, 0.65)) < 0.38) { o.m.ramp = WHITE; o.emit = 1.4; } else if (hash21(tx + 3.0) > 0.991) { o.m.ramp = WHITE; o.emit = 0.8; }
      if (w.y < -0.85 + 0.35 * sin(w.x * 2.1 + 1.0)) { o.emit = 0.02; }
    }
  }
  for (var i = 0; i < 2; i++) {
    let c = vec2f(select(9.6, 13.6, i == 1), select(4.2, 4.6, i == 1)); let p = q - c; let hw = select(vec2f(1.5, 1.05), vec2f(0.85, 1.15), i == 1);
    let e = max(abs(p.x) - hw.x, abs(p.y) - hw.y);
    if (e < 0.22) {
      o.m = flatMat(0.62, HAZARD, 0.8, tx);
      if (e < 0.0) { // a hill, a sun and a sky; or a dark portrait
        o.m = flatMat(0.5, COLD, 0.2, tx);
        if (i == 0) { if (p.y < 0.25 * sin(p.x * 3.0) - 0.2) { o.m = flatMat(0.35, ACID, 0.2, tx); } else if (length(p - vec2f(0.7, 0.45)) < 0.26) { o.m = flatMat(0.9, SODIUM, 0.2, tx); } }
        else { o.m = flatMat(0.12, RUST, 0.2, tx); if (length(p * vec2f(1.3, 1.0) - vec2f(0.0, 0.25)) < 0.42) { o.m = flatMat(0.7, FLESH, 0.2, tx); } else if (p.y < -0.3 && abs(p.x) < 0.7 + p.y * 0.2) { o.m = flatMat(0.4, TRIM, 0.2, tx); } }
      }
    }
  }
  o.id = id; return o;
}

fn roomSurface(h: Hit, n: vec3f, foot: f32, facing: f32) -> RoomSurf {
  let si = h.seg; let S = &segs[si]; let fl = (*S).flags; let p = h.p; let kind = h.s.kind; let f8 = foot / 8.0 / facing;
  var o: RoomSurf; o.emit = 0.0; o.id = 0.80 + f32(kind - 40u) * 0.011; o.tu = vec3f(1, 0, 0); o.tv = vec3f(0, -1, 0);
  o.m = flatMat(0.4, STEEL, 0.4, vec2f(0.0));

  if (kind == K_NEON) { // 1.5 m tubes in steel sockets. Kicks send a bright block along them
    let s = (*S).s0 + h.s.t * (*S).len; let c = fract(s / 1.5); let tube = c > 0.14;
    var k = 0.0; for (var i = 0; i < 4; i++) { let x = (s - F.user[2][i]) / 3.0; k += F.user[3][i] * exp(-x * x); }
    o.m = flatMat(0.35, STEEL, 0.5, floor(vec2f(s, p.y) * 16.0));
    if (tube) { o.m.ramp = HAZARD; o.m.ramp2 = HAZARD; o.emit = (0.85 + 2.6 * k) * dyn[si].y; }
    return o;
  }
  if (kind == K_GAL_WALL || kind == K_GAL_RIM) {
    let len = (*S).len; let z = h.s.t * len; let g = galPos(si, p, h.s.t);
    o.tu = normalize((*S).xp); o.tv = normalize(cross(o.tu, n));
    if (kind == K_GAL_RIM) {
      o.uv = vec2f(z + g.g, g.v) / 8.0; o.m = layerMat(M_BEAM, STEEL, RUST, 0.5, vec2f(z / 8.0, h.s.w * 0.12 + 0.02), f8);
      if (h.s.wall == 1u) { o.m.albedo = select(0.12, 0.62, fract((z + g.v) / 0.9) < 0.5); o.m.ramp = select(STEEL, HAZARD, fract((z + g.v) / 0.9) < 0.5); o.m.mask = 0.0; }
      return o;
    }
    o.uv = vec2f(z / len * 1.5, g.v / 8.0); o.m = layerMat(M_PIPE_WALL, SLATE, RUST, 0.2, o.uv, f8);
    if (h.s.wall == 1u) { o.m = layerMat(M_BEAM, STEEL, RUST, 0.2, vec2f(g.v / 8.0, z / 8.0), f8); }
    return o;
  }

  // The hall.
  let room = roomOf(fl); let q = wedge(p); let nw = wedgeDir(n);
  let along = unwedgeDir(vec3f(0.0, 0.0, 1.0)); let away = unwedgeDir(vec3f(1.0, 0.0, 0.0));
  let quarter = floor((*S).s0 / 18.75);
  if (abs(nw.y) > 0.6) { o.uv = vec2f(q.z, q.x) / 8.0; o.tu = along; o.tv = away; }
  else if (abs(nw.x) > abs(nw.z)) { o.uv = vec2f(-q.z, -q.y) / 8.0; o.tu = -along; }
  else { o.uv = vec2f(q.x, -q.y) / 8.0; o.tu = away; }

  if (kind == K_PILLAR) { o.m = pillarFace(-q.z, q.y, f8); o.id = 0.81; return o; }
  if (kind == K_GUARD) {
    let e = grid(vec2f(q.z + select(0.0, q.x, abs(nw.z) > 0.6), q.y), 16.0); let y = stripes(e.y + abs(e.x), f8);
    o.m = layerMat(M_RIVETED_STEEL, STEEL, RUST, 0.4, o.uv, f8); let base = o.m.albedo;
    o.m.albedo = select(0.03, 0.70 * (0.7 + base), y); o.m.ramp = select(STEEL, HAZARD, y); o.m.mask = 0.0; return o;
  }
  if (kind == K_BOARD) {
    o.m = flatMat(0.28, STEEL, 0.5, floor(vec2f(q.z, q.y) * 16.0));
    if (nw.x > 0.7) {
      let sg = signBoard(si, -q.z, q.y - BOARD_Y);
      if (sg.x > 0.5) {
        o.m = flatMat(pow(sg.y, 1.7), select(STEEL, TRIM, sg.y > 0.2), 0.3, o.m.texel);
        if (sg.y > 0.995) { o.m.ramp = WHITE; o.emit = 1.5; }
      }
    }
    return o;
  }
  if (kind == K_GATE) {
    o.m = layerMat(M_RIVETED_STEEL, STEEL, RUST, 0.4, o.uv, f8);
    var d = 1e9; var rad = 0.0;
    if ((fl & (F_GATE_IN | F_HALL_DOOR)) != 0u) { d = p.z; rad = RING_R - p.x; }
    let d1 = dot((*S).xp - p, (*S).xf); if ((fl & F_GATE_OUT) != 0u && d1 < d) { d = d1; rad = RING_R - dot(p - (*S).xp, (*S).xr); }
    let hd = min(min(rad - 6.7, 21.5 - rad), min(q.y + 1.15, 4.15 - q.y));
    if (d > 0.5 && hd > -1.05) { let y = stripes(grid(vec2f(rad + q.y, 0.0), 16.0).x, f8); o.m.albedo = select(0.03, 0.8 * (0.7 + o.m.albedo), y); o.m.ramp = select(STEEL, HAZARD, y); o.m.mask = 0.0; }
    if ((fl & F_GATE_OUT) != 0u && d < 0.5 && abs(d - 0.28) < 0.05) { o.m = flatMat(0.5, WHITE, 0.5, vec2f(0.0)); o.emit = 0.75; }
    return o;
  }
  if (kind == K_RLAMP) {
    o.m = flatMat(0.3, STEEL, 0.4, floor(vec2f(q.z, q.y) * 16.0));
    if (nw.x < -0.6) {
      let l = vec2f(q.z - (round(q.z / 9.5 - 0.5) + 0.5) * 9.5, q.y - LAMP_Y);
      o.m.ramp = (*S).lampRamp.x; o.m.ramp2 = o.m.ramp; o.emit = select(0.5, 2.6, fract(l.x * 3.0 + 0.5) > 0.16 && abs(l.y) < 0.30) * dyn[si].y;
    }
    return o;
  }

  if (room == 0u) { // flooded: wet dark concrete, a tide line, and light thrown up from the water
    let rise = q.y - WATER_Y;
    o.m = layerMat(select(M_CONCRETE_WORN, M_RIVETED_STEEL, kind == K_PILASTER || kind == K_DUCT), SLATE, RUST, 0.8, o.uv, f8);
    o.m.albedo *= 0.62;
    if (kind == K_DUCT) { o.m.ramp = RUST; o.m.albedo *= 1.2; }
    if (kind != K_HIGH) {
      let edge = 1.5 + 0.7 * noise3(vec3f(grid(vec2f(q.z, 0.0), 4.0) * 0.9, 2.0)) + 0.35 * hash21(floor(vec2f(q.z, 1.0) * 8.0));
      if (rise < edge) { o.m.albedo *= 0.45; if (hash21(o.m.texel) < 0.55 * (1.0 - rise / edge) + 0.12) { o.m.ramp = ACID; o.m.mask = 0.0; o.m.albedo += 0.10; } }
    }
    let g = grid(vec2f(q.z + quarter * 38.0, select(q.y, q.x, abs(nw.y) > 0.6)), 8.0);
    let c = caustic(g * 0.8, F.user[1].x * 0.8) * smoothstep(0.7, 0.2, foot);
    let lift = exp(-max(rise - 0.4, 0.0) * 0.26);
    if (c * lift > 0.12) { o.m.mask = 1.0; o.m.ramp2 = VEIN_B; o.emit = c * lift * 0.55; }
    if (kind == K_OUTER || kind == K_PILASTER) { // the pool of light under each lamp
      let l = vec2f(q.z - (round(q.z / 9.5 - 0.5) + 0.5) * 9.5, q.y - LAMP_Y + 0.9); let k = exp(-l.x * l.x * 0.16 - l.y * l.y * 0.13);
      o.emit = max(o.emit, 0.55 * k * o.m.albedo); if (k > 0.45 && o.m.mask < 0.5) { o.m.ramp = select(o.m.ramp, ACID, hash21(o.m.texel) < (k - 0.45) * 1.6); }
    }
    if (abs(rise) < 0.14 && kind != K_HIGH) { o.m.mask = 0.0; o.m.ramp = VEIN_B; o.emit = 0.22; } // the water's edge
    return o;
  }
  if (room == 1u) { // frozen: shards on the walls, spikes above, snow on every ledge
    let up = nw.y;
    o.m = layerMat(M_ROCK_ICE, COLD, WHITE, 0.95, o.uv * select(1.0, 0.75, kind == K_OUTER), f8);
    if (kind == K_ICICLE) { let k = saturate((HALL_TOP - q.y) / 3.4); o.m = flatMat(0.55 + 0.4 * k, select(COLD, WHITE, fract(q.y * 1.3 + q.x) < 0.25 + 0.5 * k), 1.0, floor(vec2f(q.z, q.y) * 16.0)); o.emit = 0.05 + 0.10 * k; o.m.ramp2 = o.m.ramp; }
    if (kind == K_HIGH) { o.m.albedo *= 0.55; }
    if (kind == K_LOW) { o.m.albedo = 0.5 + 0.3 * o.m.albedo; }
    let snow = noise3(vec3f(grid(q.xz, 8.0) * 0.55, 5.0)) + 0.18 * hash21(floor(q.xz * 16.0));
    if ((kind == K_LOW && snow > 0.56) || (up > 0.55 && kind != K_LOW)) { o.m = flatMat(0.92 - 0.12 * step(0.8, hash21(floor(q.xz * 16.0))), WHITE, 0.15, floor(q.xz * 16.0)); }
    let sp = hash31(vec3f(floor(vec2f(q.z + q.x * 0.7, q.y) * 16.0), quarter)); // hoarfrost: a few texels flash with the glass notes
    if (sp > 0.992) { o.emit += F.user[1].y * 1.6 * step(fract(sp * 997.0), 0.5) + 0.12; o.m.ramp = WHITE; o.m.ramp2 = WHITE; }
    return o;
  }
  // Upside down: boards, rug and dado overhead, plaster below.
  if (kind == K_HIGH) {
    o.m = layerMat(M_WOOD, RUST, ROCK, 0.5, o.uv, f8);
    let r = grid(vec2f(q.z - 1.0, q.x - 12.5), 16.0); let a = abs(r) - vec2f(6.2, 3.6); let e = max(a.x, a.y);
    if (e < 0.0) {
      let tx = floor(r * 16.0); o.m = flatMat(0.42 - 0.08 * step(0.7, hash21(tx)), TRIM, 0.05, tx);
      if ((e > -0.9 && e < -0.65) || e > -0.22) { o.m = flatMat(0.62, HAZARD, 0.05, tx); } else if (e > -0.65) { o.m = flatMat(0.35, COLD, 0.05, tx); }
      let d = abs(r.x) * 0.55 + abs(r.y); if (d < 1.9 && e < -0.9) { o.m = flatMat(select(0.7, 0.3, fract(d * 1.6) < 0.5), select(HAZARD, COLD, fract(d * 1.6) < 0.5), 0.05, tx); }
    }
    return o;
  }
  if (kind == K_LOW) {
    let r = grid(vec2f(q.z, q.x - 12.0), 16.0); let l = length(r); let c = abs(abs(l - 2.6) - 0.7);
    o.m = flatMat(0.52 - 0.10 * noise3(vec3f(r * 0.5, 9.0)), ROCK, 0.1, floor(r * 16.0)); if (c < 0.12 || h.s.wall == 3u) { o.m.albedo = 0.66; } else if (c < 0.24) { o.m.albedo = 0.3; }
    return o;
  }
  if (kind == K_PILASTER) { o.m = layerMat(M_WOOD, RUST, ROCK, 0.5, vec2f(o.uv.x, o.uv.y), f8); o.m.albedo *= 1.3; return o; }
  let w = wallpaper(q.z, HOME_TOP - q.y, HOME_TOP - HOME_LOW, o.id, f8 * 8.0);
  o.m = w.m; o.emit = w.emit; o.uv = w.m.texel / 128.0; o.id = 0.86; return o;
}

// ---- Water and clear ice -------------------------------------------------------------------------
struct Pool { on: bool, h: Hit, rd: vec3f, mirror: f32, body: f32 }

fn swell(x: vec2f, t: f32) -> f32 {
  return sin(x.x * 0.9 + t * 1.3 + 1.2 * sin(x.y * 0.7 - t * 0.6)) * 0.45 + sin(x.y * 1.9 - t * 1.9 + sin(x.x * 1.1 + t) * 1.1) * 0.30 + sin((x.x + x.y) * 3.7 + t * 3.1) * 0.12;
}
fn poolAt(h: Hit) -> Pool {
  let fl = segs[h.seg].flags; let room = roomOf(fl); let k = wedge(h.p); let quarter = floor(segs[h.seg].s0 / 18.75);
  var o = Pool(false, h, vec3f(0.0), 0.0, 0.0);
  if ((fl & F_RING) == 0u || room == 2u || h.s.wall != 0u) { return o; }
  let foot = 2.0 * F.tanX * F.invRes.x * h.T; let calmly = 1.0 / (1.0 + foot * 14.0);
  var n = vec3f(0.0, 1.0, 0.0);
  if (room == 0u) {
    // Ripples use the unfolded plane around the pillar, so they cross the cuts without a seam.
    let g = grid(h.p.xz - vec2f(RING_R, 0.0), 12.0); let T = F.user[1].x; let e = 0.12;
    let r = length(g); let a = atan2(g.y, -g.x) * 6.0 + quarter * 9.0; let x = vec2f(a, r * 0.9);
    let d = vec2f(swell(x + vec2f(e, 0.0), T) - swell(x - vec2f(e, 0.0), T), swell(x + vec2f(0.0, e), T) - swell(x - vec2f(0.0, e), T)) / (2.0 * e);
    // A kick rings the pillar: one wave runs outward.
    let w = r - 4.5 - F.user[0].y * 9.0; let ring = F.user[0].z * exp(-w * w * 0.5) * cos(w * 3.0);
    let radial = g / max(r, 0.1); let tang = vec2f(-radial.y, radial.x);
    n = normalize(vec3f(0.0, 1.0, 0.0) + (vec3f(tang.x, 0.0, tang.y) * d.x + vec3f(radial.x, 0.0, radial.y) * (d.y + ring * 5.0)) * 0.085 * calmly);
  } else {
    let g = grid(k.xz, 8.0); let snow = noise3(vec3f(g * 0.55, 5.0)) + 0.18 * hash21(floor(k.xz * 16.0));
    if (snow > 0.56) { return o; }
    n = normalize(vec3f((noise3(vec3f(g * 0.8, 1.0)) - 0.5) * 0.03, 1.0, (noise3(vec3f(g * 0.8, 8.0)) - 0.5) * 0.03));
  }
  var r = reflect(h.rd, n); r.y = max(r.y, 0.015); o.rd = normalize(r); o.on = true;
  let c = saturate(dot(-h.rd, n)); let fr = pow(1.0 - c, 4.0);
  o.mirror = select(0.10 + 0.55 * fr, 0.30 + 0.70 * fr, room == 0u);
  if (room == 0u) { // light under the surface
    let g = grid(vec2f(k.z + quarter * 38.0, k.x), 6.0);
    let l = k.z - (round(k.z / 9.5 - 0.5) + 0.5) * 9.5; // drowned lamps at the foot of the walls
    let deep = exp(-pow(HALL_HALF - k.x, 2.0) * 0.045 - l * l * 0.05) * 0.26;
    o.body = 0.016 + deep * (0.65 + 0.35 * step(0.5, hash21(floor(k.xz * 4.0) + floor(F.user[1].x * 3.0)))) + 0.17 * caustic(g * 0.5 + 3.0, F.user[1].x * 0.7) * calmly * (1.0 - fr);
  }
  return o;
}
fn poolShade(o: Pool, seen: Shade, T: f32) -> Shade {
  var s = seen; let room = roomOf(segs[o.h.seg].flags); let fade = exp(-(T - o.h.T) * F.fog);
  s.l.lum *= o.mirror * fade; s.l.tintLum *= o.mirror * fade; s.emit *= o.mirror * fade;
  s.n = o.h.M * vec3f(0.0, 1.0, 0.0); s.id = 0.95; s.line = 0.0;
  if (room == 0u) {
    if (o.body > s.l.lum + s.emit) { s.ramp = select(VEIN_B, COLD, o.body < 0.05); s.l.tintLum = 0.0; }
    s.l.lum += o.body; return s;
  }
  // Clear ice: the shards of the lake bed under the reflection.
  let k = wedge(o.h.p); let foot = 2.0 * F.tanX * F.invRes.x * o.h.T;
  let m = layerMat(M_ROCK_ICE, COLD, WHITE, 1.0, vec2f(k.z, k.x) / 11.0, foot / 11.0 / max(-o.h.rd.y, 0.1));
  let ice = 0.05 + 0.34 * m.albedo;
  if (ice > s.l.lum + s.emit) { s.ramp = select(COLD, WHITE, m.mask > 0.5); s.l.tintLum = 0.0; }
  s.l.lum += ice; return s;
}
