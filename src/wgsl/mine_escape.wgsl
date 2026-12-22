// Escape only: walls that come apart, and the poster design of the 2-color section.

struct Crumble { offset: f32, go: f32, edge: f32, seed: f32 } // offset into the tunnel, how far it let go, distance to the slab edge

const SLAB = 2.7;
/** Wall slabs let go one after another, 30 to 70 m ahead of the ship. s is route distance; we fly toward smaller s. */
fn crumbleAt(wall: u32, s: f32, w: f32, width: f32) -> Crumble {
  let row = floor(w * 3.0); let u = s / SLAB + hash21(vec2f(row, f32(wall))) * 7.0; let cell = floor(u);
  let h = hash31(vec3f(cell, row + f32(wall) * 5.0, 3.0)); let h2 = hash31(vec3f(row, cell, f32(wall) + 11.0));
  let ahead = U.shipS - s;
  // Collapse comes in zones about 45 m apart, at a different place on each wall. Closer together it would strobe.
  let zone = smoothstep(-0.05, 0.45, sin(s / 46.0 * TAU + f32(wall) * 1.9 + sin(s * 0.021) * 1.5));
  let go = smoothstep(48.0 + h2 * 26.0, 24.0 + h2 * 22.0, ahead) * zone * U.title.z;
  var o = 0.0;
  if (h > 0.66) { o = 0.22 + 0.42 * h2; } else if (h < 0.24) { o = -0.35 - 0.5 * h2; }
  let f = fract(u); let g = fract(w * 3.0);
  return Crumble(o * go, go, min(min(f, 1.0 - f) * SLAB, min(g, 1.0 - g) * width / 3.0), h2);
}
/** Distance to a crumbling wall, given the distance to the flat one. Exact inside a slab, careful at its edges. */
fn crumbleD(d: f32, c: Crumble) -> f32 {
  if (d > 1.1) { return d - 0.68; }
  return min(d - c.offset, max(c.edge, 0.10));
}

/** Brightness that comes out of the tone curve as v (exposure 1, gamma 1.7). */
fn ink(v: f32) -> f32 { return -log(1.0 - pow(clamp(v, 0.0, 0.98), 1.7)); }

/**
 * Fill for the 2-color section, 0 = ink, 1 = paper. Large solid shapes 48 m apart: at 90 m/s that is
 * under two per second. Halftone only comes in flat steps, tied to the wall. The 4-color section uses
 * the same shapes in flat grays.
 */
fn poster(wall: u32, s: f32, w: f32, width: f32, n: vec3f, dist: f32, rocky: bool, gray: bool) -> f32 {
  let far = smoothstep(125.0, 45.0, dist);
  var tone = 0.0; var solid = 0.0;
  let v = (w - 0.5) * 2.0;
  if (rocky) {
    // Rock becomes long shards, each one flat tone. The thin facet lines on top keep it rock.
    let q = vec2f(s / 54.0 + f32(wall) * 0.37, w * 2.0); let c = floor(q); let f = q - c;
    let tri = select(0.0, 1.0, f.x + f.y * (0.6 + 0.8 * hash21(c)) > 1.0);
    let h = hash31(vec3f(c, tri + f32(wall) * 3.0));
    tone = array<f32, 4>(0.18, 0.55, 0.05, 0.75)[wall] * (0.15 + 1.1 * h);
    if (h > 0.80 && wall != 2u && s < 510.0) { solid = 1.0; } // none in the first beat, while the grays drain
  } else if (wall == 0u) {
    tone = 0.26;
    let a = fract(s / 48.0) * 48.0 - 6.0 + abs(v) * 7.0; // arrowheads on the floor, pointing out
    solid = step(0.0, a) * step(a, 13.0) * step(abs(v), 0.62);
    tone *= 1.0 - step(-1.6, a) * step(a, 14.6) * step(abs(v), 0.70);
  } else if (wall == 2u) {
    let a = fract(s / 48.0 + 0.5) * 48.0;
    solid = step(abs(v), 0.26) * step(8.0, a) * step(a, 38.0);
  } else {
    let left = wall == 3u;
    let a = fract(s / 48.0 + select(0.25, 0.75, left)) * 48.0 - 10.0 + abs(v) * 9.0;
    let arrow = step(0.0, a) * step(a, 9.0) + step(14.0, a) * step(a, 23.0);
    tone = select(0.0, 0.5, left);
    if (left) { tone = mix(tone, 0.0, arrow); } else { solid = arrow; }
    tone = select(tone, 0.9, abs(v) > 0.86 && !left);
  }
  tone = floor(tone * far * 4.0 + 0.5) / 4.0;
  if (F.calm > 0.5) { tone = array<f32, 4>(0.12, 0.25, 0.0, 0.25)[wall]; solid = 0.0; } // calm version: steady walls, outlines only
  if (gray) { // walls use black and the two middle grays. White belongs to numerals and fire.
    let lit = min(max(tone, solid * 0.6) + 0.10 - n.z * 0.12, 0.67) * smoothstep(150.0, 40.0, dist);
    return min(floor(lit * 3.0 + 0.5) / 3.0, select(0.34, 0.67, dist > 10.0));
  }
  let near = smoothstep(3.0, 6.0, dist); // calm at the edges of the view
  return max(floor(tone * near * 4.0 + 0.5) / 4.0 * 0.78, solid * step(dist, 150.0) * select(0.39, 1.0, dist > 9.0));
}
