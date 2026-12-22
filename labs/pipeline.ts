import { indexedLab } from './kit.ts';
import { baseState } from '../src/engine/state.ts';
import { lookAt } from '../src/engine/math.ts';
import { MeshBuilder, VERTEX_LAYOUT } from '../src/meshes/mesh.ts';
import { DEPTH_STATE, GBUFFER_TARGETS } from '../src/engine/types.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { RAMP } from '../src/engine/ramps.ts';
import { Shared } from '../src/engine/shared.ts';
import { shader } from '../src/gpu/shader.ts';

indexedLab(async (gpu) => {
  const b = new MeshBuilder();
  for (let i = 0; i < 16; i++) b.box([(i - 7.5) * 1.1, 0.5, 0], [0.45, 0.5, 0.45], { ramp: i, part: i, albedo: 0.7 });
  b.box([0, -0.1, 0], [12, 0.1, 6], { ramp: RAMP.ROCK, part: 40, albedo: 0.5 });
  b.box([0, 2, 5], [12, 3, 0.1], { ramp: RAMP.STEEL, part: 41, albedo: 0.5 });
  b.box([-6, 3.6, 3], [0.8, 0.1, 0.1], { ramp: RAMP.SODIUM, part: 42, emit: 3 });
  b.box([6, 3.6, 3], [0.8, 0.1, 0.1], { ramp: RAMP.COLD, part: 43, emit: 3 });
  const m = b.build();
  const vb = gpu.device.createBuffer({ size: m.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  gpu.queue.writeBuffer(vb, 0, m.vertices);
  const mod = await shader(gpu, 'testmesh');
  const pipe = await gpu.device.createRenderPipelineAsync({
    layout: gpu.device.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu)] }),
    vertex: { module: mod, buffers: [VERTEX_LAYOUT] }, fragment: { module: mod, targets: GBUFFER_TARGETS },
    depthStencil: DEPTH_STATE, primitive: { cullMode: 'back', frontFace: 'cw' },
  });
  const names = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
  return {
    layers: [{ draw(p) { p.setPipeline(pipe); p.setVertexBuffer(0, vb); p.draw(m.count); } }],
    state(t) {
      const s = baseState(t);
      s.cam = { ...s.cam, pos: [0, 3.2, -8.5], basis: lookAt([0, 3.2, -8.5], [0, 1, 0]) };
      s.lights = [
        { pos: [-6, 3.4, 2.6], range: 14, lum: 4, ramp: RAMP.SODIUM },
        { pos: [6, 3.4, 2.6], range: 14, lum: 4, ramp: RAMP.COLD },
        { pos: [0, 4, -6], range: 20, lum: 3, ramp: RAMP.WHITE },
      ];
      s.palette.a.set(PALETTES[names[Math.floor(t) % names.length]]);
      s.post.waveCenter = [0, 0, 0]; s.post.waveRadius = t >= 20 ? 5 : -1;
      if (t >= 30) s.post.line = 1;
      return s;
    },
  };
});
