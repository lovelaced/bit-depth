// The veins. They wake up along the gallery, then carry one runner of light per acid note.
import { score } from '../../score/index.ts';
import { BAR } from '../../timeline.ts';
import type { Flight } from '../../world/flight.ts';
import { flightAt } from '../../world/flight.ts';
import type { MineFx } from '../../world/minelayer.ts';
import type { Ctx } from '../context.ts';
import { mix, smooth } from '../util.ts';
import { drillPulses } from './dressing.ts';

export function veins(ctx: Ctx, fx: MineFx, now: Flight, t: number): void {
  const bar = t / BAR;
  if (bar < 40) fx.pulses.length = 0;
  // Bar 32 holds its breath: the pipes stop with everything else.
  // Afterwards they quietly make up the distance, so later scenes find them where flyIn() puts them.
  fx.flow = 2.2 * (t - Math.min(Math.max(t - 32 * BAR, 0), BAR) * (1 - smooth(34, 39, bar)));
  if (bar < 24) {
    fx.vein = [mix(3, 2, smooth(18, 23, bar)), mix(0.1, 0.2, smooth(16, 23, bar)), 0.62 * smooth(14.5, 23.5, bar)];
    fx.pipeGlow = 0.55 * smooth(15, 23, bar);
    fx.pulses.push(...drillPulses(now));
    return;
  }
  if (bar < 40) {
    const dark = bar >= 39 && bar < 39.5;
    fx.veins = dark ? 0 : 1;
    fx.vein = [dark ? 1 : mix(2, 1, smooth(24, 28, bar)), dark ? 0.0001 : 0.075, 1];
    fx.pipeGlow = dark ? 0 : bar < 39.5 ? 0.45 - 0.2 * smooth(31, 31.8, bar) * (1 - smooth(33.4, 34.4, bar)) : 0.7;
    if (dark || (bar >= 31.9 && bar < 33)) return;
    const l = score.lanes.acid;
    for (let i = l.index(t), q = 0; i >= 0 && q < 8; i--, q++) {
      const e = l.events[i];
      const age = t - e.t;
      if (age > 2) break;
      // Starts beside us and runs ahead along the wall, faster than we fly.
      const s0 = flightAt(ctx.world, e.t / BAR, ctx.calm).s + 3;
      const amp = (0.65 + 0.5 * e.vel) * smooth(0, 0.03, age) * (1 - smooth(1.2, 2, age)) * (1 - smooth(31.6, 31.9, bar) * (bar < 32 ? 1 : 0));
      fx.pulses.push({ s: s0 + age * 62, amp, ramp: e.note % 3, width: -3.2 });
    }
  }
}
