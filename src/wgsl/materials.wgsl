//#include "materials_paint"
@group(0) @binding(0) var outTex: texture_storage_2d_array<rgba8unorm, write>;

fn m_rock_a() { let c = rockFace(4.0, 4.0, 0.44, 0.17, 0.62, 11.0); pebbles(9.0, 0.34, 5.0); }

fn m_rock_b() { // bedded slate: long broken slabs lying in tilted beds
  let sx = X; let sy = Y + zig(X, 4.0, 3.0) * 6.0;
  VS = vec2f(0.30, 1.0); let c = voro(sx + 0.5 + sy * 0.0, sy + zig(X, 16.0, 4.0) * 1.2, 3.0, 9.0, 0.9, 300.0); VS = vec2f(1.0); let k = hh(c.id.x, c.id.y, 301.0);
  let up = dot(c.dir, vec2f(-0.35, -0.94));
  var v = 0.30 + (k - 0.5) * 0.20 - c.off.y * 0.012; C = vec4f(dq(v, 14.0), 0.42 + 0.2 * k, 0.0, 0.0);
  let bed = md(sy + floor(k * 5.0), 4.0); if (bed < 1.0 && hh(floor(X / 11.0), floor(sy / 4.0), 302.0) > 0.45 && c.edge > 2.0) { C.x -= 0.06; }
  let gap = hh(c.id.x + c.nid.x, c.id.y + c.nid.y, 303.0) < 0.72;
  if (c.edge < 1.0) { if (gap) { C.x = 0.07; C.y = 0.2; } else { C.x -= 0.08; } }
  else if (c.edge < 2.1 && up > 0.2) { C.x += 0.24; } else if (c.edge < 3.4 && up > 0.5 && hh(floor(X / 4.0), c.id.y, 304.0) > 0.5) { C.x += 0.12; }
  else if (c.edge < 3.2 && up < -0.3) { C.x -= 0.10; }
  pebbles(9.0, 0.22, 31.0);
}

fn veinD(s: f32, y0: f32, amp: f32) -> vec2f { // distance to a jagged seam running along the wall
  let y = y0 + zig(X, 8.0, s) * amp + zig(X, 16.0, s + 1.0) * amp * 0.35;
  let w = 3.2 + zig(X, 16.0, s + 2.0) * 2.2 + 3.4 * max(0.0, zig(X, 4.0, s + 3.0));
  return vec2f(Y - y, w);
}
fn m_rock_vein() {
  let c = rockFace(4.0, 3.0, 0.36, 0.15, 0.66, 23.0); pebbles(9.0, 0.25, 6.0);
  let a = veinD(40.0, 56.0, 15.0); let b = veinD(50.0, 101.0, 9.0);
  var d = abs(a.x) - a.y; var side = a.x; var wv = a.y;
  let db = abs(b.x) - b.y * 0.55; if (db < d) { d = db; side = b.x; wv = b.y * 0.55; }
  // two short feeders join the seams
  let kink = zig(Y, 16.0, 45.0) * 3.0; let f1 = segD(20.0 + kink, 58.0, 34.0 + kink, 99.0) - 1.1 - 0.9 * abs(zig(Y, 16.0, 46.0)); let f2 = segD(88.0, 60.0, 74.0, 22.0) - 1.2 + clamp((38.0 - Y) * 0.08, 0.0, 1.2);
  let f = min(f1, f2); if (f < d) { d = f; side = X - 40.0; wv = 1.6; }
  if (d < 0.0) { // cut crystal: slanted facets, lit edge on top
    let fac = floor((X + Y * 0.6) / 6.0); let r = hh(fac, floor(side / 5.0), 60.0); let ph = md(X + Y * 0.6, 6.0);
    var v = 0.52 + r * 0.24 - side / max(wv, 1.0) * 0.12;
    if (ph < 1.0) { v += 0.20; } else if (ph > 4.6) { v -= 0.13; }
    if (d > -1.3) { v = select(0.36, 0.86, side < 0.0); }
    C = vec4f(clamp(dc(v, 12.0), 0.0, 0.98), 0.62, 0.34 + 0.4 * max(0.0, v - 0.55), 1.0);
  } else if (d < 1.4) { C.x = 0.07; C.y = 0.3; }
  else if (d < 4.5 && bay() < 0.55 - d * 0.10) { C.w = 1.0; C.z = 0.05; }
}

fn m_rock_ice() {
  let c = voro(X + zig(Y, 8.0, 70.0) * 2.0, Y, 3.0, 4.0, 0.95, 71.0);
  let a = hh(c.id.x, c.id.y, 72.0) * 6.283; let n = vec2f(cos(a), sin(a)); let s = dot(c.off, n);
  let m = select(-n, n, s > 0.0); let l = dot(m, vec2f(-0.6, -0.8));
  C = vec4f(dq(0.60 + 0.19 * l + (hh(c.id.x, c.id.y, 73.0) - 0.5) * 0.12, 12.0), 0.5 + 0.12 * l, 0.0, 0.0);
  let g = md(X + Y + hh(c.id.x, c.id.y, 74.0) * 90.0, 46.0); // reflected glints cross each shard on one diagonal
  if (g < 5.0 && l > -0.2 && c.edge > 3.0) { C.x += 0.18; } else if (g > 8.0 && g < 10.0 && l > -0.2 && c.edge > 3.0) { C.x += 0.12; }
  let hard = hh(c.id.x + c.nid.x, c.id.y + c.nid.y, 78.0) < 0.55; // only some joints are frosted white
  if (c.edge < 1.0) { if (hard) { C = vec4f(0.95, 0.6, 0.0, 1.0); } else { C.x += 0.2; } }
  else if (c.edge < 2.4) { C.x += select(-0.2, 0.08, dot(c.dir, vec2f(-0.6, -0.8)) > 0.0); }
  let k = voro(X, Y, 6.0, 7.0, 0.9, 75.0); // hairline fractures under the surface
  if (k.edge < 0.6 && c.edge > 3.0 && hh(k.id.x + k.nid.x, k.id.y + k.nid.y, 76.0) < 0.34) { C.x += 0.13; }
  pebbles(8.0, 0.14, 77.0);
}

fn m_riveted_steel() { // lapped boiler plate, two courses
  let row = floor(Y / 64.0); let ox = md(X + row * 40.0, N); let col = floor(ox / 64.0);
  let lx = md(ox, 64.0); let ly = md(Y, 64.0);
  steel(0.43 + (hh(col, row, 80.0) - 0.5) * 0.09, 81.0); scratches(11.0, 82.0);
  if (ly == 0.0 || lx == 0.0) { C.x += 0.2; } if (ly == 63.0 || lx == 63.0) { C = vec4f(0.10, 0.3, 0.0, 0.0); } if (ly == 62.0 || lx == 62.0) { C.x -= 0.12; }
  if (ly == 10.0) { C.x -= 0.10; } if (ly == 11.0) { C.x += 0.10; } // lap line
  let base = row * 64.0; let bx = X - lx;
  for (var i = 0.0; i < 8.0; i += 1.0) { rivet(bx + 4.0 + i * 8.0, base + 5.0); }
  for (var i = 1.0; i < 7.0; i += 1.0) { rivet(bx + 5.0, base + 9.0 + i * 8.0); }
  for (var i = 0.0; i < 16.0; i += 1.0) { if (hh(i, 1.0, 83.0) > 0.72) { drip(i * 8.0 + 4.0, 7.0, 16.0 + 30.0 * hh(i, 2.0, 83.0), 1.0 + 1.4 * hh(i, 3.0, 83.0), 0.8); }
    if (hh(i, 1.0, 84.0) > 0.76) { drip(i * 8.0 + 4.0, 71.0, 14.0 + 34.0 * hh(i, 2.0, 84.0), 1.0 + 1.2 * hh(i, 3.0, 84.0), 0.8); } }
  if (plate(76.0, 27.0, 105.0, 51.0, 0.50, 0.62)) { grime(0.05, 85.0); chips(76.0, 27.0, 105.0, 51.0, 86.0, 0.25); } // a repair patch
  rivet(79.0, 30.0); rivet(102.0, 30.0); rivet(79.0, 48.0); rivet(102.0, 48.0); rivet(90.0, 30.0); rivet(90.0, 48.0);
  drip(102.0, 53.0, 9.0, 1.0, 0.8);
}

fn seams() { if (X == 0.0 || Y == 0.0) { C.x += 0.18; } if (X == 127.0 || Y == 127.0) { C = vec4f(0.08, 0.3, 0.0, 0.0); } if (X == 126.0 || Y == 126.0) { C.x -= 0.13; } }

fn m_steel_panel_a() {
  steel(0.38, 90.0); seams();
  recess(8.0, 8.0, 119.0, 86.0, 0.24, 0.36);
  if (octo(13.0, 13.0, 114.0, 81.0, 13.0, 0.47, 0.6)) { grime(0.05, 91.0); }
  // pressed cross-braces
  for (var i = 0; i < 2; i++) {
    let x1 = select(104.0, 23.0, i == 1); let x0 = select(23.0, 104.0, i == 1);
    let d = segD(x0, 23.0, x1, 71.0); let s = (Y - 23.0) - (X - x0) * (48.0 / (x1 - x0));
    if (d < 4.0) { C.x = 0.53; if (d > 2.6) { C.x = select(0.31, 0.70, s < 0.0); } C.y = 0.68; }
  }
  if (octo(52.0, 36.0, 75.0, 58.0, 6.0, 0.55, 0.75)) { grime(0.04, 92.0); }
  if (octo(56.0, 40.0, 71.0, 54.0, 4.0, 0.24, 0.5)) { } bolt(63.0, 47.0, 0.5);
  bolt(24.0, 47.0, 0.46); bolt(103.0, 47.0, 0.46); bolt(63.0, 21.0, 0.46); bolt(63.0, 73.0, 0.46);
  drip(24.0, 51.0, 22.0, 1.6, 0.8); drip(103.0, 51.0, 15.0, 1.2, 0.8);
  // three access hatches
  for (var i = 0.0; i < 3.0; i += 1.0) {
    let x = 8.0 + i * 38.0;
    recess(x, 92.0, x + 35.0, 120.0, 0.18, 0.4);
    if (plate(x + 2.0, 94.0, x + 33.0, 118.0, 0.44 + hh(i, 1.0, 93.0) * 0.06, 0.6)) { grime(0.05, 94.0 + i); }
    let hx = select(x + 7.0, x + 4.0, i == 2.0); fill(hx, 104.0, hx + 8.0, 107.0, 0.16, 0.4); if (inR(hx, 105.0, hx + 7.0, 105.0)) { C.x = 0.68; }
    rivet(x + 6.0, 98.0); rivet(x + 29.0, 98.0); rivet(x + 6.0, 114.0); rivet(x + 29.0, 114.0);
  }
  stencil(0u, 101.0, 101.0, 2.0, 0.78, 0.0); stencil(7u, 109.0, 101.0, 2.0, 0.78, 0.0);
  chips(13.0, 13.0, 114.0, 81.0, 95.0, 0.12); scratches(9.0, 96.0);
}

fn conduit(x0: f32, w: f32, t: f32, s: f32) {
  if (X == x0 + w || X == x0 + w + 1.0) { C.x *= 0.45; }
  if (X < x0 || X >= x0 + w) { return; }
  C = vec4f(tube((X - x0 + 0.5) / w, t), 0.86, 0.0, 0.0);
  let y = md(Y + s, 64.0); // clamps
  if (y >= 26.0 && y <= 33.0) { C.x += 0.13; if (y == 26.0) { C.x += 0.12; } if (y == 33.0) { C.x -= 0.3; } if (y == 29.0) { C.x -= 0.12; } }
  if (y == 34.0) { C.x *= 0.6; }
}
fn m_steel_panel_b() {
  steel(0.36, 100.0); seams();
  recess(3.0, 0.0, 50.0, 127.0, 0.17, 0.3);
  conduit(6.0, 12.0, 0.46, 0.0); conduit(21.0, 9.0, 0.40, 22.0); conduit(33.0, 14.0, 0.50, 40.0);
  if (inR(33.0, 0.0, 46.0, 127.0) && md(Y + 6.0, 64.0) < 11.0) { C.w = 1.0; } // color-coded band
  // vent
  plate(56.0, 6.0, 121.0, 71.0, 0.46, 0.62); recess(61.0, 11.0, 116.0, 66.0, 0.06, 0.15);
  if (inR(62.0, 12.0, 115.0, 65.0)) { let y = md(Y - 12.0, 9.0); if (y < 6.0) { C.x = select(select(0.44 - y * 0.05, 0.68, y == 0.0), 0.16, y == 5.0); C.y = 0.5; } else { C.x = 0.05; } if (abs(X - 88.0) < 2.0) { C.x = select(0.5, 0.24, X > 88.0); if (X < 87.0) { C.x = 0.7; } C.y = 0.62; } }
  rivet(59.0, 9.0); rivet(118.0, 9.0); rivet(59.0, 68.0); rivet(118.0, 68.0);
  // junction box
  if (plate(64.0, 80.0, 107.0, 118.0, 0.50, 0.75)) { grime(0.05, 101.0); chips(64.0, 80.0, 107.0, 118.0, 102.0, 0.3); }
  recess(69.0, 85.0, 86.0, 96.0, 0.10, 0.6);
  if (inR(71.0, 87.0, 84.0, 94.0) && md(Y, 2.0) == 1.0 && X < 71.0 + 13.0 * hh(floor(Y / 2.0), 2.0, 103.0) + 3.0) { emit(0.8, 0.5); }
  bolt(97.0, 90.0, 0.5); fill(70.0, 103.0, 101.0, 104.0, 0.3, 0.7); fill(70.0, 108.0, 101.0, 109.0, 0.3, 0.7); fill(70.0, 113.0, 92.0, 114.0, 0.3, 0.7);
  if (inR(50.0, 98.0, 64.0, 105.0)) { C = vec4f(tube((Y - 97.5) / 8.0, 0.44), 0.8, 0.0, 0.0); if (X == 56.0) { C.x -= 0.2; } }
  drip(80.0, 120.0, 7.0, 2.0, 0.6); drip(100.0, 73.0, 6.0, 1.0, 0.7); scratches(6.0, 104.0);
}

fn led(x: f32, y: f32, on: bool) { if (inR(x, y, x + 1.0, y + 1.0)) { if (on) { emit(0.92, 0.95); } else { C = vec4f(0.22, 0.6, 0.0, 1.0); } } else if (inR(x - 1.0, y - 1.0, x + 2.0, y + 2.0)) { C.x = 0.12; C.w = 0.0; } }
fn m_tech_panel() {
  steel(0.36, 110.0); seams();
  // main screen, a wave over a grid
  plate(6.0, 6.0, 77.0, 60.0, 0.46, 0.66); recess(10.0, 10.0, 73.0, 56.0, 0.10, 0.45);
  if (inR(12.0, 12.0, 71.0, 54.0)) {
    C = vec4f(0.16, 0.45, 0.06, 1.0);
    if (md(X - 12.0, 10.0) == 5.0 || md(Y - 12.0, 10.0) == 5.0) { C.x = 0.30; C.z = 0.14; }
    let w = 33.0 + round(13.0 * sin((X - 12.0) * 0.21) * exp(-pow((X - 40.0) / 21.0, 2.0)) + zig(X, 32.0, 111.0) * 2.0);
    if (abs(Y - w) <= 1.0) { C.x = 0.95; C.z = 1.0; } else if (abs(Y - w) <= 3.0 && chk() < 0.5) { C.x = 0.52; C.z = 0.35; }
    if (Y > w + 3.0 && md(X, 3.0) == 0.0 && chk() < 0.5) { C.x = 0.36; C.z = 0.2; }
    if (X + Y < 36.0) { C.x += 0.07; }
  }
  // indicator bank
  plate(82.0, 6.0, 121.0, 60.0, 0.42, 0.62); recess(85.0, 9.0, 118.0, 34.0, 0.20, 0.5);
  for (var j = 0.0; j < 4.0; j += 1.0) { for (var i = 0.0; i < 5.0; i += 1.0) { led(88.0 + i * 6.0, 12.0 + j * 6.0, hh(i, j, 112.0) > 0.42); } }
  for (var i = 0.0; i < 5.0; i += 1.0) { // bar meters
    let x = 86.0 + i * 7.0; let top = 57.0 - floor(4.0 + 15.0 * hh(i, 7.0, 113.0));
    recess(x, 38.0, x + 4.0, 58.0, 0.10, 0.5); if (inR(x + 1.0, top, x + 3.0, 57.0) && md(Y, 2.0) == 1.0) { emit(0.85, 0.75); }
  }
  // keyboard deck
  plate(6.0, 66.0, 77.0, 96.0, 0.40, 0.7); recess(9.0, 69.0, 74.0, 93.0, 0.12, 0.55);
  if (inR(10.0, 70.0, 73.0, 92.0)) { let kx = floor((X - 10.0) / 8.0); let ky = floor((Y - 70.0) / 8.0); let x0 = 10.0 + kx * 8.0; let y0 = 70.0 + ky * 8.0;
    if (inR(x0, y0, x0 + 6.0, y0 + 6.0)) { C = vec4f(bevelTone(x0, y0, x0 + 6.0, y0 + 6.0, 0.50, 0.17), 0.72, 0.0, 0.0); let r = hh(kx, ky, 114.0); if (r > 0.80) { C.w = 1.0; C.x += 0.12; C.z = 0.45; } else if (inR(x0 + 2.0, y0 + 3.0, x0 + 4.0, y0 + 3.0)) { C.x -= 0.2; } } }
  // breaker switches and a data slot
  plate(82.0, 66.0, 121.0, 96.0, 0.44, 0.64);
  for (var i = 0.0; i < 4.0; i += 1.0) { let x = 85.0 + i * 9.0; recess(x, 70.0, x + 6.0, 91.0, 0.13, 0.5); let up = hh(i, 3.0, 115.0) > 0.4; let y = select(81.0, 72.0, up); plate(x + 1.0, y, x + 5.0, y + 8.0, 0.60, 0.85); if (inR(x + 2.0, y + 4.0, x + 4.0, y + 4.0)) { C.x = 0.25; } }
  // lower tray with cooling slots and wiring
  recess(6.0, 102.0, 121.0, 121.0, 0.12, 0.35);
  if (inR(8.0, 104.0, 60.0, 119.0) && md(X, 5.0) < 3.0) { C.x = select(0.38, 0.56, md(X, 5.0) == 0.0); C.y = 0.55; }
  for (var i = 0.0; i < 4.0; i += 1.0) { let y = 106.0 + i * 4.0 + round(1.6 * sin((X - 60.0) * 0.12 + i)); if (inR(64.0, 100.0, 119.0, 121.0) && (Y == y || Y == y + 1.0)) { C.x = select(0.30, 0.55, Y == y); C.w = select(0.0, 1.0, i == 1.0 || i == 2.0); C.y = 0.6; } }
  rivet(3.0, 3.0); rivet(124.0, 3.0); rivet(3.0, 124.0); rivet(124.0, 124.0); rivet(80.0, 99.0); scratches(4.0, 116.0);
}

fn spill(d: f32, reach: f32) { // painted light falling on the metal around a fixture
  let k = clamp(1.0 - d / reach, 0.0, 1.0);
  C.x = min(C.x + dq(k * k * 0.42, 10.0), 0.9); if (bay() < k * 1.25 - 0.1) { C.w = 1.0; }
}
fn m_light_strip() {
  steel(0.34, 120.0); let lx = md(X, 64.0); let bx = X - lx;
  if (Y == 0.0) { C.x += 0.18; } if (Y >= 126.0) { C.x -= 0.15; }
  if (lx == 0.0) { C.x += 0.16; } if (lx == 63.0) { C.x = 0.09; }
  recess(bx + 5.0, 8.0, bx + 58.0, 30.0, 0.29, 0.42); recess(bx + 5.0, 97.0, bx + 58.0, 119.0, 0.29, 0.42);
  if (inR(bx + 9.0, 14.0, bx + 54.0, 24.0) && md(Y - 14.0, 4.0) < 2.0) { C.x = select(0.10, 0.45, md(Y - 14.0, 4.0) == 1.0); }
  if (inR(bx + 9.0, 103.0, bx + 54.0, 113.0) && md(Y - 103.0, 4.0) < 2.0) { C.x = select(0.10, 0.45, md(Y - 103.0, 4.0) == 1.0); }
  spill(max(0.0, abs(Y - 63.5) - 22.0), 44.0);
  if (Y >= 42.0 && Y <= 85.0) { // housing
    C = vec4f(0.50, 0.75, 0.0, 0.0); if (Y == 42.0) { C.x = 0.78; } if (Y == 85.0) { C.x = 0.2; } grime(0.04, 121.0);
    if (Y >= 48.0 && Y <= 79.0) { C.x = select(0.62, 0.22, Y < 50.0); C.w = 1.0; C.y = 0.55; C.z = 0.12;
      if (Y > 77.0) { C.x = 0.72; }
      let y = abs(Y - 63.5); if (y < 12.0) { emit(select(0.80, 1.0, y < 8.0), select(0.62, 1.0, y < 8.0)); if (y > 10.0) { C.x = 0.62; C.z = 0.35; } }
    }
    let c = md(X + 8.0, 32.0); // guard bars
    if (c < 5.0) { C = vec4f(select(select(0.40, 0.70, c == 0.0), 0.18, c == 4.0), 0.92, 0.0, 0.0); }
    if (c == 5.0) { C.x *= 0.7; C.z *= 0.6; }
  }
  if (Y == 86.0 || Y == 87.0) { C.x *= 0.5; }
  for (var i = 0.0; i < 4.0; i += 1.0) { rivet(i * 32.0 + 8.0 - 8.0 + 2.0, 45.0); rivet(i * 32.0 + 2.0, 82.0); }
}
fn m_light_square() {
  steel(0.34, 130.0); seams();
  for (var i = 0.0; i < 4.0; i += 1.0) { let cx = select(8.0, 119.0, i == 1.0 || i == 3.0); let cy = select(8.0, 119.0, i >= 2.0); bolt(cx, cy, 0.46); }
  recess(16.0, 16.0, 111.0, 111.0, 0.26, 0.40);
  let d = max(abs(X - 63.5), abs(Y - 63.5)); spill(max(0.0, d - 34.0), 34.0);
  if (octo(27.0, 27.0, 100.0, 100.0, 8.0, 0.52, 0.8)) { grime(0.04, 131.0); }
  if (d < 32.0) { C = vec4f(0.24, 0.6, 0.1, 1.0); let qx = abs(X - 63.5); let qy = abs(Y - 63.5);
    if (qx > 3.0 && qy > 3.0 && d < 30.0) { let e = min(min(qx - 3.0, qy - 3.0), 30.0 - d); let r = length(vec2f(qx - 16.0, qy - 16.0));
      let v = select(select(0.74, 0.86, e > 1.0), 1.0, r < 12.0 || (r < 15.0 && chk() < 0.5)); emit(v, v * v); }
    else if (d < 30.0) { C = vec4f(select(0.42, 0.62, (X - 63.5 < -2.0 && qx < 4.0) || (Y - 63.5 < -2.0 && qy < 4.0)), 0.85, 0.0, 0.0); } }
  bolt(33.0 - 2.0, 63.0, 0.5); bolt(98.0 - 2.0, 63.0, 0.5); bolt(63.0, 31.0, 0.5); bolt(63.0, 96.0, 0.5);
}

fn m_grate() {
  C = vec4f(0.07, 0.10, 0.0, 0.0); // the dark below, with a pipe crossing it
  if (Y > 34.0 && Y < 50.0) { C.x = tube((Y - 34.0) / 16.0, 0.16) * 0.8; } if (Y > 88.0 && Y < 97.0) { C.x = tube((Y - 88.0) / 9.0, 0.17) * 0.8; }
  let lx = md(X, 64.0); let ly = md(Y, 64.0);
  let gx = md(lx - 4.0, 8.0); let gy = md(ly - 4.0, 8.0);
  if (gy < 3.0) { C = vec4f(select(select(0.44, 0.66, gy == 0.0), 0.20, gy == 2.0), 0.5, 0.0, 0.0); }
  if (gx < 2.0) { C = vec4f(select(0.34, 0.60, gx == 0.0), 0.56, 0.0, 0.0); if (gy == 0.0) { C.x = 0.76; } }
  if (lx < 4.0 || lx > 59.0 || ly < 4.0 || ly > 59.0) {
    C = vec4f(0.46, 0.7, 0.0, 0.0); grime(0.05, 140.0);
    if (lx == 0.0 || ly == 0.0) { C.x = 0.68; } if (lx == 63.0 || ly == 63.0) { C.x = 0.10; }
    if (((lx == 59.0 + 1.0) && ly > 3.0 && ly < 60.0) || (ly == 60.0 && lx > 3.0 && lx < 60.0)) { C.x = 0.62; }
    if ((lx == 3.0 && ly > 3.0 && ly < 60.0) || (ly == 3.0 && lx > 3.0 && lx < 60.0)) { C.x = 0.26; }
  }
  let bx = X - lx; let by = Y - ly; rivet(bx + 1.0 + 1.0, by + 2.0); rivet(bx + 61.0, by + 2.0); rivet(bx + 2.0, by + 61.0); rivet(bx + 61.0, by + 61.0);
  let ru = vn(7.0, 7.0, 141.0); if (C.y > 0.4 && ru > 0.80 && bay() < (ru - 0.76) * 5.0) { C.w = 1.0; C.x = max(C.x, 0.42); }
}

fn m_hazard() {
  let s = md(X + Y, 32.0); let yel = s < 16.0;
  C = vec4f(select(0.15, 0.68, yel), 0.5, 0.0, select(0.0, 1.0, yel)); if (s == 0.0) { C.x += 0.1; } if (s == 15.0) { C.x -= 0.14; }
  grime(0.06, 150.0);
  let w = vn(9.0, 9.0, 151.0) * 0.6 + vn(26.0, 26.0, 152.0) * 0.4; // paint worn through to steel
  if (w > 0.72) { C = vec4f(0.42, 0.44, 0.0, 0.0); if (w < 0.745) { C.x = 0.60; } }
  if (md(Y, 64.0) == 63.0 || md(X, 64.0) == 63.0) { C = vec4f(0.07, 0.3, 0.0, 0.0); } if (md(Y, 64.0) == 0.0 || md(X, 64.0) == 0.0) { C.x = min(C.x + 0.2, 0.92); }
  for (var i = 0.0; i < 2.0; i += 1.0) { for (var j = 0.0; j < 2.0; j += 1.0) { bolt(i * 64.0 + 7.0, j * 64.0 + 7.0, 0.44); bolt(i * 64.0 + 56.0, j * 64.0 + 56.0, 0.44); bolt(i * 64.0 + 56.0, j * 64.0 + 7.0, 0.44); bolt(i * 64.0 + 7.0, j * 64.0 + 56.0, 0.44); } }
  drip(56.0, 12.0, 24.0, 2.0, 0.0); drip(71.0, 76.0, 28.0, 2.4, 0.0); drip(7.0, 76.0, 14.0, 1.4, 0.0); scratches(8.0, 153.0);
}

// Doors: the tile is a pair of leaves meeting at x = 64. Everything mirrors except the light.
fn doorBase(kind: u32) {
  let mx = select(127.0 - X, X, X < 64.0); // 0 at the jamb, 63 at the seam
  let lit = select(-1.0, 1.0, X < 64.0);
  steel(0.40, 160.0);
  if (Y < 2.0 || mx < 2.0) { C.x = 0.60; } if (Y > 125.0) { C.x = 0.14; }
  recess(6.0, 6.0, 121.0, 121.0, 0.20, 0.36);
  // each leaf is a heavy slab with a corner cut toward the hub
  let e = min(min(mx - 8.0, 62.0 - mx), min(Y - 8.0, 119.0 - Y)); let hub = length(vec2f(X - 63.5, Y - 63.5));
  let k = min(e, hub - 27.0);
  if (k >= 0.0) {
    C = vec4f(0.47, 0.66, 0.0, 0.0); grime(0.05, 161.0);
    if (k < 2.0) {
      let up = (Y - 8.0) == e || (hub - 27.0 < e && Y > 63.5); let dn = (119.0 - Y) == e || (hub - 27.0 < e && Y < 63.5);
      let lf = select(62.0 - mx == e, mx - 8.0 == e, X < 64.0); C.x += select(select(-0.18, 0.16, lf), select(0.18, -0.2, dn), up || dn); }
  }
  // ribs
  for (var i = 0.0; i < 2.0; i += 1.0) { let y = 24.0 + i * 70.0; if (mx > 11.0 && mx < 59.0 && Y >= y && Y <= y + 9.0 && k > 2.0) { C = vec4f(select(select(0.52, 0.72, Y == y), 0.24, Y == y + 9.0), 0.78, 0.0, 0.0); } else if (mx > 11.0 && mx < 59.0 && Y == y + 10.0 && k > 2.0) { C.x *= 0.6; } }
  if (kind > 0u && k > 3.0) { // colored lock doors: a painted field you can name from 50 m away
    let ch = Y - 63.5; let a = mx - 14.0 - abs(ch) * 0.0;
    if (Y >= 38.0 && Y <= 89.0 && mx >= 12.0) { let st = md(mx * 1.0 + abs(ch) * 0.9, 18.0); if (st < 11.0) { C.w = 1.0; C.x = select(0.62, 0.74, st == 0.0); if (st >= 10.0) { C.x = 0.44; } C.z = 0.16; } grime(0.05, 162.0); }
  }
  if (kind == 0u && k > 3.0 && Y >= 105.0) { let s = md(X + Y, 16.0) < 8.0; C.x = select(0.14, 0.68, s); C.w = select(0.0, 1.0, s); }
  // hub: two half gears around a lock
  if (hub < 25.0) {
    let an = atan2(Y - 63.5, X - 63.5) / 6.28318 * 12.0; let tooth = abs(fract(an) - 0.5) < 0.27; let l = dot(vec2f(X - 63.5, Y - 63.5) / max(hub, 1.0), vec2f(-0.6, -0.8));
    if (hub < 20.0 || tooth) { C = vec4f(dq(0.44 + 0.05 * l, 12.0), 0.85, 0.0, 0.0); if (hub > 23.0 || (hub > 18.5 && hub < 20.0 && !tooth)) { C.x = 0.44 + 0.3 * l; }
      if (hub > 13.0 && hub < 15.0) { C.x = 0.46 - 0.3 * l; } if (hub <= 13.0) { C.x = 0.24; }
      if (hub < 9.5) { if (kind > 0u) { emit(select(0.78, 1.0, hub < 6.0), select(0.5, 1.0, hub < 6.0)); } else { C = vec4f(dq(0.5 + 0.10 * l, 12.0), 0.9, 0.0, 0.0); if (hub > 8.0) { C.x = 0.5 + 0.32 * l; } if (abs(Y - 63.5) < 2.0 && hub < 7.0) { C.x = 0.10; } } } }
    else { C = vec4f(0.10, 0.3, 0.0, 0.0); }
  }
  if (X == 63.0 && (hub > 9.5 || kind == 0u)) { C.x = 0.05; C.y = 0.2; } if (X == 64.0 && (hub > 9.5 || kind == 0u)) { C.x = min(C.x + 0.2, 0.9); }
  for (var i = 0.0; i < 4.0; i += 1.0) { let y = 13.0 + i * 33.0; bolt(13.0, y, 0.45); bolt(114.0, y, 0.45); }
  drip(13.0, 50.0, 18.0, 1.6, 0.0); drip(114.0, 17.0, 14.0, 1.6, 0.0); drip(34.0, 34.0, 10.0, 1.4, 0.0); drip(88.0, 104.0, 13.0, 1.4, 0.0);
  scratches(12.0, 163.0 + f32(kind));
}

fn hpipe(y0: f32, w: f32, t: f32, flange: f32, off: f32, mask: f32) {
  if (Y >= y0 + w && Y < y0 + w + 3.0) { C.x *= 0.5; }
  let x = md(X + off, flange); let f = x < 9.0;
  let gy0 = select(y0, y0 - 2.0, f); let gw = select(w, w + 4.0, f);
  if (Y < gy0 || Y >= gy0 + gw) { return; }
  C = vec4f(tube((Y - gy0 + 0.5) / gw, t + select(0.0, 0.05, f)), 0.8 + select(0.0, 0.08, f), 0.0, mask);
  if (f) { if (x == 0.0) { C.x += 0.16; } if (x == 8.0) { C.x -= 0.2; } if (x == 4.0) { C.x = 0.12; } if (md(Y - gy0, 5.0) == 2.0 && (x == 2.0 || x == 6.0)) { C.x += 0.16; } }
  if (x == 9.0) { C.x -= 0.15; }
  let r = vn(8.0, 32.0, 171.0 + y0); if (!f && r > 0.62 && bay() < (r - 0.55) * 4.0) { C.w = 1.0 - mask; C.x = max(C.x, 0.3) + 0.03; }
}
fn m_pipe_wall() {
  steel(0.20, 170.0); if (md(X, 32.0) == 31.0) { C.x = 0.06; } if (md(X, 32.0) == 0.0) { C.x += 0.1; }
  hpipe(6.0, 13.0, 0.44, 64.0, 10.0, 0.0); hpipe(27.0, 26.0, 0.50, 128.0, 40.0, 0.0); hpipe(62.0, 9.0, 0.42, 64.0, 44.0, 1.0); hpipe(76.0, 9.0, 0.40, 64.0, 30.0, 0.0); hpipe(94.0, 24.0, 0.47, 64.0, 58.0, 0.0);
  // valve on the big pipe
  let d = length(vec2f(X - 44.0, Y - 40.0)); let l = dot(vec2f(X - 44.0, Y - 40.0) / max(d, 1.0), vec2f(-0.6, -0.8));
  let ds = length(vec2f(X - 46.0, Y - 43.0)); if (ds > 9.0 && ds < 13.0) { C.x *= 0.55; }
  let sp = min(abs(X - 44.0), min(abs(Y - 40.0), 9.0)); if (d < 13.0 && (d > 9.5 || sp < 1.5 || d < 3.5)) { C = vec4f(clamp(0.52 + select(0.1, 0.30, d > 9.5) * l, 0.1, 0.95), 0.95, 0.0, 1.0); }
  if (inR(98.0, 27.0, 115.0, 52.0) && Y > 33.0 && Y < 44.0) { let s = 114.0 - X - abs(Y - 38.5); if (s >= 0.0 && s < 12.0) { C.x = 0.82; C.w = 0.0; } } // flow arrow
}
fn cable(y0: f32, sag: f32, w: f32, t: f32, mask: f32, ph: f32, span: f32) {
  let x = md(X + ph, span); let u = x / span; let y = y0 + round(sag * 4.0 * u * (1.0 - u)); let d = Y - y;
  if (d == w || d == w + 1.0) { C.x *= 0.5; }
  if (d >= 0.0 && d < w) {
    C = vec4f(t + select(select(0.0, 0.2, d < 1.0), -0.17, d >= w - 1.0), 0.8, 0.0, mask); if (w > 3.0 && d == 1.0) { C.x = t + 0.1; }
    if (w > 5.0 && md(x, 3.0) == 0.0) { C.x -= 0.09; } // ribbed hose
  }
  let h = x - 3.0; if (x < 8.0 && Y >= y0 - 3.0 && Y <= y0 + w + 2.0) { // saddle clamp on the wall
    let hy = Y - y0 + 3.0; let hh1 = w + 5.0; C = vec4f(select(select(0.52, 0.72, hy == 0.0 || x == 0.0), 0.24, hy == hh1 || x == 7.0), 0.95, 0.0, 0.0); if (abs(h) < 1.5 && (hy == 2.0 || hy == hh1 - 2.0)) { C.x = 0.22; }
  }
}
fn m_cable_wall() { // loose services strung along a dark back wall, no two on the same rhythm
  steel(0.27, 180.0); let lx = md(X, 64.0); if (lx == 0.0) { C.x += 0.12; } if (lx == 63.0) { C.x = 0.07; }
  recess(-1.0, 10.0, 129.0, 118.0, 0.17, 0.3); if (inR(0.0, 11.0, 127.0, 117.0)) { if (md(X, 32.0) == 20.0) { C.x -= 0.07; } if (md(X, 32.0) == 21.0) { C.x += 0.06; } if (Y == 63.0) { C.x -= 0.07; } if (Y == 64.0) { C.x += 0.07; } }
  cable(20.0, 9.0, 4.0, 0.44, 0.0, 30.0, 64.0); cable(16.0, 26.0, 7.0, 0.34, 0.0, 88.0, 128.0); cable(35.0, 6.0, 3.0, 0.54, 1.0, 12.0, 64.0);
  cable(45.0, 15.0, 6.0, 0.38, 0.0, 40.0, 128.0); cable(60.0, 7.0, 3.0, 0.50, 0.0, 52.0, 64.0); cable(66.0, 20.0, 8.0, 0.32, 0.0, 4.0, 128.0);
  cable(74.0, 5.0, 3.0, 0.54, 1.0, 36.0, 64.0); cable(92.0, 10.0, 5.0, 0.42, 0.0, 100.0, 128.0); cable(103.0, 6.0, 4.0, 0.36, 0.0, 20.0, 64.0);
  if (Y == 9.0) { C.x = 0.18; } if (Y == 119.0) { C.x = 0.56; } for (var i = 0.0; i < 4.0; i += 1.0) { rivet(i * 32.0 + 14.0, 5.0); rivet(i * 32.0 + 14.0, 123.0); }
}

fn m_concrete_worn() {
  C = vec4f(0.50, 0.5, 0.0, 0.0); let row = floor(Y / 64.0); let ox = md(X + row * 64.0, N); let lx = ox; let ly = md(Y, 64.0);
  C.x += (hh(row, 1.0, 190.0) - 0.5) * 0.08; let n = vn(5.0, 7.0, 191.0) * 0.6 + vn(13.0, 17.0, 192.0) * 0.4; C.x = dq(C.x + (n - 0.5) * 0.18, 16.0);
  if (md(ly, 16.0) == 15.0 && vn(9.0, 8.0, 193.0) > 0.4) { C.x -= 0.045; } // formwork board lines
  if (ly == 0.0 || lx == 0.0) { C.x += 0.14; } if (ly == 63.0 || lx == 127.0) { C = vec4f(0.11, 0.25, 0.0, 0.0); }
  for (var j = 0.0; j < 2.0; j += 1.0) { for (var i = 0.0; i < 4.0; i += 1.0) { let d = length(vec2f(X - (i * 32.0 + 16.0), Y - (j * 64.0 + 14.0))); if (d < 3.0) { C.x = select(0.16, 0.66, d > 2.0 && X + Y > i * 32.0 + 16.0 + j * 64.0 + 14.0); } } }
  let b = vn(4.0, 4.0, 194.0) * 0.7 + vn(12.0, 12.0, 195.0) * 0.3; // spalled patch over reinforcing bar
  if (b > 0.70) { C = vec4f(0.27, 0.25, 0.0, 0.0); X += 1.0; Y += 1.0; let b1 = vn(4.0, 4.0, 194.0) * 0.7 + vn(12.0, 12.0, 195.0) * 0.3; X -= 1.0; Y -= 1.0; if (b < 0.722) { C.x = select(0.13, 0.72, b1 < b); } else if (md(X, 11.0) < 3.0) { C = vec4f(select(0.42, 0.62, md(X, 11.0) == 0.0), 0.4, 0.0, 1.0); if (md(Y, 3.0) == 0.0) { C.x -= 0.1; } } }
  let c = segD(14.0, 70.0, 40.0, 92.0); let c2 = segD(40.0, 92.0, 44.0, 118.0); let c3 = segD(40.0, 92.0, 62.0, 97.0); let cr = min(c, min(c2, c3)) + zig(X + Y, 32.0, 196.0) * 0.8;
  if (cr < 0.7) { C.x = 0.13; } else if (cr < 1.7 && X > 14.0) { C.x += 0.06; }
  drip(16.0, 18.0, 40.0, 2.4, 0.5); drip(80.0, 18.0, 26.0, 2.0, 0.4); drip(112.0, 82.0, 38.0, 3.0, 0.5); drip(48.0, 18.0, 14.0, 1.4, 0.3); pebbles(12.0, 0.2, 197.0);
}
fn m_rust_plate() {
  C = vec4f(0.40, 0.45, 0.0, 0.0); let n = vn(7.0, 7.0, 200.0) * 0.6 + vn(19.0, 19.0, 201.0) * 0.4; C.x = dq(0.42 + (n - 0.5) * 0.34, 11.0);
  let p = vn(4.0, 3.0, 202.0) * 0.68 + vn(15.0, 13.0, 203.0) * 0.32; // surviving sheet, curling at its edges
  if (p > 0.53) { C = vec4f(0.52, 0.58, 0.0, 1.0); grime(0.05, 204.0); if (p < 0.552) { C.x = 0.74; } } else if (p > 0.505) { C.x = 0.14; }
  let lx = md(X, 64.0); if (lx == 0.0 || Y == 0.0) { C.x = min(C.x + 0.17, 0.9); } if (lx == 63.0 || Y == 127.0) { C = vec4f(0.08, 0.3, 0.0, 0.0); }
  for (var i = 0.0; i < 8.0; i += 1.0) { let x = i * 16.0 + 8.0; rivet(x, 5.0); rivet(x, 121.0); if (hh(i, 1.0, 205.0) > 0.4) { drip(x, 8.0, 14.0 + 40.0 * hh(i, 2.0, 205.0), 2.0, 0.0); } }
  let h = length(vec2f(X - 92.0, (Y - 78.0) * 1.2)) + zig(X * 2.0 + Y, 32.0, 206.0) * 3.0; if (h < 11.0) { C = vec4f(0.05, 0.1, 0.0, 0.0); } else if (h < 13.0) { C.x = select(0.2, 0.68, X + Y > 172.0); C.w = 0.0; } // eaten through
  pebbles(11.0, 0.45, 207.0);
}
fn m_floor_tread() {
  steel(0.36, 210.0); let gx = floor(X / 11.0); let gy = floor(Y / 11.0); let x = md(X, 11.0) - 5.0; let y = md(Y, 11.0) - 5.0; let dir = select(-1.0, 1.0, md(gx + gy, 2.0) == 0.0);
  let a = (x + dir * y) * 0.7071; let b = (x - dir * y) * 0.7071;
  let along = a; let across = b;
  let worn = 1.0 - smoothstep(14.0, 34.0, abs(X - 64.0) + (vn(6.0, 8.0, 211.0) - 0.5) * 22.0);
  if (abs(along) < 4.6 && abs(across) < 1.6) { C.x = 0.50 + worn * 0.08; C.y = 0.66; if (across * dir * -1.0 + along * select(0.0, -0.4, dir > 0.0) > 0.45) { C.x += 0.22; } }
  else if (abs(along + 0.7) < 4.8 && abs(across) < 2.6 && y > -3.0) { C.x -= 0.12; }
  C.x += worn * 0.06;
  if (md(X, 64.0) == 63.0 || md(Y, 64.0) == 63.0) { C = vec4f(0.07, 0.3, 0.0, 0.0); } if (md(X, 64.0) == 0.0 || md(Y, 64.0) == 0.0) { C.x = 0.62; }
  if (md(Y, 64.0) > 0.0 && md(Y, 64.0) < 6.0 && md(X, 64.0) > 0.0 && md(X, 64.0) < 63.0) { let s = md(X + Y, 12.0) < 6.0; let w = vn(12.0, 12.0, 212.0) > 0.30 + worn * 0.4; if (w) { C = vec4f(select(0.16, 0.66, s), 0.52, 0.0, select(0.0, 1.0, s)); } }
  for (var i = 0.0; i < 2.0; i += 1.0) { for (var j = 0.0; j < 2.0; j += 1.0) { rivet(i * 64.0 + 4.0, j * 64.0 + 60.0); rivet(i * 64.0 + 59.0, j * 64.0 + 60.0); } }
}
fn m_machine_side() {
  C = vec4f(0.62, 0.55, 0.0, 0.0); C.x += 0.05 - Y * 0.0008; grime(0.05, 220.0); // base ramp is machine yellow
  let low = smoothstep(84.0, 126.0, Y + (vn(8.0, 4.0, 221.0) - 0.5) * 34.0); if (bay() < low) { C.x -= 0.24; C.w = select(0.0, 1.0, bay() < low * 0.5); }
  if (md(X, 64.0) == 63.0 || Y == 127.0) { C = vec4f(0.08, 0.3, 0.0, 1.0); } if (md(X, 64.0) == 0.0 || Y == 0.0) { C.x += 0.16; }
  recess(6.0, 8.0, 57.0, 56.0, 0.12, 0.3); // radiator louvers
  if (inR(8.0, 10.0, 55.0, 54.0)) { let y = md(Y - 10.0, 6.0); C = vec4f(select(select(0.40, 0.72, y == 0.0), 0.10, y > 3.0), 0.5, 0.0, select(0.0, 1.0, y > 3.0)); if (y == 3.0) { C.x = 0.22; } }
  plate(70.0, 8.0, 121.0, 56.0, 0.66, 0.66); stencil(4u, 78.0, 17.0, 6.0, 0.13, 1.0); stencil(2u, 99.0, 17.0, 6.0, 0.13, 1.0);
  if (Y >= 62.0 && Y <= 75.0) { let s = md(X + Y, 16.0) < 8.0; C = vec4f(select(0.13, 0.72, s), 0.56, 0.0, select(1.0, 0.0, s)); if (Y == 62.0) { C.x += 0.12; } if (Y == 75.0) { C.x *= 0.6; } }
  plate(8.0, 82.0, 55.0, 120.0, 0.56, 0.68); bolt(14.0, 88.0, 0.5); bolt(49.0, 88.0, 0.5); bolt(14.0, 114.0, 0.5); bolt(49.0, 114.0, 0.5); recess(24.0, 96.0, 40.0, 104.0, 0.14, 0.5); fill(26.0, 99.0, 38.0, 101.0, 0.72, 0.8);
  let hose = Y - (96.0 + round(9.0 * sin((X - 64.0) * 0.1))); if (X > 66.0 && hose >= 0.0 && hose < 8.0) { C = vec4f(tube((hose + 0.5) / 8.0, 0.30), 0.85, 0.0, 1.0); if (md(X, 4.0) == 0.0) { C.x -= 0.09; } } else if (X > 66.0 && hose >= 8.0 && hose < 11.0) { C.x *= 0.6; }
  let w = vn(11.0, 11.0, 222.0) * 0.5 + vn(30.0, 30.0, 223.0) * 0.5; if (w > 0.69 && C.w < 0.5) { C = vec4f(0.42, 0.45, 0.0, 1.0); if (w < 0.705) { C.x = 0.8; C.w = 0.0; } }
  chips(70.0, 8.0, 121.0, 56.0, 224.0, 0.4); chips(8.0, 82.0, 55.0, 120.0, 225.0, 0.4); drip(76.0, 58.0, 30.0, 2.0, 1.0); drip(49.0, 118.0, 9.0, 1.6, 1.0); drip(31.0, 58.0, 22.0, 2.4, 1.0);
}
fn m_iris_blade() { // turned metal: arcs swept from the pivot corner, thick lit edge
  let d = length(vec2f(X + 20.0, Y - 148.0)); let r = md(d, 12.0); let l = dot(normalize(vec2f(X + 20.0, Y - 148.0)), vec2f(0.6, -0.8));
  C = vec4f(0.44 + select(0.0, 0.04, md(floor(d / 12.0), 2.0) == 0.0), 0.5, 0.0, 0.0); let an = atan2(Y - 148.0, X + 20.0); let sh = abs(fract(an * 2.4 + 0.1) - 0.5) * 2.0; C.x = dq(C.x + (sh - 0.5) * 0.30, 13.0);
  if (r < 1.0) { C.x -= 0.12; } else if (r < 2.0) { C.x += 0.11; }
  let e = d - 150.0; if (e > -9.0 && e < 0.0) { C = vec4f(0.56, 0.75, 0.0, 1.0); if (e < -7.5) { C.x = 0.22; C.w = 0.0; } if (e > -2.0) { C.x = 0.84; } } if (e >= 0.0) { C = vec4f(0.20, 0.3, 0.0, 0.0); if (e < 3.0) { C.x = 0.07; } else if (md(X - Y, 8.0) < 2.0) { C.x = 0.27; } }
  for (var i = 0.0; i < 6.0; i += 1.0) { let a = -0.12 - i * 0.235; bolt(round(-20.0 + cos(a) * 134.0), round(148.0 + sin(a) * 134.0), 0.5); }
  scratches(16.0, 230.0); if (inR(0.0, 100.0, 27.0, 127.0)) { let b = length(vec2f(X - 8.0, Y - 119.0)); let lb = dot(vec2f(X - 8.0, Y - 119.0) / max(b, 1.0), vec2f(-0.6, -0.8)); if (b < 17.0) { C = vec4f(dq(0.5 + 0.10 * lb, 12.0), 0.8, 0.0, 0.0); if (b > 15.0 || (b > 7.0 && b < 9.0)) { C.x = 0.46 + select(-0.3, 0.32, b > 15.0) * lb; } } }
}
fn organ(cx: f32, cy: f32, t: f32, k: f32, s: f32) -> Cell { // wet rounded lobes with a hard specular blob
  let c = voro(X + zig(Y, 8.0, s + 9.0) * 3.0, Y + zig(X, 8.0, s + 8.0) * 3.0, cx, cy, 0.85, s); let e = clamp(c.edge / 9.0, 0.0, 1.0); let n = -c.dir * (1.0 - e); let l = dot(n, vec2f(0.55, 0.78)); // edge faces away from its neighbor
  C = vec4f(dq(t + k * (0.5 * sqrt(e) - 0.35) - k * 0.75 * l + (hh(c.id.x, c.id.y, s + 2.0) - 0.5) * 0.08, 13.0), 0.35 + 0.4 * sqrt(e), 0.0, 0.0); if (c.edge < 1.0) { C.x = 0.10; C.y = 0.15; } return c;
}
fn m_flesh_a() { // bundles of muscle pulled along the wall, tied by pale sinew
  let sy = Y + zig(X, 4.0, 240.0) * 7.0 + zig(X, 8.0, 241.0) * 2.0; var tops = array<f32, 7>(0.0, 22.0, 37.0, 60.0, 79.0, 92.0, 128.0); let y = md(sy, N); var k = 0;
  for (var i = 0; i < 6; i++) { if (y >= tops[i] && y < tops[i + 1]) { k = i; } } let h = tops[k + 1] - tops[k]; let v = (y - tops[k] + 0.5) / h; let fk = f32(k);
  C = vec4f(0.44, 0.35 + 0.4 * sqrt(max(0.0, 4.0 * v * (1.0 - v))), 0.0, 0.0); C.x = tube(v, 0.46 + (hh(fk, 1.0, 242.0) - 0.5) * 0.12);
  let fib = md(y + floor(3.0 * sin(X * 0.07 + fk * 2.0)), 4.0); if (fib == 0.0 && hh(floor(X / 9.0), floor(y / 4.0), 243.0) > 0.3) { C.x -= 0.11; } if (fib == 1.0 && hh(floor(X / 7.0), floor(y / 4.0), 244.0) > 0.55) { C.x += 0.08; }
  if (v > 0.16 && v < 0.30 && hh(floor(X / 6.0), fk, 245.0) > 0.5) { C.x = 0.92; } if (y - tops[k] < 1.0) { C.x = 0.08; }
  // pale tendon webbing, thick at the anchors and drawn thin between them
  for (var i = 0.0; i < 3.0; i += 1.0) { let cx = i * 43.0 + 14.0 + 9.0 * sin((Y / N + i * 0.33) * 6.283); let w = 1.6 + 3.4 * pow(abs(sin((Y / N + i * 0.37) * 3.14159)), 3.0); let dx = md(X - cx + 64.0, N) - 64.0;
    if (abs(dx) < w) { C.x = select(select(0.66, 0.84, dx < 1.0 - w), 0.42, dx > w - 1.5); C.y = 0.8; C.w = 0.0; if (w > 3.0 && md(Y + floor(dx), 5.0) == 0.0) { C.x -= 0.12; } } else if (dx > 0.0 && dx < w + 2.0) { C.x *= 0.6; } }
  let vy = 70.0 + 13.0 * sin(X / N * 6.283 + 0.6) + 4.0 * sin(X / N * 18.85); let vd = Y - round(vy); let vb = X - round(78.0 + 6.0 * sin(Y * 0.11)); // a vein and its branch
  if (abs(vd) <= 1.0 || (abs(vb) < 1.0 && Y > 24.0 && Y < vy)) { C.w = 1.0; C.x = select(0.44, 0.70, vd == -1.0 || (vb < 0.0 && Y < vy - 2.0)); C.z = 0.12; } else if (vd == 2.0 || vd == 3.0) { C.x -= 0.12; }
}
fn m_flesh_b() { // wrinkled tissue swollen with blisters, a few of them lit from inside
  let c = organ(5.0, 6.0, 0.34, 0.22, 250.0); let fold = md(c.edge + hh(c.id.x, c.id.y, 254.0) * 3.0, 4.0); if (c.edge > 2.0 && fold < 1.0) { C.x -= 0.07; }
  var top = -1.0;
  for (var i = 0.0; i < 15.0; i += 1.0) {
    let r = 5.0 + floor(pow(hh(i, 3.0, 255.0), 1.6) * 13.0); let g = vec2f(md(i, 4.0) * 32.0 + 12.0, floor(i / 4.0) * 32.0 + 12.0) + vec2f(hh(i, 1.0, 255.0), hh(i, 2.0, 255.0)) * 18.0;
    var d = vec2f(X, Y) - floor(g); d = d - N * round(d / N); let q = length(d) / r;
    if (q > 1.0) { if (q < 1.0 + 3.0 / r && d.x + d.y > 0.0 && i > top) { C.x *= 0.55; } continue; }
    top = i; let lit = hh(i, 4.0, 255.0) > 0.58; let n = vec3f(d / r, sqrt(max(0.0, 1.0 - q * q))); let l = dot(n, vec3f(-0.45, -0.6, 0.66));
    C = vec4f(dq(select(0.20 + 0.46 * max(l, 0.0), 0.34 + 0.52 * pow(n.z, 1.5), lit), 13.0), 0.6 + 0.3 * n.z, 0.0, 0.0);
    if (lit) { C.w = 1.0; C.z = 0.10 + 0.75 * pow(n.z, 3.0); if (q > 0.86) { C.w = 0.0; C.z = 0.0; C.x = 0.24; } }
    if (q > 0.93 && !lit) { C.x = select(0.12, 0.44, d.x + d.y < 0.0); }
    let sp = length(d - vec2f(-0.36, -0.42) * r); if (sp < r * 0.17) { C = vec4f(0.96, 0.9, 0.15, 0.0); } else if (sp < r * 0.17 + 1.0 && chk() < 0.5) { C.x += 0.2; }
  }
}
fn m_rib_bone() { // a rib cage seen from inside: pale arches with dark membrane between
  let bow = round(7.0 * sin((Y + 0.5) / N * 3.14159)); let x = md(X + bow, 32.0); C = vec4f(0.17, 0.2, 0.0, 1.0); C.x = dq(0.15 + 0.10 * vn(8.0, 12.0, 260.0), 14.0); if (md(Y + floor(x * 0.7), 9.0) == 0.0) { C.x += 0.09; }
  let wob = floor(zig(Y, 8.0, 261.0 + floor(md(X + bow, N) / 32.0)) * 1.5); let w = 17.0 + wob;
  if (x < w) { C = vec4f(tube((x + 0.5) / w, 0.60), 0.85, 0.0, 0.0); let f = hh(floor(md(X + bow, N) / 32.0), floor(Y / 11.0), 262.0); if (f > 0.55 && md(Y, 11.0) < 6.0 && abs(x - 8.0 - floor(f * 5.0)) < 1.0) { C.x -= 0.15; } if (md(Y, 43.0) < 2.0 && x < w - 1.0) { C.x += select(-0.2, 0.1, md(Y, 43.0) == 1.0); } if (hh(X, Y, 263.0) > 0.965) { C.x -= 0.2; } }
  else if (x < w + 3.0) { C.x = 0.06; }
}
fn m_water_surface() { // long flat swells in five tones, crests broken into strokes
  let u = X / N * 6.28318; let v = Y / N * 6.28318;
  let h = sin(v * 5.0 + 1.3 * sin(u + 0.7) + 0.6 * sin(u * 3.0 + v)) * 0.6 + sin(v * 8.0 - 1.1 * sin(u * 2.0 + 1.0) + 0.5 * sin(u * 5.0)) * 0.4;
  C = vec4f(0.20, 0.5 + 0.15 * h, 0.0, 0.0); let e = h + (bay() - 0.5) * 0.14;
  if (e > -0.35) { C.x = 0.29; } if (e > 0.08) { C.x = 0.38; } if (e > 0.42) { C.x = 0.48; } if (e > 0.68) { C.x = 0.62; }
  let run = hh(floor((X + floor(Y / 3.0) * 5.0) / 9.0), floor(Y / 3.0), 272.0); if (h > 0.74 && run > 0.45) { C.x = 0.84; } if (h > 0.84 && run > 0.62) { C = vec4f(1.0, 0.7, 0.12, 1.0); }
  if (h < -0.72 && run > 0.6 && md(Y, 3.0) == 1.0) { C.x = 0.13; }
}
fn m_rock_floor() { // spoil with two worn cart ruts running along the tunnel
  rockFace(6.0, 6.0, 0.36, 0.12, 0.35, 280.0); pebbles(14.0, 0.55, 281.0); let ry = min(abs(Y - 40.0), abs(Y - 88.0)) + zig(X, 16.0, 282.0) * 1.4;
  if (ry < 7.0) { C.x = dq(0.25 + 0.05 * vn(20.0, 4.0, 283.0), 14.0); C.y = 0.3; if (md(X + floor(ry), 6.0) < 2.0 && ry < 5.0) { C.x += 0.06; } let up = select(Y < 88.0, Y < 40.0, Y < 64.0); if (ry > 5.5) { C.x = select(0.60, 0.14, up); } }
  if (hh(floor(X / 5.0), floor(Y / 5.0), 284.0) > 0.965 && md(X, 5.0) < 3.0 && md(Y, 5.0) < 3.0 && !(md(X, 5.0) == 2.0 && md(Y, 5.0) == 0.0)) { C.x = select(select(0.44, 0.26, md(Y, 5.0) == 2.0), 0.72, md(Y, 5.0) == 0.0); C.w = 1.0; }
}
fn m_beam() { // I-beam web with lightening holes, for frames and struts
  steel(0.44, 290.0); let lx = md(X, 32.0); let bx = X - lx; let r = length(vec2f(lx - 15.5, (Y - 63.5) * 0.62));
  if (Y < 18.0 || Y > 109.0) { let y = select(Y - 110.0, Y, Y < 18.0); C.x = select(select(0.52, 0.76, y == 0.0), 0.20, y == 17.0); C.y = 0.8; grime(0.04, 291.0); } if (Y == 18.0 || Y == 19.0 || Y == 20.0) { C.x *= 0.5; }
  if (r < 11.0) { C = vec4f(0.04, 0.0, 0.0, 0.0); } else if (r < 13.0) { C.x = select(0.72, 0.18, lx - 15.5 + (Y - 63.5) * 0.62 < 0.0); }
  rivet(bx + 6.0, 8.0); rivet(bx + 22.0, 8.0); rivet(bx + 6.0, 119.0); rivet(bx + 22.0, 119.0); if (lx == 31.0 && Y > 20.0 && Y < 110.0) { C.x -= 0.1; }
  let n = vn(6.0, 6.0, 292.0); if (C.y > 0.3 && n > 0.66 && bay() < (n - 0.62) * 4.0) { C.w = 1.0; C.x = max(C.x, 0.40); } drip(6.0, 11.0, 6.0, 1.2, 1.0); drip(70.0, 22.0, 40.0, 1.8, 1.0);
}
fn m_wood() { // planks, for the drifting furniture
  let row = floor(Y / 32.0); let ly = md(Y, 32.0); let ox = md(X + hh(row, 1.0, 300.0) * N, N); C = vec4f(0.44 + (hh(row, 2.0, 300.0) - 0.5) * 0.12, 0.5, 0.0, 0.0);
  let g = ly + 3.0 * sin(ox / N * 6.283 * 2.0 + row * 2.0) + 2.0 * vn(6.0, 2.0, 301.0); let ring = md(floor(g), 5.0); if (ring == 0.0) { C.x -= 0.11; } if (ring == 1.0 && hh(floor(X / 7.0), Y, 302.0) > 0.4) { C.x += 0.07; }
  let k = length(vec2f((ox - 70.0) * 0.55, ly - 17.0)); if (k < 7.0) { C.x = select(0.46, 0.26, md(floor(k), 2.0) == 0.0); if (k < 2.0) { C.x = 0.14; } } if (ly == 0.0) { C.x += 0.18; } if (ly == 31.0) { C = vec4f(0.07, 0.3, 0.0, 0.0); } if (ox == 0.0) { C.x = 0.1; }
  let y0 = row * 32.0; for (var i = 0.0; i < 2.0; i += 1.0) { let d = vec2f(ox - 5.0, Y - (y0 + 8.0 + i * 16.0)); if (max(abs(d.x), abs(d.y)) < 1.5) { C.x = select(0.18, 0.7, d.x + d.y < 0.0); } }
}
fn m_eye_iris() { // for the irises that become eyes: fills the disc, the pupil is drawn by geometry
  let d = vec2f(X - 63.5, Y - 63.5); let r = length(d); let a = atan2(d.y, d.x); let l = dot(d / max(r, 1.0), vec2f(-0.6, -0.8)); C = vec4f(dq(0.80 - 0.30 * smoothstep(38.0, 64.0, r) + 0.05 * l, 14.0), 0.5, 0.05, 0.0);
  let vs = floor((a + 3.14159) / 6.28318 * 22.0); let va = abs(fract((a + 3.14159) / 6.28318 * 22.0 + 0.10 * sin(r * 0.35 + vs)) - 0.5); if (r > 36.0 + 16.0 * hh(vs, 1.0, 310.0) && va < 0.035 + (r - 36.0) * 0.0022) { C.x = 0.46; C.w = 1.0; }
  if (r < 33.0) { let s = floor((a + 3.14159) / 6.28318 * 56.0); let f = hh(s, floor(r / 7.0), 311.0); C = vec4f(dq(0.40 + 0.34 * f + 0.20 * smoothstep(26.0, 12.0, r), 12.0), 0.6, 0.35, 1.0); if (r > 30.0) { C.x = 0.14; C.z = 0.0; } else if (r > 28.0) { C.x *= 0.7; } if (r > 17.0 && r < 19.0) { C.x = select(0.5, 0.86, f > 0.4); } if (r < 11.0) { C.x *= 0.55; } }
  if (length(d - vec2f(-14.0, -16.0)) < 5.5) { C = vec4f(1.0, 0.7, 0.8, 0.0); }
}

// The access door: one skin for every key color. Almost the whole face is second ramp, so swapping that ramp
// makes a blue, yellow or red door. The keyhole sits on the center line and splits with the leaves.
fn m_door_access() {
  let mx = select(127.0 - X, X, X < 64.0); let left = X < 64.0; let cy = Y - 63.5; let r = length(vec2f(X - 63.5, cy));
  steel(0.34, 320.0);
  if (Y < 2.0 || (left && mx < 2.0)) { C.x = 0.60; } if (Y > 125.0 || (!left && mx < 2.0)) { C.x = 0.14; }
  // jamb lights, broken into tubes
  recess(3.0, 8.0, 9.0, 119.0, 0.10, 0.36); recess(118.0, 8.0, 124.0, 119.0, 0.10, 0.36);
  if (mx >= 5.0 && mx <= 7.0 && Y >= 10.0 && Y <= 117.0 && md(Y - 10.0, 18.0) < 16.0) { emit(select(0.80, 1.0, mx == 6.0), select(0.6, 1.0, mx == 6.0)); }
  // four big enamel fields, corners cut around the lock
  let ay = abs(cy); let oct = max(max(abs(X - 63.5), ay), (abs(X - 63.5) + ay) * 0.7071);
  let k = min(min(min(mx - 12.0, 56.0 - mx), min(56.0 - ay, ay - 3.0)), oct - 36.0);
  if (k >= 0.0) {
    C = vec4f(0.60, 0.68, 0.05, 1.0); grime(0.05, 321.0);
    let top = select(ay - 3.0 == k, 56.0 - ay == k, cy < 0.0) || (oct - 36.0 == k && cy > 0.0); let bot = select(56.0 - ay == k, ay - 3.0 == k, cy < 0.0) || (oct - 36.0 == k && cy < 0.0);
    let lf = select(56.0 - mx == k, mx - 12.0 == k, left);
    if (k < 2.0) { C.x += select(select(-0.20, 0.18, lf), select(0.22, -0.24, bot), top || bot); }
    else if (k < 4.0) { C.x -= 0.10; } // sunk line inside the bevel
    else { let band = md(mx + ay * 0.6, 40.0); if (band < 7.0) { C.x += 0.09; } } // enamel sheen
  }
  // seam lights above and below the lock
  if (mx >= 57.0 && oct > 35.0 && Y > 5.0 && Y < 122.0) { C = vec4f(0.12, 0.4, 0.0, 0.0); if (mx >= 59.0 && mx <= 61.0 && md(ay, 9.0) < 7.0) { emit(select(0.80, 1.0, mx == 60.0), select(0.6, 1.0, mx == 60.0)); } }
  // lock plate
  if (oct < 35.0) {
    C = vec4f(0.44, 0.84, 0.0, 0.0); grime(0.05, 322.0); let l = dot(vec2f(X - 63.5, cy) / max(r, 1.0), vec2f(-0.6, -0.8));
    if (oct > 32.5) { C.x = 0.46 + 0.32 * l; } else if (oct > 29.5 && oct < 31.0) { C.x = 0.26; }
    if (r < 26.0) { C.x = 0.44 - 0.30 * l; C.y = 0.7; }
    if (r < 24.0) { emit(select(0.66, 0.80, r < 22.0 - bay() * 3.0), 0.50); }
    let hole = length(vec2f(X - 63.5, cy + 6.0)) < 8.2 || (cy > -2.0 && cy < 15.0 && abs(X - 63.5) < 3.2 + (cy + 2.0) * 0.30);
    let hx = X; let hy = Y; if (hole && r < 24.0) { C = vec4f(0.05, 0.2, 0.0, 0.0); }
    let rim = length(vec2f(X - 63.5, cy + 6.0)) < 9.8 || (cy > -2.0 && cy < 16.6 && abs(X - 63.5) < 4.8 + (cy + 2.0) * 0.30);
    if (rim && !hole && r < 24.0) { emit(1.0, 1.0); }
  } else if (oct < 36.0) { C.x *= 0.4; C.z = 0.0; }
  bolt(63.0 - 29.0 + 3.0, 63.0, 0.46); bolt(64.0 + 29.0 - 3.0, 63.0, 0.46);
  if (oct < 58.0 || Y < 120.0) { if (X == 63.0) { C = vec4f(0.04, 0.2, 0.0, 0.0); } }
  bolt(18.0, 13.0, 0.45); bolt(109.0, 13.0, 0.45); bolt(18.0, 114.0, 0.45); bolt(109.0, 114.0, 0.45);
  drip(18.0, 17.0, 12.0, 1.4, 0.0); drip(96.0, 57.0, 5.0, 1.2, 0.0); scratches(10.0, 323.0);
}

@compute @workgroup_size(8, 8) fn paint(@builtin(global_invocation_id) id: vec3u) {
  X = f32(id.x); Y = f32(id.y); C = vec4f(0.5, 0.5, 0.0, 0.0);
  switch id.z {
    case 0u: { m_rock_a(); } case 1u: { m_rock_b(); } case 2u: { m_rock_vein(); } case 3u: { m_rock_ice(); }
    case 4u: { m_riveted_steel(); } case 5u: { m_steel_panel_a(); } case 6u: { m_steel_panel_b(); } case 7u: { m_tech_panel(); }
    case 8u: { m_light_strip(); } case 9u: { m_light_square(); } case 10u: { m_grate(); } case 11u: { m_hazard(); }
    case 12u: { doorBase(0u); } case 13u: { doorBase(1u); } case 14u: { doorBase(2u); } case 15u: { doorBase(3u); }
    case 16u: { m_pipe_wall(); } case 17u: { m_cable_wall(); } case 18u: { m_concrete_worn(); } case 19u: { m_rust_plate(); }
    case 20u: { m_floor_tread(); } case 21u: { m_machine_side(); } case 22u: { m_iris_blade(); } case 23u: { m_flesh_a(); }
    case 24u: { m_flesh_b(); } case 25u: { m_rib_bone(); } case 26u: { m_water_surface(); } case 27u: { m_rock_floor(); }
    case 28u: { m_beam(); } case 29u: { m_wood(); } case 30u: { m_eye_iris(); } case 31u: { m_door_access(); } default: {}
  }
  let t = clamp(C.x, 0.02, 1.0);
  // Stored albedo is linear. The painter works in perceived tone, which the quantizer's gamma restores.
  textureStore(outTex, id.xy, i32(id.z), vec4f(pow(t, 1.7), clamp(C.y, 0.0, 1.0), clamp(C.z, 0.0, 1.0), select(0.0, 1.0, C.w > 0.5)));
}
