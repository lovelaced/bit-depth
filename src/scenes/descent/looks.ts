// The color script for bars 39.5-64: one palette every four bars, changing only on downbeats.
import { PALETTES, cycleRamps, meanLightness, mixPalettes, packedPalette } from '../../engine/palettes.ts';
import type { Palette } from '../../engine/palettes.ts';
import { RAMP } from '../../engine/ramps.ts';
import { score } from '../../score/index.ts';
import { BAR, BEAT } from '../../timeline.ts';
import { smooth } from '../util.ts';

/**
 * The palette bar 63 slides into: 16 colors, one per shade, shared by all 16 ramps. It is `acid` seen through
 * SIXTEEN, so a packed two-worlds frame can start from exactly this look.
 */
export const SIXTEEN = (shade: number): number => (shade < 5 ? RAMP.SLATE : shade < 9 ? RAMP.COLD : shade < 12 ? RAMP.VEIN_A : RAMP.VEIN_C);
export const HANDOVER: Palette = packedPalette(PALETTES.acid, SIXTEEN, false);

const LOOKS: readonly { bar: number; p: Palette }[] = [
  { bar: 39.5, p: PALETTES.wrong },
  { bar: 44, p: PALETTES.rivers },
  { bar: 48, p: PALETTES.acid },
  { bar: 52, p: PALETTES.meat },
  { bar: 56, p: PALETTES.inks },
  { bar: 60, p: PALETTES.mercury },
];
for (let i = 1; i < LOOKS.length; i++) {
  const a = meanLightness(LOOKS[i - 1].p), b = meanLightness(LOOKS[i].p);
  if (Math.abs(a - b) / a > 0.1) console.warn(`Palettes at bars ${LOOKS[i - 1].bar} and ${LOOKS[i].bar} differ by more than 10 percent in brightness`);
}

/** Kicks step the rotation. Doubled kicks closer than a beat to the last step go unanswered. */
const STEPS: readonly number[] = (() => {
  const out: number[] = [];
  for (const e of score.lanes.kick.events) {
    if (e.t < 40 * BAR - 1e-6 || e.t >= 64 * BAR) continue;
    if (!out.length || e.t - out[out.length - 1] >= BEAT - 1e-4) out.push(e.t);
  }
  return out;
})();
const RING = [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C];

/** Sets palette A for song time t, bars 39.5 to 64. */
export function look(out: Palette, t: number, calm: boolean): void {
  const bar = t / BAR;
  let k = LOOKS.length - 1;
  while (k > 0 && bar < LOOKS[k].bar) k--;
  if (calm && k > 0) mixPalettes(out, LOOKS[k - 1].p, LOOKS[k].p, smooth(LOOKS[k].bar, LOOKS[k].bar + 1, bar));
  else out.set(LOOKS[k].p);
  if (bar >= 40) {
    let n = 0;
    if (calm) n = Math.floor(bar - 40) + smooth(0, 1, bar % 1); // one slow slide per bar
    else while (n < STEPS.length && STEPS[n] <= t + 1e-6) n++;
    cycleRamps(out, RING, n);
  }
  // Everything drains into one gradient, ready for the world that hides inside it.
  if (bar > 63) mixPalettes(out, out.slice(), HANDOVER, smooth(63, 64, bar));
}
