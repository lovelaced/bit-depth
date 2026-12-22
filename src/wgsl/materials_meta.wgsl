// Generated from world/materials.ts by materialsMetaWgsl(). Do not edit by hand.
const M_ROCK_A = 0u;
const M_ROCK_B = 1u;
const M_ROCK_VEIN = 2u;
const M_ROCK_ICE = 3u;
const M_RIVETED_STEEL = 4u;
const M_STEEL_PANEL_A = 5u;
const M_STEEL_PANEL_B = 6u;
const M_TECH_PANEL = 7u;
const M_LIGHT_STRIP = 8u;
const M_LIGHT_SQUARE = 9u;
const M_GRATE = 10u;
const M_HAZARD = 11u;
const M_DOOR_SKIN = 12u;
const M_DOOR_RED = 13u;
const M_DOOR_BLUE = 14u;
const M_DOOR_YELLOW = 15u;
const M_PIPE_WALL = 16u;
const M_CABLE_WALL = 17u;
const M_CONCRETE_WORN = 18u;
const M_RUST_PLATE = 19u;
const M_FLOOR_TREAD = 20u;
const M_MACHINE_SIDE = 21u;
const M_IRIS_BLADE = 22u;
const M_FLESH_A = 23u;
const M_FLESH_B = 24u;
const M_RIB_BONE = 25u;
const M_WATER_SURFACE = 26u;
const M_ROCK_FLOOR = 27u;
const M_BEAM = 28u;
const M_WOOD = 29u;
const M_EYE_IRIS = 30u;
const M_DOOR_ACCESS = 31u;
// x base ramp, y second ramp, z gloss
const MATERIAL_META = array<vec3f, 32>(
  vec3f(0.0, 1.0, 0.05), // rock_a
  vec3f(1.0, 0.0, 0.1), // rock_b
  vec3f(0.0, 7.0, 0.35), // rock_vein
  vec3f(5.0, 15.0, 0.9), // rock_ice
  vec3f(2.0, 3.0, 0.45), // riveted_steel
  vec3f(2.0, 3.0, 0.5), // steel_panel_a
  vec3f(2.0, 6.0, 0.5), // steel_panel_b
  vec3f(2.0, 14.0, 0.5), // tech_panel
  vec3f(2.0, 4.0, 0.4), // light_strip
  vec3f(2.0, 5.0, 0.4), // light_square
  vec3f(2.0, 3.0, 0.5), // grate
  vec3f(2.0, 6.0, 0.3), // hazard
  vec3f(2.0, 6.0, 0.5), // door_skin
  vec3f(2.0, 13.0, 0.5), // door_red
  vec3f(2.0, 5.0, 0.5), // door_blue
  vec3f(2.0, 6.0, 0.5), // door_yellow
  vec3f(2.0, 3.0, 0.6), // pipe_wall
  vec3f(1.0, 3.0, 0.3), // cable_wall
  vec3f(15.0, 3.0, 0.05), // concrete_worn
  vec3f(3.0, 2.0, 0.2), // rust_plate
  vec3f(2.0, 6.0, 0.6), // floor_tread
  vec3f(6.0, 2.0, 0.35), // machine_side
  vec3f(2.0, 13.0, 0.8), // iris_blade
  vec3f(11.0, 7.0, 0.8), // flesh_a
  vec3f(11.0, 10.0, 0.9), // flesh_b
  vec3f(15.0, 11.0, 0.3), // rib_bone
  vec3f(5.0, 15.0, 1.0), // water_surface
  vec3f(0.0, 3.0, 0.05), // rock_floor
  vec3f(2.0, 3.0, 0.45), // beam
  vec3f(3.0, 0.0, 0.15), // wood
  vec3f(15.0, 10.0, 1.0), // eye_iris
  vec3f(2.0, 5.0, 0.55), // door_access
);
// Blinking for lamps and consoles: 0 or 1 per 8x8 texel block, stepping with `beat`. About a third of blocks blink.
fn materialBlink(uv: vec2f, seed: f32, beat: f32) -> f32 {
  let b = floor(fract(uv) * 16.0); let q = fract(vec2f(b.x * 0.1031 + seed * 0.071, b.y * 0.1130 + seed * 0.037) * 17.17);
  let r = fract((q.x + 1.7) * (q.y + 3.1) * 23.7);
  if (r > 0.34) { return 1.0; }
  return step(0.5, fract(floor(beat * 2.0) * (0.25 + r) + r * 7.0));
}
