// What moves inside the cathedral, as a pure function of song time.
import { clamp, mix, smooth } from '../../engine/math.ts';
import { score } from '../../score/index.ts';
import { BAR } from '../../timeline.ts';
import { ORIGIN } from '../../world/route.ts';
import { distanceAtBar } from '../../world/speed.ts';
import { BAY, defaultNaveView } from './layer.ts';
import type { NaveView } from './layer.ts';
import type { Nave } from './nave.ts';

/** `s` is the ship's distance along the route. */
export function viewAt(nave: Nave, s: number, t: number): NaveView {
  const v = defaultNaveView();
  const bar = t / BAR;
  const L = score.lanes;
  v.reach = mix(165, 105, clamp((bar - 64) / 8));
  // On the last visit the middle of the rose opens. It has been looking at us.
  v.pupil = smooth(71.2, 71.45, bar);
  // Acid notes run along the spine, as they run along the veins of the mine.
  for (let q = 0; q < 8; q++) {
    const e = L.acid.events[L.acid.index(t) - q];
    if (!e) break;
    const age = t - e.t;
    if (age < 1.6) v.pulses.push({ z: nave.zOf(s) + 14 + age * 60, amp: Math.exp(-age * 1.4) * e.vel, width: 3 });
  }
  // Each glass note lights one window, on the side we hear it from, walking away from us through the bar.
  for (let q = 0; q < 6; q++) {
    const e = L.metal.events[L.metal.index(t) - q];
    if (!e || e.t < 64 * BAR) break;
    const age = t - e.t;
    if (age > 1.2) continue;
    const step = Math.round(((e.t / BAR) % 1) * 16);
    const n = [0, 3, 6, 10, 12].indexOf(step);
    if (n < 0) continue;
    const from = Math.floor(nave.zOf(ORIGIN + distanceAtBar(e.t / BAR)) / BAY);
    v.flares.push({ bay: from + 2 + (n >> 1), side: n % 2 ? 1 : -1, amp: Math.exp(-age * 4) * smooth(0, 0.02, age) });
  }
  return v;
}
