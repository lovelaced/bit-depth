// t = 0..31: one tile at 4x, tiled 3x3 at 1:1, then height, emission and mask.
// t = 300: sign atlas at 1:1, 301+: zoomed. t = 310..312: solid letters. t = 320: access doors by distance.
// t = 100, 101: every tile at 1:1. t = 200 + set + palette * 10: a lit corridor.
import { indexedLab } from './kit.ts';
import { LAYER, createMaterials, materialsMetaWgsl } from '../src/world/materials.ts';
import type { MaterialName } from '../src/world/materials.ts';
import { createSignAtlas, extrudeText } from '../src/world/lettering.ts';
import { MeshBuilder, VERTEX_LAYOUT } from '../src/meshes/mesh.ts';
import type { MeshData } from '../src/meshes/mesh.ts';
import { baseState } from '../src/engine/state.ts';
import { lookAt, ypr } from '../src/engine/math.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { RAMP } from '../src/engine/ramps.ts';
import { Shared } from '../src/engine/shared.ts';
import { GBUFFER_TARGETS, DEPTH_STATE } from '../src/engine/types.ts';
import { shader } from '../src/gpu/shader.ts';
import metaFile from '../src/wgsl/materials_meta.wgsl?raw';

// left/right wall, ceiling, alternate wall, floor, end wall
const SETS: [MaterialName, MaterialName, MaterialName, MaterialName, MaterialName][] = [
  ['rock_a', 'rock_b', 'rock_vein', 'rock_floor', 'door_skin'],
  ['steel_panel_a', 'light_strip', 'tech_panel', 'floor_tread', 'door_access'],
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
  const [tile, hall, atlas, doors] = await Promise.all([pipe('tile'), pipe('hall'), pipe('atlas'), pipe('doors')]);
  const test = await shader(gpu, 'testmesh');
  const solid = await gpu.device.createRenderPipelineAsync({
    layout: gpu.device.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu)] }),
    vertex: { module: test, buffers: [VERTEX_LAYOUT] }, fragment: { module: test, targets: GBUFFER_TARGETS },
    depthStencil: DEPTH_STATE, primitive: { cullMode: 'back', frontFace: 'cw' },
  });
  const text = (lines: string[], size: number, step: number): { m: MeshData; vb: GPUBuffer } => {
    const b = new MeshBuilder();
    lines.forEach((l, i) => extrudeText(b, l, {
      size, depth: size * 0.3, at: [0, ((lines.length - 1) / 2 - i) * step, 0], middle: true,
      front: { ramp: RAMP.HAZARD, albedo: 0.75, gloss: 0.4, part: 1 }, edge: { ramp: RAMP.HAZARD, albedo: 0.95, gloss: 0.6, part: 1 },
      side: { ramp: RAMP.STEEL, albedo: 0.4, part: 2 },
    }));
    const m = b.build();
    const vb = gpu.device.createBuffer({ size: m.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(vb, 0, m.vertices);
    return { m, vb };
  };
  const texts = [text(['256 128 64', '16 4 2'], 3, 3.8), text(['ABCDEFGHIJKLM', 'NOPQRSTUVWXYZ', "0123456789", ".,!?:-+/&()<>'"], 1.5, 2.1), text(['JET', 'WITH CLAUDE'], 2.2, 3)];
  const names = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
  return {
    layers: [{
      draw(p, f) {
        const v = Math.floor(f.t);
        if (v >= 310 && v < 320) {
          const x = texts[(v - 310) % texts.length];
          p.setPipeline(solid);
          p.setVertexBuffer(0, x.vb);
          p.draw(x.m.count);
          return;
        }
        p.setPipeline(v >= 320 ? doors : v >= 300 ? atlas : v >= 200 ? hall : tile);
        p.draw(3);
      },
    }],
    state(t) {
      const s = baseState(t);
      const v = Math.floor(t);
      s.user[0] = v;
      if (v < 200) { s.post.bloom = 0.15; s.post.dither = 0; return s; }
      if (v >= 320) return s;
      if (v >= 310) {
        const far = t - v > 0.85 ? 4 : 1; // .9 shows the text from 50 m
        const eye = [far > 1 ? 0 : Math.floor((t - v) * 10) - 3, 1.5, -13 * far] as const;
        s.cam = { ...s.cam, pos: eye, basis: lookAt(eye, [0, 0, 0]) };
        s.lights = [
          { pos: [-8, 7, -12], range: 60, lum: 60, ramp: RAMP.WHITE },
          { pos: [9, -3, -5], range: 30, lum: 9, ramp: RAMP.COLD },
        ];
        return s;
      }
      if (v >= 300) {
        s.post.dither = 0;
        s.post.bloom = 0.2;
        s.user[1] = v === 300 ? 1 : 3;
        if (v > 300) { s.user[2] = ((v - 301) % 3) * 320; s.user[3] = Math.floor((v - 301) / 3) * 90; }
        return s;
      }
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
  signs: createSignAtlas(gpu).tex,
}));
