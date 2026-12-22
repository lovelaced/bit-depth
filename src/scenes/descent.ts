// Scenes 1 to 3 up to the two worlds, bars 0-63.
import type { FrameState, Layer } from '../engine/types.ts';
import type { Ctx, Scene } from './context.ts';
import { flyIn } from './inbound.ts';
import { smooth } from './util.ts';
import { dress } from './descent/dressing.ts';
import { breathe, infect, watch } from './descent/infect.ts';
import { dimCockpit, doorGlow, lamps, swayHeadlight } from './descent/lamps.ts';
import { look } from './descent/looks.ts';
import { prelude } from './descent/prelude.ts';
import { veins } from './descent/veins.ts';

export async function createDescent(ctx: Ctx): Promise<Scene> {
  const layers: Layer[] = [ctx.mine, ctx.props, ctx.cockpit];
  return {
    layers: () => layers,
    state(t: number, s: FrameState): FrameState {
      const { bar, fx, flight } = flyIn(ctx, t, s);
      dress(ctx, s, flight, t);
      lamps(ctx, fx, flight, t);
      veins(ctx, fx, flight, t);
      swayHeadlight(ctx, s, flight, t);
      fx.ooze2[2] = doorGlow(t);
      // The mouth stays shut until bar 4, then the whole iris swings away.
      fx.exitAperture = bar < 60 ? 6.4 * smooth(4, 4.42, bar) : 0;
      if (bar < 35) breathe(ctx, s, fx, flight, bar);
      if (bar >= 39.5) look(s.palette.a, t);
      watch(ctx, fx, t);
      infect(s, fx, t);
      dimCockpit(s, bar);
      if (ctx.prelude) prelude(ctx, s, fx, ctx.prelude);
      return s;
    },
  };
}
