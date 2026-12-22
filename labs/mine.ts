import { indexedLab } from './kit.ts';
import { baseState } from '../src/engine/state.ts';
import { flightAt, relate } from '../src/world/flight.ts';
import { buildMine } from '../src/world/route.ts';
import { MineBuffers, MineLayer, defaultFx } from '../src/world/minelayer.ts';
import { smooth } from '../src/engine/math.ts';
import { BAR } from '../src/timeline.ts';
import { createMaterials, LAYER } from '../src/world/materials.ts';

indexedLab(async (gpu) => {
  const w = buildMine();
  const buffers = new MineBuffers(gpu, w.mine, LAYER, { data: new Uint8Array(), rects: new Map(), letters: new Map() });
  const layer = await MineLayer.create(gpu, buffers);
  return {
    layers: [layer],
    state(t) {
      const s = baseState(t);
      const bar = t / BAR;
      const f = flightAt(w, bar);
      const g = flightAt(w, bar - 1 / 90);
      s.cam = { pos: f.ship.pos, basis: f.ship.basis, fovX: (80 * Math.PI) / 180, seg: f.ship.seg };
      const p = relate(w, g, f);
      s.prevCam = { ...s.cam, pos: p.pos, basis: p.basis };
      s.shipPos = f.ship.pos;
      s.shipBasis = f.ship.basis;
      layer.shipS = f.s;
      layer.fx = { ...defaultFx(), flow: t * 6, door: (i) => { const q = w.mine.segs[i]; return q.doorBar < 0 ? 1 : smooth(q.doorBar, q.doorBar + 0.45, bar); } };
      return s;
    },
  };
}, async (gpu) => ({
  materials: (await createMaterials(gpu)).tex,
  signs: gpu.device.createTexture({ size: [1, 1], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING }),
}));
