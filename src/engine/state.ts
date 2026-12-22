import { score } from '../score/index.ts';
import { BAR, BEAT, sceneAt } from '../timeline.ts';
import { IDENT } from './math.ts';
import { PALETTES, newPaletteFrame } from './palettes.ts';
import { defaultPost } from './types.ts';
import type { CameraPose, FrameState } from './types.ts';

/** A neutral frame for song time t. Scenes overwrite what they need. */
export function baseState(t: number, reuse?: FrameState): FrameState {
  const cam: CameraPose = { pos: [0, 0, 0], basis: IDENT, fovX: (80 * Math.PI) / 180, seg: 0 };
  const palette = reuse?.palette ?? newPaletteFrame();
  palette.a.set(PALETTES.mine);
  palette.b.set(PALETTES.wrong);
  const user = reuse?.user ?? new Float32Array(32);
  user.fill(0);
  const L = score.lanes;
  return {
    t,
    world: t,
    bar: t / BAR,
    beat: t / BEAT,
    tick: Math.floor(t * 60 + 1e-6),
    scene: sceneAt(t).id,
    cam,
    prevCam: cam,
    shipPos: [0, 0, 0],
    shipBasis: IDENT,
    headlight: 1,
    env: { kick: L.kick.env(t, 0.12), snare: L.snare.env(t, 0.12), acid: L.acid.env(t, 0.15), metal: L.metal.env(t, 0.25) },
    fog: 0.02,
    ambient: 0.05,
    lights: [],
    user,
    flags: 0,
    post: defaultPost(),
    palette,
    calm: false,
  };
}
