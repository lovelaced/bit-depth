// Scenes 1 to 3 and the first half of scene 4: everything flown through the mine on the way in.
import { clamp, hash, mix, noise1, smooth } from './util.ts';
import { PALETTES, cycleRamps, mixPalettes } from '../engine/palettes.ts';
import { RAMP } from '../engine/ramps.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { score } from '../score/index.ts';
import { BAR } from '../timeline.ts';
import { defaultFx } from '../world/minelayer.ts';
import type { Ctx, Scene } from './context.ts';
import { placePickups } from './pickups.ts';
import { sit } from './seat.ts';

export function createDescent(ctx: Ctx): Scene {
  const { world, mine, props, cockpit } = ctx;
  return {
    layers(): Layer[] {
      return [mine, props, cockpit];
    },
    state(t: number, s: FrameState): FrameState {
      const bar = t / BAR;
      const L = score.lanes;
      const fov = 80;
      props.clear();
      mine.fx = defaultFx();
      const fx = mine.fx;
      const flight = sit(ctx, s, t, (fov * Math.PI) / 180);

      // Color is rationed. Scene 1 barely has any.
      const infected = bar >= 39.5 ? 1 : 0;
      const P = s.palette;
      if (!infected) P.a.set(PALETTES.mine);
      else if (bar < 48) P.a.set(PALETTES.wrong);
      else mixPalettes(P.a, PALETTES.acid, PALETTES.meat, 0.5 - 0.5 * Math.cos((bar - 48) * 0.7));
      if (bar >= 40) cycleRamps(P.a, [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C], L.kick.count(t));

      fx.veins = bar < 24 ? 0.1 + 0.25 * smooth(16, 23, bar) : mix(0.45, 1, smooth(24, 40, bar));
      // The pipes carry a trickle at first. Past the drills they fill up.
      fx.dry = mix(0.86, 0, smooth(12, 40, bar));
      fx.pipeGlow = mix(0.30, 1, smooth(16, 42, bar));
      fx.flow = t * 2.2;
      fx.melt = smooth(40, 44, bar);
      fx.liquid = smooth(55.5, 57, bar) * (1 - smooth(63.5, 64.5, bar));
      fx.breathe = 0.32 * smooth(32, 32.3, bar) * (1 - smooth(32.7, 33, bar));
      fx.breatheAt = 0;
      fx.wet = 0.7;
      fx.door = (i) => {
        const q = world.mine.segs[i];
        return q.doorBar < 0 ? 1 : smooth(q.doorBar, q.doorBar + 0.42, bar);
      };
      const dark = bar >= 39 && bar < 39.5 ? 0 : 1;
      fx.lamp = (i) => {
        const h = hash(i * 31 + 5);
        const buzz = h > 0.72 ? clamp(0.75 + 0.45 * noise1(t * 7 + h * 90, i)) : 1;
        return dark * buzz;
      };
      for (let q = 0; q < 8; q++) {
        const e = L.acid.events[L.acid.index(t) - q];
        if (!e || bar < 24) break;
        const age = t - e.t;
        if (age < 1.6) fx.pulses.push({ s: flight.s + 4 + age * 34, amp: Math.exp(-age * 1.6), ramp: e.note % 3, width: 4 });
      }
      s.headlight = dark * 1.0;
      s.fog = 0.02;
      s.ambient = 0.035 * dark + 0.004;
      s.post.exposure = 1.3;
      s.mineLamps?.();
      const cv = cockpit.view;
      cv.damage = 0;
      cv.digits = -1;
      cv.alarm = 0;
      cv.power = dark;
      cv.glass = 1;
      placePickups(ctx, s, flight, t);
      return s;
    },
  };
}
