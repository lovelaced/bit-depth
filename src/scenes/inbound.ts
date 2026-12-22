// What every scene on the way in shares: the flight, doors, lamps, veins, pickups and the cockpit.
import { PALETTES } from '../engine/palettes.ts';
import type { FrameState } from '../engine/types.ts';
import { score } from '../score/index.ts';
import { BAR } from '../timeline.ts';
import type { Flight } from '../world/flight.ts';
import { defaultFx } from '../world/minelayer.ts';
import type { MineFx } from '../world/minelayer.ts';
import type { Ctx } from './context.ts';
import { placePickups } from './pickups.ts';
import { sit } from './seat.ts';
import { clamp, hash, mix, noise1, smooth } from './util.ts';

export interface Inbound {
  bar: number;
  flight: Flight;
  fx: MineFx;
}

/** Everything works (1), or the blackout of bar 39 (0). */
const powerAt = (bar: number): number => (bar >= 39 && bar < 39.5 ? 0 : 1);

/** Clears the mine and props, seats the camera and sets sensible levels for `t`. Call first, then adjust. */
export function flyIn(ctx: Ctx, t: number, s: FrameState, fovDeg = 80): Inbound {
  const { world, mine, props } = ctx;
  const bar = t / BAR;
  const L = score.lanes;
  props.clear();
  const fx = (mine.fx = defaultFx());
  const flight = sit(ctx, s, t, (fovDeg * Math.PI) / 180);
  const power = powerAt(bar);

  s.palette.a.set(PALETTES.mine);
  fx.veins = bar < 24 ? 0.1 + 0.25 * smooth(16, 23, bar) : mix(0.45, 1, smooth(24, 40, bar));
  // The pipes carry a trickle at first. Past the drills they fill up.
  fx.dry = mix(0.86, 0, smooth(12, 40, bar));
  fx.pipeGlow = mix(0.3, 1, smooth(16, 42, bar));
  fx.flow = t * 2.2;
  fx.wet = 0.7;
  fx.door = (i) => {
    const q = world.mine.segs[i];
    return q.doorBar < 0 ? 1 : smooth(q.doorBar, q.doorBar + 0.42, bar);
  };
  fx.lamp = (i) => {
    const h = hash(i * 31 + 5);
    return power * (h > 0.72 ? clamp(0.75 + 0.45 * noise1(t * 7 + h * 90, i)) : 1);
  };
  for (let q = 0; q < 8 && bar >= 24; q++) { // one pulse along the wall per acid note
    const e = L.acid.events[L.acid.index(t) - q];
    if (!e) break;
    const age = t - e.t;
    if (age < 1.6) fx.pulses.push({ s: flight.s + 4 + age * 34, amp: Math.exp(-age * 1.6), ramp: e.note % 3, width: 4 });
  }
  s.headlight = power;
  s.fog = 0.02;
  s.ambient = 0.035 * power + 0.004;
  s.post.exposure = 1.3;
  const cv = ctx.cockpit.view;
  cv.damage = 0;
  cv.digits = -1;
  cv.alarm = 0;
  cv.power = power;
  cv.glass = 1;
  placePickups(ctx, s, flight, t);
  return { bar, flight, fx };
}
