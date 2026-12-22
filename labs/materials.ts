// t = 0..30: one tile at 4x, tiled 3x3 at 1:1, then height, emission and mask.
// t = 100, 101: every tile at 1:1. t = 200 + set + palette * 10: a lit corridor.
import { indexedLab } from './kit.ts';
import { LAYER, createMaterials, materialsMetaWgsl } from '../src/world/materials.ts';
import type { MaterialName } from '../src/world/materials.ts';
import { baseState } from '../src/engine/state.ts';
import { ypr } from '../src/engine/math.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { RAMP } from '../src/engine/ramps.ts';
import { Shared } from '../src/engine/shared.ts';
import { GBUFFER_TARGETS, DEPTH_STATE } from '../src/engine/types.ts';
import { shader } from '../src/gpu/shader.ts';
import metaFile from '../src/wgsl/materials_meta.wgsl?raw';

// left/right wall, ceiling, alternate wall, floor, end wall
const SETS: [MaterialName, MaterialName, MaterialName, MaterialName, MaterialName][] = [
  ['rock_a', 'rock_b', 'rock_vein', 'rock_floor', 'door_skin'],
  ['steel_panel_a', 'light_strip', 'tech_panel', 'floor_tread', 'door_blue'],
  ['riveted_steel', 'light_square', 'pipe_wall', 'grate', 'door_red'],
  ['concrete_worn', 'cable_wall', 'steel_panel_b', 'hazard', 'door_yellow'],
  ['flesh_a', 'flesh_b', 'rib_bone', 'water_surface', 'eye_iris'],
];

indexedLab(async (gpu) => {
  if (metaFile !== materialsMetaWgsl()) throw new Error('wgsl/materials_meta.wgsl is out of date');
  const mod = await shader(gpu, 'materials_lab');
  const pipe = (entry: string) => gpu.device.createRenderPipelineAsync({
    layout: gpu.device.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu)] }),
    vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: entry, targets: GBUFFER_TARGETS },
    depthStencil: { ...DEPTH_STATE, depthCompare: 'always' },
  });
  const [tile, hall] = await Promise.all([pipe('tile'), pipe('hall')]);
  const names = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
  return {
    layers: [{ draw(p, f) { p.setPipeline(f.t >= 200 ? hall : tile); p.draw(3); } }],
    state(t) {
      const s = baseState(t);
      const v = Math.floor(t);
      s.user[0] = v;
      if (v < 200) { s.post.bloom = 0.15; s.post.dither = 0; return s; }
      const k = (v - 200) % 10;
      s.palette.a.set(PALETTES[names[Math.floor((v - 200) / 10) % names.length]]);
      s.user[1] = k;
      SETS.forEach((q, i) => q.slice(0, 4).forEach((n, j) => { s.user[4 + i * 4 + j] = LAYER[n]; }));
      s.user[2] = LAYER[SETS[k % 5][4]];
      s.cam = { ...s.cam, pos: [-0.8, 0.2, 1], basis: ypr(0.14, 0.02) };
      s.ambient = 0.03;
      s.lights = [
        { pos: [0, 3.2, 12], range: 16, lum: 5, ramp: RAMP.SODIUM },
        { pos: [1, 3.2, 27], range: 14, lum: 4, ramp: RAMP.COLD },
        { pos: [-0.8, -0.3, 1], range: 40, lum: 7, ramp: RAMP.WHITE, dir: [0.14, 0, 0.99], cosOuter: 0.8, cosInner: 0.95 },
      ];
      return s;
    },
  };
}, async (gpu) => ({
  materials: (await createMaterials(gpu)).tex,
  signs: gpu.device.createTexture({ size: [1, 1], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING }),
}));
