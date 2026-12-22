// The only place where color exists. Integer upscale, one palette fetch.
struct Look {
  outSize: vec2f, scale: f32, mode: f32,       // mode: 0 normal, 1 raw index buffer, 2 exit scene only, 3 exit behind glass
  origin: vec2f, gamma: f32, pad: f32,         // origin: crop offset when output is not a multiple of scale
  glassC: vec4f, glassR: vec4f, glassU: vec4f, // display plane in view space: center, right / half-width^2, up / half-height^2
  tan: vec4f,
}
@group(0) @binding(0) var<uniform> L: Look;
@group(0) @binding(1) var<storage, read> palette: array<vec4f, 512>;
@group(0) @binding(2) var indexTex: texture_2d<u32>;
@group(0) @binding(3) var exitTex: texture_2d<f32>;
@group(0) @binding(4) var exitSampler: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
/** Where the ray through a screen position meets the display plane: -1..1 across the glass. */
fn onGlass(p: vec2f) -> vec2f {
  let ndc = vec2f(p.x / L.outSize.x * 2.0 - 1.0, 1.0 - p.y / L.outSize.y * 2.0);
  let ray = vec3f(ndc * L.tan.xy, 1.0);
  let n = cross(L.glassR.xyz, L.glassU.xyz);
  let h = ray * (dot(L.glassC.xyz, n) / dot(ray, n)) - L.glassC.xyz;
  return vec2f(dot(h, L.glassR.xyz), dot(h, L.glassU.xyz));
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / L.outSize;
  if (L.mode == 2.0) { return vec4f(textureSampleLevel(exitTex, exitSampler, uv, 0.0).rgb, 1.0); }
  let dim = vec2i(textureDimensions(indexTex));
  let q = clamp(vec2i(floor((pos.xy + L.origin) / L.scale)), vec2i(0), dim - 1);
  let ix = textureLoad(indexTex, q, 0).rg;
  if (L.mode == 1.0) { return vec4f(vec3f(f32(ix.r) / 255.0), 1.0); }
  if (L.mode == 3.0) { // hard edge at the glass, decided at native resolution
    let g = onGlass(pos.xy);
    if (all(abs(g) <= vec2f(1.0)) && ((ix.g & 2u) != 0u || L.glassC.w > 0.5)) {
      // One screen pixel covers more and more of the picture as the glass recedes. Average all of it.
      let dx = (onGlass(pos.xy + vec2f(0.5, 0.0)) - onGlass(pos.xy - vec2f(0.5, 0.0))) * vec2f(0.5, -0.5);
      let dy = (onGlass(pos.xy + vec2f(0.0, 0.5)) - onGlass(pos.xy - vec2f(0.0, 0.5))) * vec2f(0.5, -0.5);
      let size = vec2f(textureDimensions(exitTex));
      let kx = max(0.0, 1.0 - 1.0 / max(length(dx * size), 1e-4));
      let ky = max(0.0, 1.0 - 1.0 / max(length(dy * size), 1e-4));
      var sum = vec3f(0.0);
      for (var j = 0; j < 5; j++) {
        for (var i = 0; i < 5; i++) {
          let o = dx * kx * (f32(i) - 2.0) / 5.0 + dy * ky * (f32(j) - 2.0) / 5.0;
          sum += textureSampleLevel(exitTex, exitSampler, vec2f(g.x, -g.y) * 0.5 + 0.5 + o, 0.0).rgb;
        }
      }
      return vec4f(sum / 25.0, 1.0);
    }
  }
  return palette[ix.r + (ix.g & 1u) * 256u];
}
