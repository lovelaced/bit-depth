// The opening shot while it is still the start screen. Nothing here runs once the demo is under way.
import { add, lookAt, mix, mixB, norm, sub } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import type { FrameState } from '../../engine/types.ts';
import { BEAT } from '../../timeline.ts';
import type { MineFx } from '../../world/minelayer.ts';
import { YARD_LEN } from '../../world/route.ts';
import type { Ctx, Prelude } from '../context.ts';

/** With everything at 1, `hold` and `glow` at 0 and the clock at song time, this changes nothing. */
export function prelude(ctx: Ctx, s: FrameState, fx: MineFx, p: Prelude): void {
  fx.boot = [p.bulbs, p.bits, p.glow];
  const v = ctx.cockpit.view;
  v.digits = p.digits;
  v.power = p.dash;
  s.world = p.clock;
  s.beat = p.clock / BEAT;
  s.tick = Math.floor(p.clock * 60);
  s.ambient *= mix(0.3, 1, p.power);
  for (const l of s.lights) l.lum *= p.power;
  s.headlight *= p.lamp * mix(1, 2.2, p.hold);
  if (p.hold <= 0) return;
  const on: V3 = [p.aim[0], p.aim[1], YARD_LEN];
  s.shipBasis = mixB(s.shipBasis, lookAt(s.shipPos, on), p.hold);
  // The beam lands as a pool of light a little in front of the wall.
  const back = norm(sub(s.shipPos, on));
  s.lights.push({ pos: add(on, [back[0] * 4.2, back[1] * 4.2, back[2] * 4.2]), range: 11, lum: 15 * p.hold * p.lamp, ramp: RAMP.WHITE });
}
