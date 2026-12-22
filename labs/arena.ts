// Scenes 5 and 6 on their own. Open in a browser with ?from=96&len=56, or drive it with tools/shot.ts.
//   ?mode=flat   the Keeper as a black shape on a bright field, to judge the silhouette
//   ?seat=0      hide the cockpit
import { indexedLab } from './kit.ts';
import { lookAt } from '../src/engine/math.ts';
import { baseState } from '../src/engine/state.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { arenaDebug, createArena } from '../src/scenes/arena/arena.ts';
import { brightnessReport } from '../src/scenes/arena/palettes.ts';

const q = new URLSearchParams(location.search);
(globalThis as Record<string, unknown>).brightness = brightnessReport;
arenaDebug.flat = q.get('mode') === 'flat';
arenaDebug.noSwarm = arenaDebug.flat || q.has('noswarm');
arenaDebug.noOrbit = q.has('noorbit');
const view = q.get('view')?.split(',').map(Number); // x,y,z,fov looking at the Keeper
indexedLab(async (gpu, shared) => {
  const display = gpu.device.createTexture({
    size: [960, 540], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const arena = await createArena(gpu, shared, { display: q.get('seat') === '0' ? undefined : display.createView(), quality: (q.get('quality') ?? 'high') as 'high' });
  return {
    layers: arena.layers(0),
    state(t) {
      const s = arena.state(t, baseState(t));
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
});
