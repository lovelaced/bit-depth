// Scene 3, bars 64-71: two worlds in one index buffer.
// Every pixel holds shadeA * 16 + shadeB: the steel corridor in the high four bits, the cathedral in
// the low four. Nothing in the picture changes when one becomes the other. Only the palette does.
import type { FrameState, Layer } from '../engine/types.ts';
import { markers } from '../score/markers.ts';
import { CathedralLayer } from './cathedral/layer.ts';
import { layNave } from './cathedral/nave.ts';
import { dissolve } from './cathedral/palettes.ts';
import { viewAt } from './cathedral/view.ts';
import type { Ctx, Scene } from './context.ts';
import { flyIn } from './inbound.ts';
import { clamp } from './util.ts';

/**
 * For the scenes on either side: show exactly this palette at bar 64.0 and at bar 72.0, with no
 * melt, liquid or feedback left and the levels flyIn() sets. Then packing starts and stops unseen.
 */
export { packedMine } from './cathedral/palettes.ts';

/** From here on frames are not packed. */
const END = 72;

export interface Switch { from: number; to: number; cathedral: boolean }
/** Every change of world, in bars. */
export function switches(calm: boolean): Switch[] {
  if (calm) { // one-bar fades, and one visit less, so that nothing hurries
    return [
      { from: 64, to: 66, cathedral: true }, { from: 68, to: 69, cathedral: false },
      { from: 69, to: 70, cathedral: true }, { from: 71, to: 72, cathedral: false },
    ];
  }
  return markers('worlds').map((m) => {
    const len = m.dur >= 1 ? m.dur : 0.125; // the two-bar dissolve, then half a beat for each swap
    // The last one lands on bar 72 instead of starting there: from then on frames are not packed.
    return m.bar >= END ? { from: END - 0.0625, to: END, cathedral: false } : { from: m.bar, to: m.bar + len, cathedral: m.value > 0.5 };
  });
}

export async function createWorlds(ctx: Ctx): Promise<Scene> {
  const nave = layNave(ctx.world);
  const cathedral = await CathedralLayer.create(ctx.gpu, nave);
  const layers: Layer[] = [ctx.mine, ctx.props, ctx.cockpit];
  // The cockpit goes first: the cathedral is only computed where it leaves the view open.
  const other: Layer[] = [ctx.cockpit, cathedral];
  return {
    layers: () => layers,
    worldB: () => other,
    state(t: number, s: FrameState): FrameState {
      const { bar, flight } = flyIn(ctx, t, s);
      const list = switches(ctx.calm);
      let k = 0;
      while (k + 1 < list.length && bar >= list[k + 1].from) k++;
      const w = list[k];
      const x = clamp((bar - w.from) / (w.to - w.from));
      dissolve(s.palette.a, w.cathedral ? x : 1 - x, w.to - w.from >= 1 ? 0.55 : 0.3, w.cathedral);
      s.palette.b.set(s.palette.a);
      s.post.pack = 1;
      cathedral.view = viewAt(nave, flight.s, t);
      s.mineLamps?.();
      return s;
    },
  };
}
