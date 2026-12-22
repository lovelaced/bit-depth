// The mine's wall textures, painted by a compute shader before playback.
//
// Texture: rgba8unorm, 128 x 128 texels, one layer per material, full mips. One tile covers 8 x 8 m.
//   r  linear albedo (painted in perceived tone, stored as tone^1.7)
//   g  height, 0.5 = flush
//   b  emission 0..1
//   a  second-ramp mask: 0 = the material's base ramp, 1 = its second ramp
// Row 0 is the TOP of the wall: v grows downward. Painted light comes from the top left.
// u runs along the tunnel for pipe_wall, cable_wall, light_strip, rock_vein and rock_floor.
import type { Gpu } from '../gpu/device.ts';
import { shader } from '../gpu/shader.ts';
import { RAMP } from '../engine/ramps.ts';

export const MATERIAL_SIZE = 128;
/** Meters covered by one tile. */
export const MATERIAL_METERS = 8;

export interface MaterialMeta {
  base: number;
  second: number;
  gloss: number;
}
const m = (base: number, second: number, gloss: number): MaterialMeta => ({ base, second, gloss });

/** Order is the texture layer. Keep in step with the switch in wgsl/materials.wgsl and with wgsl/materials_meta.wgsl. */
export const MATERIALS = {
  rock_a: m(RAMP.ROCK, RAMP.SLATE, 0.05),
  rock_b: m(RAMP.SLATE, RAMP.ROCK, 0.1),
  rock_vein: m(RAMP.ROCK, RAMP.VEIN_A, 0.35),
  rock_ice: m(RAMP.COLD, RAMP.WHITE, 0.9),
  riveted_steel: m(RAMP.STEEL, RAMP.RUST, 0.45),
  steel_panel_a: m(RAMP.STEEL, RAMP.RUST, 0.5),
  steel_panel_b: m(RAMP.STEEL, RAMP.HAZARD, 0.5),
  tech_panel: m(RAMP.STEEL, RAMP.PHOSPHOR, 0.5),
  light_strip: m(RAMP.STEEL, RAMP.SODIUM, 0.4),
  light_square: m(RAMP.STEEL, RAMP.COLD, 0.4),
  grate: m(RAMP.STEEL, RAMP.RUST, 0.5),
  hazard: m(RAMP.STEEL, RAMP.HAZARD, 0.3),
  door_skin: m(RAMP.STEEL, RAMP.HAZARD, 0.5),
  door_red: m(RAMP.STEEL, RAMP.TRIM, 0.5),
  door_blue: m(RAMP.STEEL, RAMP.COLD, 0.5),
  door_yellow: m(RAMP.STEEL, RAMP.HAZARD, 0.5),
  pipe_wall: m(RAMP.STEEL, RAMP.RUST, 0.6),
  cable_wall: m(RAMP.SLATE, RAMP.RUST, 0.3),
  concrete_worn: m(RAMP.WHITE, RAMP.RUST, 0.05),
  rust_plate: m(RAMP.RUST, RAMP.STEEL, 0.2),
  floor_tread: m(RAMP.STEEL, RAMP.HAZARD, 0.6),
  machine_side: m(RAMP.HAZARD, RAMP.STEEL, 0.35),
  iris_blade: m(RAMP.STEEL, RAMP.TRIM, 0.8),
  flesh_a: m(RAMP.FLESH, RAMP.VEIN_A, 0.8),
  flesh_b: m(RAMP.FLESH, RAMP.ACID, 0.9),
  rib_bone: m(RAMP.WHITE, RAMP.FLESH, 0.3),
  water_surface: m(RAMP.COLD, RAMP.WHITE, 1.0),
  rock_floor: m(RAMP.ROCK, RAMP.RUST, 0.05),
  beam: m(RAMP.STEEL, RAMP.RUST, 0.45),
  wood: m(RAMP.RUST, RAMP.ROCK, 0.15),
  eye_iris: m(RAMP.WHITE, RAMP.ACID, 1.0),
  /** Locked access doors. Override the second ramp for each key color. Splits at u = 0.5. */
  door_access: m(RAMP.STEEL, RAMP.COLD, 0.55),
} as const satisfies Record<string, MaterialMeta>;

export type MaterialName = keyof typeof MATERIALS;
export const MATERIAL_NAMES = Object.keys(MATERIALS) as MaterialName[];
export const LAYER = Object.fromEntries(MATERIAL_NAMES.map((n, i) => [n, i])) as Record<MaterialName, number>;

export async function createMaterials(gpu: Gpu): Promise<{ tex: GPUTexture; layer: Record<MaterialName, number> }> {
  const d = gpu.device;
  const layers = MATERIAL_NAMES.length;
  const levels = Math.log2(MATERIAL_SIZE) + 1;
  const tex = d.createTexture({
    label: 'materials', size: [MATERIAL_SIZE, MATERIAL_SIZE, layers], format: 'rgba8unorm', mipLevelCount: levels,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
  });
  const [paint, mip] = await Promise.all([shader(gpu, 'materials'), shader(gpu, 'materials_mip')]);
  const [pPaint, pMip] = await Promise.all([
    d.createComputePipelineAsync({ label: 'paint-materials', layout: 'auto', compute: { module: paint, entryPoint: 'paint' } }),
    d.createComputePipelineAsync({ label: 'mip-materials', layout: 'auto', compute: { module: mip, entryPoint: 'down' } }),
  ]);
  const view = (level: number) => tex.createView({ dimension: '2d-array', baseMipLevel: level, mipLevelCount: 1 });
  const enc = d.createCommandEncoder({ label: 'materials' });
  const run = (p: GPUComputePipeline, resources: GPUTextureView[], size: number) => {
    const pass = enc.beginComputePass();
    pass.setPipeline(p);
    pass.setBindGroup(0, d.createBindGroup({
      layout: p.getBindGroupLayout(0), entries: resources.map((resource, binding) => ({ binding, resource })),
    }));
    const n = Math.ceil(size / 8);
    pass.dispatchWorkgroups(n, n, layers);
    pass.end();
  };
  run(pPaint, [view(0)], MATERIAL_SIZE);
  for (let l = 1; l < levels; l++) run(pMip, [view(l - 1), view(l)], MATERIAL_SIZE >> l);
  gpu.queue.submit([enc.finish()]);
  return { tex, layer: LAYER };
}

/** The source of wgsl/materials_meta.wgsl. `labs/materials.html` checks that the file matches. */
export function materialsMetaWgsl(): string {
  const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
  return [
    '// Generated from world/materials.ts by materialsMetaWgsl(). Do not edit by hand.',
    ...MATERIAL_NAMES.map((n, i) => `const M_${n.toUpperCase()} = ${i}u;`),
    '// x base ramp, y second ramp, z gloss',
    `const MATERIAL_META = array<vec3f, ${MATERIAL_NAMES.length}>(`,
    ...MATERIAL_NAMES.map((n) => {
      const x: MaterialMeta = MATERIALS[n];
      return `  vec3f(${f(x.base)}, ${f(x.second)}, ${f(x.gloss)}), // ${n}`;
    }),
    ');',
    '// Blinking for lamps and consoles: 0 or 1 per 8x8 texel block, stepping with `beat`. About a third of blocks blink.',
    'fn materialBlink(uv: vec2f, seed: f32, beat: f32) -> f32 {',
    '  let b = floor(fract(uv) * 16.0); let q = fract(vec2f(b.x * 0.1031 + seed * 0.071, b.y * 0.1130 + seed * 0.037) * 17.17);',
    '  let r = fract((q.x + 1.7) * (q.y + 3.1) * 23.7);',
    '  if (r > 0.34) { return 1.0; }',
    '  return step(0.5, fract(floor(beat * 2.0) * (0.25 + r) + r * 7.0));',
    '}',
    '',
  ].join('\n');
}
