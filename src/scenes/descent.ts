// Scenes 1 to 3 up to the two worlds, bars 0-63.
import { PALETTES, cycleRamps, mixPalettes } from '../engine/palettes.ts';
import { RAMP } from '../engine/ramps.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { score } from '../score/index.ts';
import type { Ctx, Scene } from './context.ts';
import { flyIn } from './inbound.ts';
import { smooth } from './util.ts';

export async function createDescent(ctx: Ctx): Promise<Scene> {
  const layers: Layer[] = [ctx.mine, ctx.props, ctx.cockpit];
  return {
    layers: () => layers,
    state(t: number, s: FrameState): FrameState {
      const { bar, fx } = flyIn(ctx, t, s);
      const P = s.palette;
      if (bar >= 48) mixPalettes(P.a, PALETTES.acid, PALETTES.meat, 0.5 - 0.5 * Math.cos((bar - 48) * 0.7));
      else if (bar >= 39.5) P.a.set(PALETTES.wrong);
      if (bar >= 40) cycleRamps(P.a, [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C], score.lanes.kick.count(t));
      fx.melt = smooth(40, 44, bar);
      fx.liquid = smooth(55.5, 57, bar);
      fx.breathe = 0.32 * smooth(32, 32.3, bar) * (1 - smooth(32.7, 33, bar));
      s.mineLamps?.();
      return s;
    },
  };
}
