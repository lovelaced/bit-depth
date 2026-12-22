@group(0) @binding(0) var src: texture_2d_array<f32>;
@group(0) @binding(1) var dst: texture_storage_2d_array<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn down(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(dst))) { return; }
  var s = vec4f(0.0); let q = id.xy * 2u;
  for (var i = 0u; i < 4u; i++) { s += textureLoad(src, q + vec2u(i & 1u, i >> 1u), id.z, 0); }
  // The mask stays an average: at a distance it becomes a dither weight between the two ramps.
  textureStore(dst, id.xy, id.z, s * 0.25);
}
