// Geometry pass for the mine: march, find the material, light it.
//#include "mine_core"
//#include "materials_meta"
//#include "mine_rooms"

struct VO { @builtin(position) pos: vec4f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  return VO(vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0));
}

struct Mat { albedo: f32, ramp: u32, ramp2: u32, mask: f32, emit: f32, gloss: f32, tilt: vec2f, texel: vec2f }

fn texAt(layer: i32, texel: vec2i, lod: i32) -> vec4f {
  let n = max(1, i32(textureDimensions(materials).x) >> u32(lod));
  return textureLoad(materials, ((texel % n) + n) % n, layer, lod);
}
/** Nearest-texel fetch. uv is in whole tiles; foot is the pixel footprint in tiles. */
fn material(id: u32, uv: vec2f, foot: f32) -> Mat {
  let m = U.mat[id]; let layer = i32(m.x);
  let size = f32(textureDimensions(materials).x);
  let maxLod = i32(textureNumLevels(materials)) - 1;
  let lod = clamp(i32(floor(log2(max(foot * size, 1.0)) + 0.25)), 0, maxLod);
  let n = size / f32(1 << u32(lod));
  let tx = vec2i(floor(uv * n));
  let c = texAt(layer, tx, lod);
  let hx = texAt(layer, tx + vec2i(1, 0), lod).g - texAt(layer, tx - vec2i(1, 0), lod).g;
  let hy = texAt(layer, tx + vec2i(0, 1), lod).g - texAt(layer, tx - vec2i(0, 1), lod).g;
  return Mat(c.r, u32(m.y), u32(m.z), c.a, c.b, m.w, vec2f(hx, hy) * 1.1, floor(uv * size));
}

struct Shade { l: Lit, emit: f32, ramp: u32, flags: u32, n: vec3f, line: f32, id: f32, th: f32 }

fn lampLight(l: ptr<function, Lit>, lp: vec4f, ramp: u32, level: f32, p: vec3f, n: vec3f, v: vec3f, albedo: f32, gloss: f32, occl: f32) {
  let d = lp.xyz - p; let r = length(d);
  if (r > 26.0) { return; }
  let L = d / r; let win = 1.0 - smoothstep(12.0, 26.0, r);
  let wrap = max(dot(n, L) * 0.88 + 0.12, 0.0);
  let a = lp.w * level * win / (1.0 + r * r * 0.22) * occl;
  let h = normalize(L + v); let sp = pow(max(dot(n, h), 0.0), mix(10.0, 70.0, gloss)) * gloss * 2.2;
  litAdd(l, a * (wrap * albedo + sp * albedo * wrap), ramp, 0.58);
}

/** Lamps of one segment and its neighbors, seen from a point in segment si. */
fn lamps(l: ptr<function, Lit>, si: u32, p: vec3f, n: vec3f, v: vec3f, albedo: f32, gloss: f32, shadow: bool) {
  let S = &segs[si]; let fl = (*S).flags;
  if ((fl & F_LAMP_A) != 0u) {
    var o = 1.0; if (shadow) { o = shadowTo(si, p + n * 0.06, (*S).lampA.xyz); }
    lampLight(l, (*S).lampA, (*S).lampRamp.x, dyn[si].y, p, n, v, albedo, gloss, o);
  }
  if ((fl & F_LAMP_B) != 0u) { lampLight(l, (*S).lampB, (*S).lampRamp.y, dyn[si].y, p, n, v, albedo, gloss, 1.0); }
  if ((*S).next >= 0) {
    let k = u32((*S).next); let N = &segs[k];
    if (((*N).flags & (F_LAMP_A | F_LAMP_B)) != 0u) {
      let Q = mat3x3f((*S).xr, (*S).xu, (*S).xf); let q = (p - (*S).xp) * Q;
      let open = select(1.0, dyn[si].x, (*S).doorOut != 0u);
      if (open > 0.02) {
        if (((*N).flags & F_LAMP_A) != 0u) { lampLight(l, (*N).lampA, (*N).lampRamp.x, dyn[k].y * open, q, n * Q, v * Q, albedo, gloss, 1.0); }
        if (((*N).flags & F_LAMP_B) != 0u) { lampLight(l, (*N).lampB, (*N).lampRamp.y, dyn[k].y * open, q, n * Q, v * Q, albedo, gloss, 1.0); }
      }
    }
  }
  if ((*S).prev >= 0) {
    let k = u32((*S).prev); let N = &segs[k];
    if (((*N).flags & (F_LAMP_A | F_LAMP_B)) != 0u) {
      let Q = mat3x3f((*S).pr, (*S).pu, (*S).pf); let q = Q * p + (*S).pp;
      let open = select(1.0, dyn[k].x, (*S).doorIn != 0u);
      if (open > 0.02) {
        if (((*N).flags & F_LAMP_A) != 0u) { lampLight(l, (*N).lampA, (*N).lampRamp.x, dyn[k].y * open, q, Q * n, Q * v, albedo, gloss, 1.0); }
        if (((*N).flags & F_LAMP_B) != 0u) { lampLight(l, (*N).lampB, (*N).lampRamp.y, dyn[k].y * open, q, Q * n, Q * v, albedo, gloss, 1.0); }
      }
    }
  }
}
fn shadowTo(si: u32, p: vec3f, lp: vec3f) -> f32 {
  let d = lp - p; let L = length(d) - 0.7; let rd = d / (L + 0.7);
  var t = 0.10; var o = 1.0;
  for (var i = 0; i < 14; i++) {
    if (t >= L) { break; }
    let h = map(si, p + rd * t).d;
    o = min(o, 0.35 + h * 9.0 / t);
    if (h < 0.004) { return 0.0; }
    t += clamp(h, 0.08, 1.6);
  }
  return saturate(o);
}

fn pulseAt(s: f32) -> vec2f { // strength, ramp offset
  var b = vec2f(0.0);
  for (var i = 0; i < 8; i++) {
    let q = U.pulses[i]; if (q.y <= 0.0) { continue; }
    let x = (s - q.x) / q.w; let k = q.y * exp(-x * x) ;
    if (k > b.x) { b = vec2f(k, q.z); }
  }
  return b;
}

fn signTexel(S: ptr<storage, Seg, read>, along: f32, across: f32, width: f32, wall: u32) -> vec2f { // coverage, letter
  if ((*S).lampRamp.w != wall || (*S).sign.z <= 0.0) { return vec2f(0.0); }
  var x = (along - (*S).signAt.x) / (*S).signAt.z; var y = (across - (*S).signAt.y) * width / (*S).signAt.w;
  if (wall == 4u) { y = (across - (*S).signAt.y) / (*S).signAt.w; }
  if (wall == 1u) { x = -x; } // read left to right while flying in
  if (wall == 3u) { y = -y; }
  let uv = vec2f(x, -y) * 0.5 + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) { return vec2f(0.0); }
  let v = textureLoad(signs, vec2i((*S).sign.xy + floor(uv * (*S).sign.zw)), 0).r;
  return vec2f(step(0.002, v), v); // 0 = wall, 1 = lit letter, between = paint
}

fn shade(h: Hit) -> Shade {
  let si = h.seg; let S = &segs[si]; let p = h.p; let v = -h.rd; let px = 2.0 * F.tanX * F.invRes.x;
  let foot = px * h.T;
  var n = mapN(si, p, 0.004 + foot * 0.35);
  let facing = max(dot(n, v), 0.12);
  let s = (*S).s0 + h.s.t * (*S).len; let along = h.s.t * (*S).len;
  var o: Shade; o.flags = 0u; o.line = 0.0; o.id = fract(f32(si) * 0.137) * 0.45 + 0.02; o.emit = 0.0;
  var m: Mat; var uv = vec2f(0.0); var tu = vec3f(0.0); var tv = vec3f(0.0); var scale = 8.0;
  let kind = h.s.kind;
  let gfx = (F.flags & GRAPHIC) != 0u;
  var edgeAnchor = vec2f(0.0);

  if (kind >= K_NEON) { // scene 4, see mine_rooms.wgsl
    let q = roomSurface(h, n, foot, facing); m = q.m; tu = q.tu; tv = q.tv; o.emit = q.emit; o.id = q.id; uv = q.uv;
  } else if (kind == K_WALL || kind == K_CAP) {
    let E0 = vec3f((*S).e01.xy, 0.0); let E1 = vec3f((*S).e01.zw, 0.0); let E2 = vec3f((*S).e23.xy, 0.0); let E3 = vec3f((*S).e23.zw, 0.0);
    let wall = h.s.wall; var width = length(E1 - E0); var w = h.s.w;
    if (wall == 1u) { width = length(E2 - E1); } else if (wall == 2u) { width = length(E3 - E2); } else if (wall == 3u) { width = length(E0 - E3); }
    var facade = vec2f(0.0);
    if (kind == K_CAP) {
      let q = p - (*S).xp; facade = vec2f(dot(q, (*S).xr), dot(q, (*S).xu));
      if (wall != 4u) { facade = p.xy; }
      uv = vec2f(facade.x, -facade.y) / 8.0; tu = vec3f(1, 0, 0); tv = vec3f(0, -1, 0);
    }
    else {
      let across = select(w, 1.0 - w, wall == 1u); // texture v runs from the top of side walls
      let big = select(1.0, 3.0, ((*S).flags & F_YARD) != 0u);
      uv = vec2f(h.s.t * max(1.0, round((*S).len / 8.0)), across * max(1.0, round(width / 9.0)));
      if (big > 1.0) { uv.x = along / 8.0; uv.y = across * round(width / 8.0); }
      tu = normalize((*S).xp); // along the segment
      tv = normalize(cross(tu, n)) * select(-1.0, 1.0, wall == 1u);
      if (U.melt > 0.0) { // paint runs along the wall toward us
        let lane = floor(uv.y * 32.0) / 32.0;
        let run = hash21(vec2f(lane, f32(wall))) * 0.7 + 0.3;
        uv.x -= F.world * 0.42 * run * U.melt;
        uv.y += sin(uv.x * 5.0 + F.world * 1.3 + lane * 9.0) * 0.05 * U.melt;
      }
    }
    scale = 8.0;
    var mid = 4u; if (wall < 4u) { mid = (*S).mats[wall]; }
    m = material(mid, uv, foot / 8.0 / facing);
    if (mid == 7u) { m.ramp2 = (*S).lampRamp.x; m.emit *= 2.4 * dyn[si].y; }
    if (mid == 6u) { m.emit *= materialBlink(uv, f32(si), F.beat); }
    o.id += f32(wall) * 0.11;
    if (!gfx && (F.flags & STRIP_TEX) == 0u) {
      var sg = vec2f(0.0);
      if (wall == 4u) { sg = signTexel(S, facade.x, facade.y, 1.0, 4u); } else if (kind == K_WALL) { sg = signTexel(S, along, w, width, wall); }
      if (sg.x > 0.0) {
        let lit = sg.y > 0.995;
        m = Mat(pow(sg.y, 1.7), select(STEEL, HAZARD, sg.y > 0.4), 0u, 0.0, select(0.0, 0.7 * dyn[si].y, lit), 0.2, vec2f(0.0), m.texel);
        if (wall == 4u && lit) { // the title: every letter of COLOR burns in its own ramp
          let x = (facade.x - (*S).signAt.x) / (*S).signAt.z;
          m.ramp = SODIUM;
          if (abs(x) < U.title.x) { let k = u32(clamp((x / U.title.x * 0.5 + 0.5) * 5.0, 0.0, 4.0)); m.ramp = array<u32, 5>(VEIN_A, SODIUM, ACID, VEIN_B, VEIN_C)[k]; }
          m.emit = 1.5;
        }
      }
    }
    let anyRock = mid == 2u;
    if (anyRock) { // colored seams
      let pl = pulseAt(s); let k = m.mask * U.veins;
      m.emit = m.mask * (0.05 * U.veins + 0.42 * U.veins * U.veins + 2.4 * pl.x * U.veins);
      m.ramp2 = VEIN_A + u32(floor(hash11(floor(s / 23.0) + f32(wall)) * 3.0) + pl.y) % 3u;
    }
    if (U.title.z > 0.0 && kind == K_WALL && ((*S).flags & F_YARD) == 0u) { // fire behind the slabs that let go
      let c = crumbleAt(wall, s, w, 8.0); let beat = 0.75 + 0.25 * sin(F.world * 9.0 + c.seed * 40.0);
      let crack = smoothstep(0.16, 0.03, c.edge) * c.go;
      let side = smoothstep(0.35, 0.75, abs(dot(n, tu))) * c.go;
      let hole = smoothstep(-0.15, -0.6, c.offset);
      let flame = smoothstep(0.42, 0.78, noise3(vec3f(along * 0.9, w * width * 0.9 + F.world * 1.4, F.world * 1.1)));
      let burn = max(max(crack * step(0.45, c.seed), side * 0.8), hole * (0.10 + 0.6 * flame)) * U.title.w * beat;
      if (burn > 0.05) { m.emit += burn * 1.15; m.ramp = SODIUM; m.mask = 0.0; }
    }
    // Long creases where walls meet: the speed lines of the 2-color section.
    let c = min(w, 1.0 - w) * width; edgeAnchor = vec2f(along, w * width);
    o.line = select(0.0, 1.0, c < max(foot * 0.8, 0.03) && kind == K_WALL);
  } else if (kind == K_DOOR) {
    var q = p - (*S).xp; var style = (*S).doorOut; var dr = (*S).doorRampOut;
    var d2 = vec2f(dot(q, (*S).xr), dot(q, (*S).xu)); tu = (*S).xr; tv = -(*S).xu;
    var open = dyn[si].x;
    if (h.s.wall == 0u) { d2 = p.xy; style = (*S).doorIn; dr = (*S).doorRampIn; tu = vec3f(1, 0, 0); tv = vec3f(0, -1, 0); open = dyn[u32(max((*S).prev, 0))].x; }
    o.id = 0.62 + f32(h.s.wall) * 0.03;
    if (style == 1u || style == 5u) {
      let side = sign(d2.x); let slid = vec2f(d2.x - side * open * 4.6, d2.y);
      uv = vec2f(slid.x, -slid.y) / 8.6 + 0.5; scale = 8.6;
      m = material(select(19u, 22u, style == 5u), uv, foot / 8.6 / facing); m.ramp2 = dr;
      if (style == 5u) { m.emit += m.mask * 0.16; }
    } else if (style == 3u) { // an eye: the opening is the pupil
      let r = length(d2); let ap = open * 3.6; let a = atan2(d2.y, d2.x);
      let iris = smoothstep(ap + 1.7, ap + 1.5, r);
      let fib = 0.45 + 0.35 * step(0.5, fract(a * 11.0 / PI + hash11(floor(a * 22.0 / PI)) * 0.4)) + 0.2 * smoothstep(ap, ap + 1.6, r);
      let vein = step(0.93, noise3(vec3f(d2 * 2.2, 4.0)) + 0.32 * step(3.9, r) * noise3(vec3f(d2 * 7.0, 1.0)));
      m = Mat(mix(0.78 - vein * 0.4, fib, iris), select(WHITE, dr, false), VEIN_A, 0.0, 0.0, 0.7, vec2f(0.0), floor(d2 * 14.0));
      m.ramp = select(select(WHITE, VEIN_A, vein > 0.5), ACID, iris > 0.5);
      m.emit = iris * 0.35 * fib;
    } else {
      let r = length(d2); let a = atan2(d2.y, d2.x);
      let blade = (a + open * 1.4 + r * 0.16) / TAU * 8.0; let f = fract(blade);
      uv = vec2f(f, r * 0.22); scale = 5.0;
      m = material(21u, uv, foot / 5.0 / facing); m.ramp2 = dr;
      m.albedo *= 0.55 + 0.45 * step(0.05, f);
      o.line = select(0.0, 1.0, f < 0.03 + foot * 0.2);
      if (style == 4u) { // white light leaks around the opening
        m.emit += smoothstep(1.4, 0.0, r - U.exitAperture) * step(0.001, U.exitAperture) * 2.0;
      }
    }
  } else if (kind == K_GLASS) {
    // Glass pipe with color moving through it, always toward the reactor.
    let x = (s - U.flow) * 0.55; let cell = floor(x); let f = fract(x);
    let full = step(U.dry, hash11(cell + 3.0));
    let body = smoothstep(0.0, 0.12, f) * smoothstep(0.92, 0.72, f) * full;
    let core = pow(facing, 1.5); let pl = pulseAt(s);
    let rim = pow(1.0 - facing, 3.0);
    m = Mat(0.35, STEEL, VEIN_A + u32(hash11(cell) * 3.0) % 3u, body, 0.0, 1.0, vec2f(0.0), floor(vec2f(s, facing) * 16.0));
    o.emit = body * (0.35 + 1.0 * core + 1.5 * pl.x) * (1.0 - 0.6 * U.gfx) * U.title.y + rim * 0.05;
    o.id = 0.70;
  } else if (kind == K_LAMP) {
    var lv = dyn[si].y; let which = h.s.wall == 0u; let lp = select((*S).lampB, (*S).lampA, which);
    let l = (p - lp.xyz); let face = select(abs(n.x) > 0.6 || abs(n.z) > 0.8, n.y < -0.5, which);
    let r = select((*S).lampRamp.y, (*S).lampRamp.x, which);
    let grid = step(0.12, fract(select(l.y, l.x, which) * 4.0));
    m = Mat(0.5, STEEL, r, select(0.0, 1.0, face), 0.0, 0.4, vec2f(0.0), floor(l.xy * 16.0));
    o.emit = select(0.0, 2.6 * grid + 0.4, face) * lv;
    o.id = 0.74;
  } else { // frames, beams, pipes, cables, collars
    let q = p; let a = abs(n);
    if (a.x > a.y && a.x > a.z) { uv = vec2f(q.z, -q.y); tu = vec3f(0, 0, 1); tv = vec3f(0, -1, 0); }
    else if (a.y > a.z) { uv = q.xz; tu = vec3f(1, 0, 0); tv = vec3f(0, 0, 1); }
    else { uv = vec2f(q.x, -q.y); tu = vec3f(1, 0, 0); tv = vec3f(0, -1, 0); }
    uv /= 5.0; scale = 5.0;
    var mid = 20u;
    if (kind == K_COLLAR) { mid = 9u; }
    if (kind == K_BEAM) { mid = 23u; }
    if (kind == K_CABLE) { m = Mat(0.16, STEEL, STEEL, 0.0, 0.0, 0.3, vec2f(0.0), floor(uv * 128.0)); }
    else if (kind == K_PIPE) { m = Mat(0.55, RUST, RUST, 0.0, 0.0, 0.5, vec2f(0.0), floor(uv * 128.0)); }
    else { m = material(mid, uv, foot / 5.0 / facing); }
    o.id = 0.78 + f32(kind) * 0.012;
  }

  let noTex = (F.flags & (STRIP_TEX | GRAPHIC)) != 0u;
  if (noTex) { m.albedo = 0.55; m.tilt = vec2f(0.0); if (kind == K_WALL) { m.mask = step(0.5, m.mask) * f32(!gfx); } }
  let geo = n;
  n = normalize(n - (tu * m.tilt.x + tv * m.tilt.y) * smoothstep(0.30, 0.03, foot));

  // Damp floors catch light.
  var gloss = m.gloss;
  if (U.wet > 0.0 && kind == K_WALL && geo.y > 0.5) {
    gloss = mix(gloss, 1.0, U.wet * smoothstep(0.45, 0.62, noise3(vec3f(p.xz * 0.45 + (*S).seed * 9.0, 0.0))));
  }
  let ao = saturate(0.35 + 0.9 * min(map(si, p + geo * 0.35).d / 0.35, 1.0) * 0.45 + 0.35 * min(map(si, p + geo * 1.1).d / 1.1, 1.0));
  var l = Lit(F.ambient * m.albedo * (0.7 + 0.3 * geo.y), 0.0, 255u);
  lamps(&l, si, p, n, v, m.albedo, gloss, h.T < 60.0);
  l.lum *= ao; l.tintLum *= ao;

  // Lights carried by the camera and explosions live in unfolded camera space.
  let pc = F.camPos + normalize(viewRay(g_px)) * h.T; let nc = h.M * n; let vc = normalize(F.camPos - pc);
  let hd = pc - F.shipPos; let hr = length(hd); let hl = hd / max(hr, 0.01);
  let cone = smoothstep(0.80, 0.97, dot(hl, F.shipFwd));
  let hot = cone * cone * F.headlight * 26.0 / (12.0 + hr * hr * 0.35);
  let sp = pow(max(dot(nc, normalize(vc - hl)), 0.0), mix(12.0, 60.0, gloss)) * gloss * 1.4;
  litAdd(&l, hot * (max(dot(nc, -hl), 0.0) + sp) * m.albedo * (0.6 + 0.4 * ao), WHITE, 0.0);
  for (var i = 0u; i < F.lightCount; i++) {
    let q = lights[i]; if (q.meshOnly > 0.5) { continue; }
    let a = lightAt(q, pc).x; if (a < 0.0005) { continue; }
    let L = normalize(q.pos - pc);
    litAdd(&l, a * max(dot(nc, L), 0.0) * m.albedo * (0.5 + 0.5 * ao), q.ramp, 0.9);
  }
  o.l = l; o.n = nc;
  o.ramp = select(m.ramp, m.ramp2, m.mask > 0.5);
  o.emit += m.emit * mix(0.35, 1.0, dyn[si].y) * 1.4;
  o.emit += dyn[si].z * m.albedo;
  if (U.white > 0.0 && ((*S).flags & F_YARD) != 0u && kind != K_DOOR) { o.emit += U.white * 6.0; o.n = vec3f(0.0, 0.0, 1.0); o.id = 0.5; o.line = 0.0; }
  if (noTex && !gfx) { o.emit *= 0.6; }
  // At escape speed anything bright beside the ship would strobe, so light sources fade as we pass them.
  if (U.title.w > 0.0 && ((*S).flags & F_YARD) == 0u) { o.emit *= mix(0.12, 1.0, smoothstep(5.0, 20.0, h.T)); }

  if ((F.flags & 16u) != 0u && kind == K_WALL) { // 4 colors: flat grays, with the fire still burning
    let id = (*S).mats[h.s.wall];
    let v = poster(h.s.wall, s, h.s.w, 8.0, transpose(cam3()) * (h.M * geo), h.T, id <= 2u || id >= 15u, true);
    o.l = Lit(0.0, 0.0, 255u); o.emit = max(ink(v * 0.94), o.emit * 3.6);
  }
  if (gfx) { // flat poster fills replace the lighting
    var v = 0.0;
    if (kind == K_WALL) {
      var width = 8.0; let id = (*S).mats[h.s.wall];
      v = poster(h.s.wall, s, h.s.w, width, transpose(cam3()) * (h.M * geo), h.T, id <= 2u || id >= 15u, false);
    } else if (kind == K_FRAME) { v = 0.0; }
    else if (kind == K_LAMP) { v = 1.0; }
    else if (kind == K_GLASS || kind == K_PIPE) { v = select(0.0, 0.9, dot(h.M * geo, vec3f(0.0, 0.8, -0.6)) > 0.35); }
    else if (kind == K_DOOR) { v = select(0.0, 1.0, m.emit > 1.2); }
    if (((*S).flags & F_YARD) == 0u || kind == K_DOOR) { o.l = Lit(0.0, 0.0, 255u); o.emit = ink(v); }
  }

  // Surface-anchored halftone for the 2-color section. The cell size follows distance in powers of two.
  if (gfx) {
    var a = edgeAnchor; if (kind != K_WALL) { a = uv * scale; }
    let cell = exp2(floor(log2(max(foot / facing, 0.004) * 2.2)));
    let c = vec2u(vec2i(floor(a / cell)) + 4096); let x = c.x ^ c.y; let y = c.y;
    let b = ((x & 1u) << 3u) | ((y & 1u) << 2u) | (x & 2u) | ((y & 2u) >> 1u);
    o.th = (f32(b) + 0.5) / 16.0; o.flags |= FLAG_ANCHOR;
  }
  return o;
}

var<private> g_px: vec2f;
fn cam3() -> mat3x3f { return mat3x3f(F.camRight, F.camUp, F.camFwd); }

struct FO { @location(0) lum: vec4f, @location(1) idx: vec4u, @location(2) nrm: vec4f, @builtin(frag_depth) depth: f32 }
@fragment fn fs(v: VO) -> FO {
  g_px = v.pos.xy;
  let rd = normalize(viewRay(v.pos.xy));
  var w: Walk; var T0 = 0.0;
  if (!start(rd, &w, &T0)) { discard; }
  var h = trace(w, T0, 320.0, 110);
  var pool = Pool(false, h, vec3f(0.0), 0.0, 0.0); // scene 4: water and clear ice mirror the room
  if (h.ok && (h.s.kind == K_WATER || h.s.kind == K_LOW)) {
    pool = poolAt(h); if (pool.on) { h = trace(Walk(h.seg, h.p + vec3f(0.0, 0.02, 0.0), pool.rd, h.M), h.T, 320.0, 80); }
  }
  if (!h.ok) { return FO(vec4f(0.0, 0.0, 0.0, 320.0), vec4u(0u, 0u, 0u, 0u), vec4f(0.5, 0.5, 0.0, 0.0), deviceDepth(320.0)); }
  var s = shade(h);
  if (h.s.kind >= K_NEON) { s.flags |= roomPalette(h.seg); if (keepsColor(h.s.kind)) { s.l.tintLum *= 0.12; } }
  if (pool.on) { s = poolShade(pool, s, h.T); h.T = pool.h.T; }
  var b = s.l.lum + s.emit;
  if ((F.flags & STRIP_LIGHT) != 0u) { b = 0.32; }
  if ((F.flags & STRIP_SURF) != 0u) { b = 0.0; }
  let tint = litWeight(s.l) * (1.0 - saturate(s.emit / max(b, 1e-4)));
  return FO(vec4f(b, s.emit, tint, h.T), vec4u(s.ramp, s.l.tintRamp & 15u, s.flags, u32(clamp(s.th, 0.0, 0.999) * 256.0)),
            vec4f(octEncode(s.n), s.id, s.line * U.gfx), deviceDepth(h.T * dot(rd, F.camFwd)));
}
