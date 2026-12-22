// Who controls the light in scenes 1 and 2: which lamps still work, how they stutter, and the blackout.
import type { FrameState } from '../../engine/types.ts';
import { FX, score } from '../../score/index.ts';
import { BAR } from '../../timeline.ts';
import type { Flight } from '../../world/flight.ts';
import { relate, flightAt } from '../../world/flight.ts';
import type { MineFx } from '../../world/minelayer.ts';
import type { Ctx } from '../context.ts';
import { clamp, hash, mix, mixB, mulB, noise1, smooth, ypr } from '../util.ts';
import { flickering } from './dressing.ts';
import { SETTLED } from './looks.ts';

/** Light, dark, light: working lamps in the order we meet them. Dead ones keep a faint filament. */
const RHYTHM = [1, 0.8, 0.08, 1.25, 2.1, 0.12, 2.0, 1.7, 0.08, 1.3, 0.1, 1.9, 0.3, 1.8, 0.9, 0.2, 1.5, 0.08];
let order: Map<number, number> | undefined;

/** Lamp n of the way in answers only some of the metal, and only while it is ahead of us. */
function dip(t: number, n: number, ahead: number): number {
  if (ahead < 14 || ahead > 60) return 1;
  const l = score.lanes.metal;
  let k = 1;
  for (let i = l.index(t), q = 0; i >= 0 && q < 3; i--, q++) {
    const age = t - l.events[i].t;
    if (age > 0.3) break;
    if (hash(i * 13 + n * 57) < 0.62) continue; // most hits go unanswered
    k = Math.min(k, 1 - 0.8 * (1 - smooth(0.03, 0.26, age)));
  }
  return k;
}

/** Lamp levels for bars -5.1 to 40 (the loop draws the opening at negative time). Call after flyIn. */
export function lamps(ctx: Ctx, fx: MineFx, now: Flight, t: number): void {
  const bar = t / BAR;
  if (bar >= 40.5) { // stronger lamps where the wrong palette would swallow the melting walls
    const base = fx.lamp;
    const k = 1 + 1.1 * (1 - smooth(46, 47.5, bar)) + 0.9 * smooth(51.9, 52.1, bar) * (1 - smooth(55, 57, bar));
    fx.lamp = (id) => k * base(id);
    return;
  }
  const { mine, inbound } = ctx.world;
  order ??= new Map(inbound.map((id) => mine.segs[id]).filter((q) => q.lamps.length > 0).map((q, i) => [q.id, i]));
  const still = bar >= 31.95 && bar < 33; // bar 32: nothing else in the mine moves
  const tt = still ? 31.95 * BAR : t;
  fx.lamp = (id) => {
    const q = mine.segs[id];
    const n = order!.get(id) ?? 0;
    const ahead = q.s0 + q.len / 2 - now.s;
    if (bar >= 39 && bar < 39.5) {
      // Dark. One dying tube far ahead tries to start, exactly when we hear it.
      const strike = [39.36, 39.41, 39.45].some((b) => bar >= b && bar < b + 0.018);
      return strike && ahead > 20 && ahead < 34 ? 0.35 : 0;
    }
    let k = 1;
    if (id === inbound[0]) k = 0.9 + 0.1 * flickering(tt, 3);
    else if (q.s0 < 24 * 18 + 21) k = RHYTHM[n % RHYTHM.length];
    else k = mix(0.55, 1.25, hash(id * 7 + 3));
    const tired = hash(id * 31 + 5) > 0.66 ? flickering(tt, id) : 1;
    // Power comes back from near to far.
    const back = bar >= 39.5 ? smooth(0, 0.02, bar - 39.5 - clamp(ahead, 0, 90) * 0.0022) : 1;
    if (bar > 39.5) k = 2.1;
    return k * tired * (still || bar >= 31 && bar < 33 ? 1 : dip(t, n, ahead)) * back;
  };
}

const locks = score.lanes.fx.events.filter((e) => e.value >= FX.accessLock && e.value < FX.accessDoor).map((e) => e.t);
/** Light in the color of an access door: two short winks as the bolts draw back, then on until it has opened. */
export function doorGlow(t: number): number {
  const bar = t / BAR;
  if (bar < 9 || bar > 19.5) return 0;
  let k = 0;
  for (const at of locks) if (t >= at) k = Math.max(k, 0.26 * Math.exp(-(t - at) * 12));
  for (const b of [10, 14, 18]) if (bar >= b && bar < b + 1) k = Math.max(k, 0.1);
  return k;
}

/** The headlight hangs a little loose: it arrives late in bends and nods as we fly. */
export function swayHeadlight(ctx: Ctx, s: FrameState, now: Flight, t: number): void {
  const late = relate(ctx.world, flightAt(ctx.world, (t - 0.2) / BAR, ctx.calm), now);
  const k = ctx.calm ? 0.4 : 1;
  const sway = mulB(late.basis, ypr(0.075 * k * noise1(t * 0.55, 201), 0.05 * k * noise1(t * 0.7, 202) + 0.03));
  s.shipBasis = mixB(sway, s.shipBasis, smooth(62.5, SETTLED, t / BAR)); // steady again for the next scene
}

/** The cockpit stays darker than the mine, so the eye goes out through the glass. */
export function dimCockpit(s: FrameState, bar: number): void {
  const from = s.lights.length;
  s.mineLamps?.();
  const k = mix(mix(0.42, 0.55, smooth(39.5, 41, bar)), 1, smooth(62.5, SETTLED, bar)); // flyIn's own level at the end
  for (let i = from; i < s.lights.length; i++) s.lights[i].lum *= k;
}
