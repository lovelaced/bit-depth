// Bars 150.6 to 152: the way out of the arena. The mine is drawn through the exit portal, lit and burning
// the way the escape will have it, so flying through changes nothing on screen.
import { add, invB, mulB, sub, xform, ypr } from '../engine/math.ts';
import type { MeshInstance } from '../engine/meshlayer.ts';
import { RAMP } from '../engine/ramps.ts';
import { baseState } from '../engine/state.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { BAR } from '../timeline.ts';
import { curveAt, flightAt } from '../world/flight.ts';
import { poseInSeg } from '../world/mine.ts';
import { MOUTH } from '../world/route.ts';
import { metersToMouth } from '../world/speed.ts';
import { EXIT_OPEN } from './arena/arena.ts';
import type { Arena } from './arena/arena.ts';
import type { Ctx, Scene } from './context.ts';
import { gateBlocks, gateSize } from './numerals.ts';

/** The first moment at which the camera is inside the shaft. */
export const THROUGH = 152.03;
export { EXIT_OPEN };

export function createBreakout(ctx: Ctx, arena: Arena, escape: Scene): Scene {
  const { world, mine, props } = ctx;
  const start = 152 * BAR;
  let scratch: FrameState | undefined;
  const blocks: MeshInstance[] = [];
  // The number 256 hangs a bar into the shaft. Find it from the portal's side.
  const home = flightAt(world, 152, ctx.calm);
  const at = curveAt(world, world.escape, MOUTH + metersToMouth(153));
  const gate = poseInSeg(world.mine, world.escape, at, at.i, home.i);
  return {
    layers: (t): Layer[] => [...arena.layers(t), mine, props],
    state(t, s) {
      const bar = t / BAR;
      scratch = escape.state(Math.max(t, start), baseState(Math.max(t, start), scratch));
      const fx = mine.fx;
      props.clear();
      const f = arena.state(t, s);
      const view = arena.mineView(bar);
      mine.fx = { ...fx, ...view, flow: -t * 9, pulses: [] };
      const back = invB(view.toSeg.basis);
      blocks.length = 0;
      const pose = { seg: gate.seg, pos: xform(back, sub(gate.pos, view.toSeg.pos)), basis: mulB(back, mulB(gate.basis, ypr(Math.PI, 0))) };
      gateBlocks('256', pose, gateSize('256'), RAMP.WHITE, metersToMouth(152) - metersToMouth(153) + (start - t) * 45, t, blocks);
      props.set('block', blocks);
      f.lights.push({ pos: add(pose.pos, xform(pose.basis, [0, 0, -1.5])), range: 30, lum: 3.2, ramp: RAMP.WHITE });
      return f;
    },
  };
}
