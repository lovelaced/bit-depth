// Scenes 5 and 6 on their own. Open in a browser with ?from=96&len=56, or drive it with tools/shot.ts.
//   ?mode=flat   the Keeper as a black shape on a bright field, to judge the silhouette
//   ?seat=0      hide the cockpit
//   ?mine=1      draw the real mine behind the exit portal, as the demo does from EXIT_OPEN on
import { indexedLab } from './kit.ts';
import { lookAt } from '../src/engine/math.ts';
import { baseState } from '../src/engine/state.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { arenaDebug, createArena } from '../src/scenes/arena/arena.ts';
import { EXIT_OPEN } from '../src/scenes/arena/handoff.ts';
import type { Layer } from '../src/engine/types.ts';
import { createSignAtlas } from '../src/world/lettering.ts';
import { LAYER, createMaterials } from '../src/world/materials.ts';
import { MineBuffers, MineLayer, defaultFx } from '../src/world/minelayer.ts';
import { buildMine } from '../src/world/route.ts';
import { brightnessReport } from '../src/scenes/arena/palettes.ts';

const q = new URLSearchParams(location.search);
(globalThis as Record<string, unknown>).brightness = brightnessReport;
arenaDebug.flat = q.get('mode') === 'flat';
arenaDebug.noSwarm = arenaDebug.flat || q.has('noswarm');
arenaDebug.noOrbit = q.has('noorbit');
const view = q.get('view')?.split(',').map(Number); // x,y,z,fov looking at the Keeper
const withMine = q.has('mine');
let signs: ReturnType<typeof createSignAtlas>;
indexedLab(async (gpu, shared) => {
  const display = gpu.device.createTexture({
    size: [960, 540], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const world = buildMine();
  const arena = await createArena(gpu, shared, {
    display: q.get('seat') === '0' ? undefined : display.createView(), quality: (q.get('quality') ?? 'high') as 'high', world, mineBehindExit: withMine,
  });
  const layers: Layer[] = [...arena.layers(0)];
  let mine: MineLayer | null = null;
  if (withMine) {
    const m = await MineLayer.create(gpu, new MineBuffers(gpu, world.mine, LAYER, signs.rects));
    mine = m;
    const on = (bar: number) => bar >= EXIT_OPEN;
    layers.push({
      prepare: (_, f) => void (on(f.bar) && m.prepare()),
      draw: (pass, f) => void (on(f.bar) && m.draw(pass)),
      volume: (pass, f) => void (on(f.bar) && m.volume(pass)),
    });
  }
  return {
    layers,
    state(t) {
      const s = arena.state(t, baseState(t));
      if (mine) mine.fx = { ...defaultFx(), ...arena.mineView(s.bar), crumble: 0.35, fire: 0.5, veins: 0.9, wet: 0.8, flow: -t * 9 };
      if (view) {
        const pos = [view[0], view[1], view[2]] as const;
        s.cam = s.prevCam = { pos, basis: lookAt(pos, [view[4] ?? 0, view[5] ?? 1, 0]), fovX: (view[3] * Math.PI) / 180, seg: 0 };
      }
      if (arenaDebug.flat) {
        s.post.bloom = 0;
        s.post.waveRadius = -1;
        s.palette.a.set(PALETTES.paper);
        s.palette.b.set(PALETTES.paper);
      }
      return s;
    },
  };
}, withMine ? async (gpu) => {
  signs = createSignAtlas(gpu);
  return { materials: (await createMaterials(gpu)).tex, signs: signs.tex };
} : undefined);
