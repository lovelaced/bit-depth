// The cathedral on its own, without mine or cockpit. ?gray=1 shows bare brightness.
import { indexedLab } from './kit.ts';
import { baseState } from '../src/engine/state.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { flightAt } from '../src/world/flight.ts';
import { buildMine } from '../src/world/route.ts';
import { CathedralLayer } from '../src/scenes/cathedral/layer.ts';
import { layNave } from '../src/scenes/cathedral/nave.ts';
import { viewAt } from '../src/scenes/cathedral/view.ts';
import { CATHEDRAL_COLORS, flat } from '../src/scenes/cathedral/palettes.ts';

const gray = new URLSearchParams(location.search).has('gray');
indexedLab(async (gpu) => {
  const w = buildMine();
  const nave = layNave(w);
  const layer = await CathedralLayer.create(gpu, nave);
  const pal = gray ? PALETTES.paper : flat(CATHEDRAL_COLORS);
  return {
    layers: [layer],
    state(t) {
      const s = baseState(t);
      const f = flightAt(w, t / 1.5);
      s.cam = { pos: f.ship.pos, basis: f.ship.basis, fovX: (80 * Math.PI) / 180, seg: f.ship.seg };
      s.prevCam = s.cam;
      s.post.exposure = 1.3;
      s.post.bloom = 0;
      s.palette.a.set(pal);
      layer.view = viewAt(nave, f.s, t);
      return s;
    },
  };
});
