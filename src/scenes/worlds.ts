// Scene 3, bars 64-71: two worlds in one index buffer. Placeholder until the cathedral lands.
import { PALETTES } from '../engine/palettes.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import type { Ctx, Scene } from './context.ts';
import { flyIn } from './inbound.ts';

export async function createWorlds(ctx: Ctx): Promise<Scene> {
  const layers: Layer[] = [ctx.mine, ctx.props, ctx.cockpit];
  return {
    layers: () => layers,
    state(t: number, s: FrameState): FrameState {
      flyIn(ctx, t, s);
      s.palette.a.set(PALETTES.acid);
      s.mineLamps?.();
      return s;
    },
  };
}
