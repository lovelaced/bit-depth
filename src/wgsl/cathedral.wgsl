// The second world of bars 64-71: a nave grown out of ribs, membranes and a spine.
// Only brightness leaves this shader. The palette for the low four bits of the index gives it color.
//
// Space: x across, y up, z along the nave, in meters, with the camera path near x = 0 and y = 0 at bar 64.
// The nave bends sideways with the route. The floor is still water, drawn by folding space at its
// surface: a ray that goes under simply keeps marching through the mirrored nave.
//#include "gbuffer"

struct NaveU {
  toR: vec4f, toU: vec4f, toF: vec4f, // camera space to nave space: rows, w = offset
  axis: vec4f,                        // center line: x = a + b * g((z - c) * d)
  sun: vec4f,                         // direction toward the sun, strength
  end: vec4f,                         // z of the far wall, pupil 0..1, unused, bay number of flare[0]
  pulses: array<vec4f, 8>,            // z, strength, width along the spine
  flare: array<vec4f, 8>,             // extra light per bay: left side 0-15, right side 16-31
}
@group(1) @binding(0) var<uniform> N: NaveU;

const WATER = -9.0;
const HALF = 12.5;    // half width where the vault springs
const SPRING = 4.0;   // height where the vault springs
const RISE = 21.0;    // from there to the top
const C_UP = 11.39;   // the cross-section is two arcs per side: centers at x = -C, y = SPRING
const C_LOW = 27.0;
const BAY = 18.0;     // one rib pair every two beats at 24 m/s
const LEAN = -7.0;    // ribs sweep toward us as they rise

const BEAM_STEPS = 40;

const M_WALL = 0u; const M_RIB = 1u; const M_LIP = 2u; const M_SPINE = 3u;

struct Hit { d: f32, m: u32 }

fn axisX(z: f32) -> f32 { let t = (z - N.axis.z) * N.axis.w; return N.axis.x + N.axis.y * t / sqrt(1.0 + t * t); }
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }

/** The window outline: an almond, pointed at both ends. zc: meters from the middle of the bay. */
fn windowD(zc: f32, y: f32) -> f32 {
  let c = select(4.2, 17.0, y > 0.0);
  return length(vec2f(zc + c, y)) - (5.4 + c);
}
fn leaned(z: f32, y: f32) -> f32 { let u = saturate((y - SPRING) / RISE); return z - LEAN * u * u; }

fn nave(p: vec3f) -> Hit {
  let y = WATER + abs(p.y - WATER);
  let x = abs(p.x - axisX(p.z));
  let up = y > SPRING;
  let c = select(C_LOW, C_UP, up);
  let dr = HALF + c - length(vec2f(x + c, y - SPRING)); // meters inside the shell
  if (dr > 5.5) { return Hit(dr - 4.2, M_WALL); }
  let u = saturate((y - SPRING) / RISE);
  let z = p.z - LEAN * u * u;
  let sz = z - BAY * round(z / BAY); let ds = abs(sz);
  let wd = windowD(BAY * 0.5 - ds, y);

  // Shell: windows and webs billow outward.
  var o = Hit(dr + 1.1 * smoothstep(0.0, -3.2, wd), M_WALL);

  // Columns: fluted, slowly twisting, with roots at the waterline.
  let foot = exp(-(y - WATER) * 0.30);
  let tp = mix(1.2, 0.85, u) + 0.8 * foot;
  let q = vec2f(sz, dr - 0.9); let a = atan2(q.x, q.y);
  var rib = length(q * vec2f(1.0, 0.62)) - tp * (1.0 + 0.11 * cos(6.0 * a + y * 0.30));
  // Each column opens into a fan that carries the vault.
  if (up) {
    let w = BAY * 0.5 * u * (1.6 - 0.6 * u);
    rib = smin(rib, length(vec2f((ds - w) * 0.85, dr - 0.3)) - mix(0.7, 0.5, u), 1.2);
  }
  let lip = length(vec2f(wd, dr - 0.05)) - 0.34;
  if (lip < o.d) { o = Hit(lip, M_LIP); }
  if (rib < o.d + 0.25) { o = Hit(smin(rib, o.d, 0.6), select(o.m, M_RIB, rib < o.d)); }

  // The spine: a vertebra where every rib lands.
  if (y > SPRING + RISE - 8.0) {
    let zz = p.z - LEAN; let dz = zz - 4.5 * round(zz / 4.5);
    let h = y - (SPRING + RISE - 1.3);
    let cord = length(vec2f(x, h)) - 0.8;
    let body = length(vec3f(x * 0.62, h, dz * 1.15)) - 1.6;
    let k = saturate(-h / 3.2); // process pointing down
    let thorn = length(vec3f(x, h + 3.2 * k, dz + 1.2 * k * k)) - mix(0.95, 0.30, k);
    let s = smin(smin(cord, body, 0.8), thorn, 0.8);
    if (s < o.d) { o = Hit(s, M_SPINE); }
  }
  o.d *= 0.86;
  return o;
}
fn naveN(p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy * nave(p + k.xyy * e).d + k.yyx * nave(p + k.yyx * e).d
                 + k.yxy * nave(p + k.yxy * e).d + k.xxx * nave(p + k.xxx * e).d);
}

/** Sunlight at a point: follow the ray to the right wall and see whether it passes a window. */
fn sunAt(p: vec3f, soft: f32) -> f32 {
  // Patches of sun on the bone are placed for a lower sun than the beams, so they climb to eye level.
  let L = N.sun.xyz * vec3f(1.0, 0.62, 1.0); let t = (axisX(p.z) + 12.0 - p.x) / L.x;
  let h = p + L * max(t, 0.0);
  let z = leaned(h.z, h.y); let ds = abs(z - BAY * round(z / BAY));
  return smoothstep(soft, -soft, windowD(BAY * 0.5 - ds, h.y) + 0.5);
}
/**
 * The same for the air, where the light should read as separate beams: only every other window faces
 * the open sky, and its veins split the light into three bars.
 */
fn beamAt(p: vec3f) -> f32 {
  let L = N.sun.xyz; let h = p + L * max((axisX(p.z) + 12.0 - p.x) / L.x, 0.0);
  let z = leaned(h.z, h.y); let k = i32(round(z / BAY - 0.5));
  if ((k & 1) != 0) { return 0.0; }
  let zc = abs(z - BAY * (f32(k) + 0.5));
  let bar = abs(fract((h.y + 1.0) / 5.0) - 0.5) * 5.0; // 0 in the gaps' middle .. 2.5 in the bars' middle
  return smoothstep(0.3, -0.9, windowD(zc, h.y) + 1.0) * smoothstep(0.35, 1.1, bar) * smoothstep(-2.5, 0.0, h.y);
}
fn flareAt(z: f32, right: bool) -> f32 {
  let i = i32(floor(z / BAY)) - i32(N.end.w);
  if (i < 0 || i > 15) { return 0.0; }
  let k = u32(i) + select(0u, 16u, right);
  return N.flare[k >> 2u][k & 3u];
}

/**
 * Veins of a window membrane: a midrib, side veins that climb away from it, and cross veins between
 * them. zc: meters from the midrib. Returns distance to the nearest vein in meters, and the brightness
 * of the cell. Both halves are mirror images, as in a leaf.
 */
fn tracery(zc: f32, y: f32) -> vec2f {
  let g = (y - 0.75 * zc - 0.05 * zc * zc) / 2.3; let row = floor(g); let fy = fract(g);
  let shift = 0.5 * fract(row * 0.5) * 2.0 + hash11(row + 3.0) * 0.3;
  let size = 1.15 + 0.5 * zc / 5.0;
  let c = zc / size + shift; let col = floor(c); let fx = fract(c);
  let dy = min(fy, 1.0 - fy) * 2.3 * 0.76; var dx = min(fx, 1.0 - fx) * size * 0.93;
  dx = min(dx, zc * 1.0 + 0.02);
  // Rounded corners: the veins widen where they meet.
  let k = 0.35; let h = max(k - abs(dx - dy), 0.0) / k;
  return vec2f(min(dx, dy) - h * h * k * 0.25, hash21(vec2f(row * 1.7 + 0.3, col * 2.3 + 0.7)));
}

fn pupilR() -> f32 { return mix(0.55, 5.0, N.end.y); }
/** The far wall: a rose window. q in meters from its center. Its middle can open like a pupil. */
fn rose(q: vec2f, px: f32) -> f32 {
  let r = length(q); let a = atan2(q.x, q.y);
  let e = max(px, 0.08);
  // Rings of petals: inner radius, outer radius, count, offset.
  let rings = array<vec4f, 4>(vec4f(1.5, 5.2, 8.0, 0.0), vec4f(4.4, 7.7, 16.0, 0.5), vec4f(7.9, 9.7, 32.0, 0.0), vec4f(9.9, 11.4, 32.0, 0.5));
  let light = array<f32, 4>(1.35, 1.05, 0.8, 0.55);
  var v = 0.0;
  for (var i = 0; i < 4; i++) {
    let g = rings[i]; let t = (r - g.x) / (g.y - g.x);
    if (t < 0.0 || t > 1.0) { continue; }
    let s = abs(fract(a / TAU * g.z + g.w) - 0.5) * TAU / g.z * r; // meters from the petal's axis
    let full = PI / g.z * r - 0.17;                                 // half of the room there is
    let shape = select(sqrt(max(1.0 - pow(2.0 * t - 1.0, 2.0), 0.0)), pow(sin(PI * pow(t, 1.35)), 0.7), i < 2);
    v = max(v, smoothstep(-e, e, full * shape - s) * light[i]);
  }
  let open = pupilR();
  v *= smoothstep(-e, e, r - open);
  v = max(v, smoothstep(-e, e, min(open + 0.75 - r, r - open)) * 1.5);
  return v;
}
fn bayer(p: vec2u) -> f32 { // 4 x 4 ordered pattern, offset from the one the quantizer uses
  let x = p.y ^ p.x; let y = p.x;
  return (f32(((x & 1u) << 3u) | ((y & 1u) << 2u) | (x & 2u) | ((y & 2u) >> 1u)) + 0.5) / 16.0;
}

struct Out { @location(0) lum: vec4f, @location(1) idx: vec4u, @location(2) nrm: vec4f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { // depth 0 = infinitely far: hidden by the cockpit
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> Out {
  let M = mat3x3f(N.toR.xyz, N.toU.xyz, N.toF.xyz); // columns are the rows of the transform
  let ro = F.camPos * M + vec3f(N.toR.w, N.toU.w, N.toF.w);
  let rd0 = normalize(viewRay(pos.xy)) * M;
  let px = F.tanX * F.invRes.x;
  let L = N.sun.xyz;
  let zE = N.end.x;

  // March. The direction picks up a ripple once, where the ray enters the water.
  var p = ro; var rd = rd0; var T = 0.0; var h = Hit(1e9, M_WALL); var wet = false; var hitWall = false; var fres = 1.0;
  for (var i = 0; i < 96; i++) {
    if (!wet && p.y < WATER) {
      wet = true;
      fres = mix(0.35, 0.95, pow(1.0 - abs(rd.y), 3.0));
      let k = 0.030 / (1.0 + T * 0.02); let w = p.xz; let s = F.song;
      rd = normalize(rd + vec3f(sin(w.x * 0.9 + w.y * 0.35 + s * 0.9) * k * 0.6, 0.0, 0.0)
                        + vec3f(0.0, (sin(w.y * 1.7 + s * 1.3 + sin(w.x * 0.4) * 2.0) + sin(w.y * 3.1 - s * 1.1 + w.x * 0.7) * 0.6) * k, 0.0));
    }
    h = nave(p);
    if (h.d < 0.004 + px * T) { break; }
    var st = max(h.d, 0.02);
    if (rd.z > 0.0 && p.z + rd.z * st > zE) { st = (zE - p.z) / rd.z; p += rd * st; T += st; hitWall = true; break; }
    if (!wet && rd.y < 0.0) { st = min(st, max((WATER - p.y) / rd.y, 0.0) + 0.01); }
    p += rd * st; T += st;
    if (T > 420.0) { break; }
  }
  let y = WATER + abs(p.y - WATER);
  let foot = px * 2.0 * T;
  let x = p.x - axisX(p.z);
  let right = x > 0.0;
  var b = 0.0; var pupil = 1.0; var n = vec3f(0.0, 0.0, -1.0);
  let q3 = vec3f(p.x, y, p.z);

  if (hitWall) {
    let q = vec2f(x, y - 9.0); let v = rose(q, foot);
    b = 0.10 + v * 3.2;
    pupil = 1.0 - 0.97 * smoothstep(-0.2, 0.2, pupilR() - length(q)); // nothing shines through it, not even haze
  } else {
    n = naveN(p, 0.01 + foot * 0.4); if (p.y < WATER) { n.y = -n.y; }
    let lz = leaned(p.z, y); let k = round(lz / BAY); let ds = abs(lz - BAY * k); let wd = windowD(BAY * 0.5 - ds, y);
    let u = saturate((y - SPRING) / RISE);
    let day = mix(0.55, 1.35, smoothstep(-1.5, 1.5, x)); // the sun stands on the right
    let fl = flareAt(lz, right);
    let rim = pow(1.0 - saturate(dot(n, -rd)), 3.0);
    if (h.m == M_WALL) {
      // Light comes through. Cells fade to their mean where they get smaller than a few pixels.
      let fade = smoothstep(0.75, 0.2, foot);
      if (wd < 0.0) {
        let c = tracery(BAY * 0.5 - ds, y);
        let vein = mix(0.84, smoothstep(0.02, 0.02 + max(foot * 1.2, 0.05), c.x - 0.05 - 0.10 * smoothstep(-2.0, 0.0, wd)), fade);
        let tone = mix(0.60, 0.22 + floor(c.y * 4.0) * 0.26, fade);
        let edge = smoothstep(0.0, -1.4, wd);
        b = day * vein * tone * mix(0.45, 1.2, edge) * (1.0 + 1.6 * fl);
      } else {
        // The webs of the vault are thin skin with the sky behind it.
        let thin = smoothstep(0.05, 0.75, u);
        let grain = 0.8 + 0.2 * step(0.35, fract(u * 9.0 + 0.15 * sin(ds * 1.4))) * fade;
        b = day * mix(0.05, 0.36, thin) * grain;
      }
    } else {
      // Bone. Growth rings run around it, and it curves away into the dark.
      let ring = 0.72 + 0.28 * max(step(0.3, fract(y * 0.9 + ds * 0.35 + 0.2 * sin(y * 0.7))), f32(h.m == M_SPINE)) * smoothstep(0.40, 0.08, foot);
      let albedo = select(0.75, 1.0, h.m == M_RIB) * ring;
      let sun = sunAt(q3 + n * 0.3, 0.5) * max(dot(n, L), 0.0) * N.sun.w;
      let nz = pow(saturate(n.z + 0.42), 2.0);      // the far window draws a bright edge around everything
      let side = max(-n.x * clamp(x * 0.5, -1.0, 1.0), 0.0); // facing across the nave
      let cavity = saturate(0.25 + nave(p + n * 0.7).d / 0.6);
      b = albedo * cavity * (0.006 + sun * 1.5 + 0.42 * nz + side * side * select(0.10, 0.06, right) + 0.04 * day * fl) + rim * rim * 0.16 * day;
      if (h.m == M_SPINE) {
        b += (0.05 + 0.10 * max(-n.y, 0.0)) * cavity * smoothstep(0.0, 40.0, T);
        for (var i = 0; i < 8; i++) { let g = N.pulses[i]; let e = (p.z - g.x) / max(g.z, 0.1); b += g.y * exp(-e * e) * 1.6; }
      }
    }
  }

  // Air. It turns pale toward the far window, and sunlight stands in it as shafts.
  let along = saturate((q3.z - ro.z) / max(zE - ro.z, 1.0));
  let haze = 0.025 * (1.0 - exp(-T * 0.02)) + 0.42 * along * along * along + 0.10 * along;
  var shaft = 0.0; let S = min(T, 90.0); let j = bayer(vec2u(pos.xy));
  for (var i = 0; i < BEAM_STEPS; i++) { // steps grow with distance
    let k = (f32(i) + j) / f32(BEAM_STEPS); let t = S * k * k;
    var q = ro + rd0 * t; q.y = WATER + abs(q.y - WATER);
    shaft += beamAt(q) * k * exp(-t * 0.022) * smoothstep(8.0, 34.0, t);
  }
  shaft *= 2.0 * S / f32(BEAM_STEPS) * 0.048 * N.sun.w * (0.75 + 0.6 * max(dot(rd0, L), 0.0));
  b = b * exp(-T * 0.0075) + haze + shaft;
  b *= pupil;
  if (wet) { b *= fres; }
  return Out(vec4f(b, 0.0, 0.0, T), vec4u(0u, 0u, 0u, 0u), vec4f(0.5, 0.5, 0.1, 0.0));
}
