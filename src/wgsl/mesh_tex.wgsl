// Chunky texel patterns for meshes. Everything is evaluated on a coarse grid, never smoothly.
struct MeshSurf { albedo: f32, emit: f32, gloss: f32, ramp: u32, clip: f32 } // ramp 255 = keep the vertex ramp

const MAT_PLATE = 200u; const MAT_VENT = 201u; const MAT_HAZARD = 202u; const MAT_GLASS = 203u; const MAT_WOOD = 204u;
const MAT_FABRIC = 205u; const MAT_ROCKY = 206u; const MAT_NOZZLE = 207u; const MAT_ENAMEL = 208u; const MAT_KEYS = 209u;
const MAT_BOOKS = 210u; const MAT_TREAD = 211u; const MAT_FLAME = 212u; const MAT_DRILL = 213u; const MAT_CHEVRON = 214u;

fn step3(x: f32) -> f32 { return floor(x * 3.999) / 3.0; } // 4 tones

fn meshSurface(mat: u32, uv: vec2f, op: vec3f, on: vec3f, px: f32, uvPx: f32, seed: f32) -> MeshSurf {
  var o = MeshSurf(1.0, 1.0, 1.0, 255u, 0.0);
  if (mat > 0u && mat < 200u) {
    let lod = log2(max(uvPx * 128.0, 1.0));
    let t = textureSampleLevel(materials, nearestRepeat, uv, i32(mat - 1u), floor(lod + 0.3));
    o.albedo = 0.35 + 1.1 * t.r; o.emit = t.b * 2.0; o.gloss = 0.6 + t.g;
    return o;
  }
  let T = 0.045; // texel size, meters
  let fade = 1.0 - smoothstep(T * 0.6, T * 1.5, px); // no pattern once texels are smaller than pixels
  let cell = floor(op / T - on * 0.02);
  let g = hash31(cell + seed);
  let grime = noise3(floor(op / T) * T * 2.1 + seed * 7.0);
  switch mat {
    case MAT_PLATE: { // large plates, some split in two, one or two access hatches
      let q = floor(uv / T); let m = vec2f(24.0, 17.0);
      let id = floor(q / m); let h = hash21(id + 3.1); let h2 = hash21(id * 1.7 + 8.3);
      if (id.y >= 999.0) { // a separate armor tile: its seams are geometry, so only wear is drawn
        o.albedo = mix(0.98, (0.94 + 0.10 * step3(h2) - 0.05 * step(0.92, g)) * (1.0 - 0.18 * smoothstep(0.6, 0.8, grime)), fade);
        break;
      }
      var c = q - id * m; var sz = m;
      if (h < 0.38) { sz.x = 12.0; if (c.x >= 12.0) { c.x -= 12.0; } }
      else if (h < 0.6) { sz.y = 8.0; if (c.y >= 8.0) { c.y -= 8.0; sz.y = 9.0; } }
      var a = 0.96 + 0.10 * step3(h2) - 0.07 * step(0.88, g);
      if (c.x < 1.0 || c.y < 1.0) { a = 0.66; }
      else if (c.x < 2.0 || c.y > sz.y - 1.5) { a *= 1.13; }
      else if ((c.x == 3.0 || c.x == sz.x - 2.0) && (c.y == 3.0 || c.y == sz.y - 3.0)) { a = 0.74; }
      if (h2 > 0.72 && sz.x > 20.0 && c.x > 6.0 && c.x < 17.0 && c.y > 4.0 && c.y < sz.y - 4.0) {
        a = select(0.86, 0.6, c.x == 7.0 || c.x == 16.0 || c.y == 5.0 || c.y == sz.y - 5.0);
      }
      a *= 1.0 - 0.26 * smoothstep(0.55, 0.78, grime);
      o.albedo = mix(0.98, a, fade);
    }
    case MAT_VENT: {
      let q = floor(uv.y / T * 1.0); let k = q - 4.0 * floor(q / 4.0);
      o.albedo = mix(0.5, select(select(0.18, 0.55, k == 1.0), 1.15, k == 3.0), fade); o.gloss = 0.5;
    }
    case MAT_HAZARD: {
      let q = floor(uv / T); let k = (q.x + q.y) - 12.0 * floor((q.x + q.y) / 12.0);
      let wear = step(0.965, g) + step(0.66, grime) * step(0.72, g);
      o.albedo = mix(0.65, select(0.16, 1.25, k < 6.0), max(fade, 0.6)); o.ramp = select(STEEL, HAZARD, k < 6.0);
      if (wear > 0.5 && fade > 0.5) { o.albedo = 0.5; o.ramp = STEEL; }
    }
    case MAT_CHEVRON: {
      let x = abs(uv.x); let paint = x < 0.135 && !(x > 0.045 && x < 0.075);
      o.albedo = select(0.95, 1.1, paint) - 0.2 * step(0.9, g) * fade; o.ramp = select(255u, TRIM, paint && !(g > 0.95 && fade > 0.5));
    }
    case MAT_GLASS: { o.albedo = 0.35; o.gloss = 2.0; o.clip = 1.0; }
    case MAT_WOOD: {
      let q = floor(vec2f(uv.x, uv.y) / 0.03); let plank = floor(q.y / 6.0);
      let grain = hash21(vec2f(floor(q.x / 5.0) + plank * 9.0, q.y));
      var a = 0.72 + 0.35 * step3(grain); if (q.y - plank * 6.0 < 1.0) { a = 0.42; }
      o.albedo = mix(0.85, a, fade); o.gloss = 0.6;
    }
    case MAT_FABRIC: {
      let q = floor(uv / 0.03); let k = abs(q.x + q.y) % 2.0;
      o.albedo = mix(0.9, 0.78 + 0.22 * k - 0.1 * step(0.8, g), fade); o.gloss = 0.2;
    }
    case MAT_ROCKY: {
      o.albedo = mix(0.9, 0.62 + 0.5 * step3(0.6 * g + 0.4 * grime), fade); o.gloss = 0.3;
    }
    case MAT_NOZZLE: {
      let r = length(uv); let ring = floor(r * 9.0);
      o.emit = mix(1.3, 0.35, saturate(r)) * (0.85 + 0.3 * (ring % 2.0)); o.albedo = 0.2;
    }
    case MAT_ENAMEL: {
      let chip = step(0.955, g) * step(0.45, grime);
      o.albedo = 1.15 - 0.75 * chip; o.gloss = 2.0; if (chip > 0.5) { o.ramp = RUST; }
    }
    case MAT_KEYS: { // uv.x along the keyboard in key widths, uv.y 0 front .. 1 back
      let k = floor(uv.x); let f = uv.x - k; let oc = k - 7.0 * floor(k / 7.0);
      var a = 1.25; if (f < 0.12) { a = 0.35; }
      let black = (oc != 2.0 && oc != 6.0);
      if (uv.y > 0.42 && ((black && f > 0.66) || (oc != 0.0 && oc != 3.0 && f < 0.32))) { a = 0.06; }
      o.albedo = a; o.gloss = 1.5; o.ramp = WHITE;
    }
    case MAT_BOOKS: { // uv.x in book widths, uv.y 0..1 up the shelf
      let k = floor(uv.x); let f = uv.x - k; let h = hash11(k + 4.0); let id = u32(hash11(k * 1.7 + 9.0) * 7.0);
      o.albedo = select(0.75 + 0.4 * hash11(k + 31.0), 0.25, f < 0.14); o.gloss = 0.4;
      let ramps = array<u32, 7>(RUST, COLD, HAZARD, STEEL, SODIUM, SLATE, VEIN_B);
      o.ramp = ramps[id];
      if (uv.y > 0.62 + 0.3 * h) { o.albedo = 0.05; o.ramp = ROCK; }
      let b = floor(uv.y * 12.0); if (b == 2.0 || b == 6.0) { o.albedo *= 1.5; }
    }
    case MAT_TREAD: {
      let q = floor(uv / T); let k = (q.x + 2.0 * (q.y - 2.0 * floor(q.y / 2.0))) - 4.0 * floor((q.x + 2.0 * (q.y - 2.0 * floor(q.y / 2.0))) / 4.0);
      o.albedo = mix(0.75, select(0.6, 1.2, k < 1.0), fade);
    }
    case MAT_FLAME: { // uv.x around, uv.y 0 base .. 1 tip
      let q = floor(uv.y * 9.0 - F.song * 34.0);
      o.emit = (1.35 - uv.y * 1.05) * (0.8 + 0.35 * hash21(vec2f(q, seed)));
      o.albedo = 0.0; o.clip = 2.0 + saturate(1.25 - uv.y * 1.5); // density for the dither below
    }
    case MAT_DRILL: { // uv.x around 0..1, uv.y along 0..1
      let s = fract(uv.x * 3.0 + uv.y * 5.0); let k = floor(s * 6.0);
      o.albedo = select(select(0.8, 1.35, k == 0.0), 0.28, k > 3.0) - 0.12 * step(0.85, g); o.gloss = 1.4;
    }
    default: {
      o.albedo = mix(1.0, 0.90 + 0.16 * step3(0.55 * g + 0.45 * grime), fade);
    }
  }
  return o;
}
