// Instanced flat-shaded meshes in the shared G-buffer.
//#include "gbuffer"
//#include "mesh_tex"

struct Inst {
  m0: vec4f, m1: vec4f, m2: vec4f, // rows of a 3x4 matrix
  p: vec4f,                        // emission multiplier, flash, damage, seed
  k: vec4u,                        // gbuffer flags, ramp override (255 = none), object id, free
}
@group(1) @binding(0) var<storage, read> instances: array<Inst>;

struct VO {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) @interpolate(flat) n: vec3f,
  @location(2) op: vec3f,
  @location(3) uv: vec2f,
  @location(4) @interpolate(flat) a: vec4u,
  @location(5) @interpolate(flat) b: vec4f,
  @location(6) @interpolate(flat) inst: u32,
  @location(7) @interpolate(flat) on: vec3f,
}

// 0 untouched, then three bands of 64: scorch, vanish, appear. x: visible, y: scorch amount
fn damageState(code: f32, damage: f32) -> vec2f {
  let c = u32(round(code * 255.0));
  if (c == 0u) { return vec2f(1.0, 0.0); }
  if (c < 64u) { return vec2f(1.0, smoothstep(0.0, 0.08, damage - f32(c - 1u) / 62.0)); }
  if (c < 128u) { return vec2f(select(0.0, 1.0, damage < f32(c - 64u) / 63.0 + 0.001), 0.0); }
  return vec2f(select(0.0, 1.0, damage >= f32(c - 128u) / 63.0 + 0.001), 0.0);
}

@vertex fn vs(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f,
              @location(3) a: vec4u, @location(4) b: vec4f) -> VO {
  let I = instances[ii];
  let q = vec4f(p, 1.0);
  let w = vec3f(dot(I.m0, q), dot(I.m1, q), dot(I.m2, q));
  let c0 = vec3f(I.m0.x, I.m1.x, I.m2.x); let c1 = vec3f(I.m0.y, I.m1.y, I.m2.y); let c2 = vec3f(I.m0.z, I.m1.z, I.m2.z);
  let nn = normalize(c0 * (n.x / dot(c0, c0)) + c1 * (n.y / dot(c1, c1)) + c2 * (n.z / dot(c2, c2)));
  let st = damageState(b.z, I.p.z);
  var clip = F.viewProj * vec4f(w, 1.0);
  if (st.x < 0.5) { clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return VO(clip, w, nn, p, uv, a, vec4f(b.x, b.y, st.y, b.w), ii, n.xyz);
}

@fragment fn fs(v: VO) -> GOut {
  let I = instances[v.inst];
  let d = distance(v.wp, F.camPos);
  let V = (F.camPos - v.wp) / max(d, 1e-4);
  var n = normalize(v.n);
  let mat = v.a.y;
  var ramp = v.a.x;
  if (I.k.y < 16u) { ramp = I.k.y; }
  let px = length(fwidth(v.op)); let uvPx = length(fwidth(v.uv));
  let baseE = f32(v.a.z) / 255.0 * 4.0;
  var s = meshSurface(mat, v.uv, v.op, normalize(v.on), px, uvPx, I.p.w);
  if (s.clip > 0.5 && (F.flags & STRIP_SURF) != 0u) { discard; } // no flames or glass in bare wireframe
  if (s.clip >= 2.0) { // flames thin out toward the tip
    let c = vec2u(v.pos.xy); let x = c.x ^ c.y;
    let th = (f32(((x & 1u) << 3u) | ((c.y & 1u) << 2u) | (x & 2u) | ((c.y & 2u) >> 1u)) + 0.5) / 16.0;
    if (th > (s.clip - 2.0) * smoothstep(0.05, 0.75, abs(dot(n, V)))) { discard; }
  } else if (s.clip > 0.5) { // screen-door transparency, the period-correct kind
    let c = vec2u(v.pos.xy);
    let spec = pow(max(dot(reflect(-V, n), normalize(vec3f(0.3, 0.9, 0.2))), 0.0), 14.0);
    if (((c.x + c.y * 2u) & 3u) != 0u && spec < 0.35) { discard; }
    s.albedo += spec;
  }
  if ((F.flags & STRIP_TEX) != 0u) { s = MeshSurf(1.0, 0.0, 1.0, 255u, 0.0); if (mat == MAT_NOZZLE || mat == MAT_FLAME) { s.emit = 1.0; } }
  if (s.ramp < 16u && I.k.y >= 16u) { ramp = s.ramp; }
  let sc = floor(v.op * 22.0 - v.on * 0.05) / 22.0; // burnt blotches on the texel grid
  let scorch = v.b.z * clamp(floor((noise3(sc * 3.1 + 5.0) * 1.5 + 0.12 * hash31(sc * 22.0)) * 4.0) / 3.0, 0.25, 1.0);
  let albedo = v.b.x * s.albedo * (1.0 - 0.86 * scorch);
  let gloss = v.b.y * s.gloss * (1.0 - scorch);
  let emit = (baseE * select(1.0, s.emit, mat >= 200u) + select(s.emit * 0.0, s.emit, mat > 0u && mat < 200u)) * I.p.x;

  var lum = 0.0; var tint = 0u; var w = 0.0;
  if ((F.flags & STRIP_LIGHT) != 0u) {
    lum = albedo * 0.85 + emit;
  } else if ((F.flags & GRAPHIC) != 0u) {
    // Ink with paper highlights on surfaces that face up. Outlines come from the post pass.
    let k = dot(n, vec3f(0.0, 0.94, -0.34));
    lum = select(0.0, 2.5, (k > 0.8 && v.b.x > 0.5) || emit > 0.8);
  } else {
    let l = lightMesh(v.wp, n, V, albedo, gloss);
    // A thin rim keeps silhouettes readable against dark rock.
    let nv = saturate(dot(n, V));
    let rim = pow(1.0 - nv, 3.0) * (0.10 + 0.5 * l.lum) * (0.4 + gloss) + F.ambient * 0.5 * pow(1.0 - nv, 2.0);
    lum = l.lum + rim + emit;
    tint = l.tintRamp & 15u;
    w = litWeight(l) * (1.0 - saturate(emit * 2.0));
  }
  lum += I.p.y * (0.7 + 0.3 * albedo); // hit flash
  var glow = emit;
  if ((F.flags & GRAPHIC) != 0u) { glow = 0.0; }
  if ((F.flags & STRIP_SURF) != 0u) { lum = 0.0; glow = 0.0; w = 0.0; }
  var flags = I.k.x;
  if (v.b.w < 0.01) { flags |= FLAG_NOEDGE; }
  let id = f32((I.k.z * 37u + v.a.w * 11u) % 251u + 3u) / 255.0;
  return GOut(vec4f(lum, glow, w, d), vec4u(ramp, tint, flags, 0u), vec4f(octEncode(n), id, 0.0));
}
