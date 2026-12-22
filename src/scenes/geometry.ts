// Scene 4, bars 72-87: the 540 degree twist, the ship beside us, and one pillar with three rooms. Placeholder.
import { PALETTES } from '../engine/palettes.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import type { Ctx, Scene } from './context.ts';
import { flyIn } from './inbound.ts';

export async function createGeometry(ctx: Ctx): Promise<Scene> {
  const layers: Layer[] = [ctx.mine, ctx.props, ctx.cockpit];
  return {
    layers: () => layers,
    state(t: number, s: FrameState): FrameState {
      flyIn(ctx, t, s);
      s.palette.a.set(PALETTES.meat);
      s.mineLamps?.();
      return s;
    },
  };
}
