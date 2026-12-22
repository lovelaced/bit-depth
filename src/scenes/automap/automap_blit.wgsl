// Puts the map picture straight into the G-buffer, pixel for pixel, exactly as the cockpit glass shows it.
//#include "gbuffer"
struct Blit { gain: f32, glow: f32, fade: f32, over: f32 } // over: 1 = only where there is a line
@group(1) @binding(0) var<uniform> B: Blit;
@group(1) @binding(1) var map: texture_2d<f32>;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.5, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> GOut {
  let t = textureLoad(map, vec2i(pos.xy), 0);
  let lum = t.r * B.gain * B.fade;
  if (B.over > 0.5 && lum < 0.04) { discard; }
  // Until the glow comes in this must match the glass to the last bit, so it is kept out of the bloom.
  let quiet = select(0u, FLAG_NOBLOOM | FLAG_COCKPIT, B.glow <= 0.0);
  // Only green and white lines glow. A colored halo this faint would fall to the muddy end of its ramp.
  let ramp = u32(round(t.g * 15.0));
  let glow = select(0.0, lum * (0.12 + t.b) * B.glow, ramp == PHOSPHOR || ramp == WHITE);
  return GOut(vec4f(lum, glow, 0.0, 50.0), vec4u(ramp, 0u, FLAG_NOFOG | FLAG_NOEDGE | quiet, 0u), vec4f(0.5, 0.5, 0.5, 0.0));
}
