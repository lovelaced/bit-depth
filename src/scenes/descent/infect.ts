// Bars 32-63: the panel that breathes, and what the infection does to walls and doors.
import { RAMP } from '../../engine/ramps.ts';
import type { FrameState } from '../../engine/types.ts';
import { markers } from '../../score/markers.ts';
import { BAR } from '../../timeline.ts';
import type { Flight } from '../../world/flight.ts';
import { flightAt } from '../../world/flight.ts';
import { locate, poseInSeg } from '../../world/mine.ts';
import type { Seg } from '../../world/mine.ts';
import type { MineFx } from '../../world/minelayer.ts';
import type { Ctx } from '../context.ts';
import { clamp, hash, mix, smooth, sub, xformInv } from '../util.ts';
import type { V3 } from '../util.ts';
import { Integral } from '../../engine/math.ts';
import { SETTLED } from './looks.ts';
import { onWall, sAt } from './place.ts';

// ---- Bar 32 -------------------------------------------------------------------------------------------
/** Middle of the wall that breathes, as route distance. */
const breather = (ctx: Ctx): Seg => locate(ctx.world.mine, ctx.world.inbound, sAt(33.25)).seg;

export function breathe(ctx: Ctx, s: FrameState, fx: MineFx, now: Flight, bar: number): void {
  if (bar < 30 || bar > 34.5) return;
  const g = breather(ctx);
  fx.breatheAt = g.s0 + g.len / 2;
  fx.panel = [g.len * 0.405, 0.37, 0.275];
  // In, hold, out. Slower out than in, like something asleep.
  fx.breathe = 0.7 * smooth(32, 32.36, bar) * (1 - smooth(32.56, 32.98, bar));
  // A work lamp that has always been there, close to the wall, so the swelling catches its light.
  const p = onWall(ctx, now, g.s0 + 0.5, -1, 3.4, 0.5);
  s.lights.push({ pos: p.pos, range: 15, lum: 10 * smooth(29.5, 31, bar) * (1 - 0.8 * smooth(32.75, 33.05, bar)), ramp: RAMP.COLD });
}

// ---- Eyes ---------------------------------------------------------------------------------------------
interface Eye { seg: Seg; s: number; blink: number; pass: number; seed: number }
let eyes: Eye[] | undefined;
function findEyes(ctx: Ctx): Eye[] {
  const { mine } = ctx.world;
  const blinks = markers('blink').map((m) => m.bar);
  const doors = ctx.world.inbound.map((i) => mine.segs[i]).filter((q) => q.door === 'eye');
  return doors.map((seg, i) => ({ seg, s: seg.s0 + seg.len, blink: blinks[i], pass: blinks[i] + 0.6, seed: i }));
}

/** Where the ship is, seen from an eye: yaw and pitch as tangents in the door's own frame. */
function towardShip(ctx: Ctx, e: Eye, bar: number): [number, number] {
  const f = flightAt(ctx.world, bar, ctx.calm);
  const route = f.route;
  const i = route.indexOf(e.seg.id);
  if (Math.abs(i - f.i) > 9) return [0, 0];
  const p = poseInSeg(ctx.world.mine, route, f.ship, f.i, i);
  const d: V3 = xformInv(e.seg.exitBasis, sub(p.pos, e.seg.exitPos));
  const z = Math.max(2.5, -d[2] + 3);
  return [clamp((d[0] / z) * 1.5, -0.62, 0.62), clamp((d[1] / z) * 1.5, -0.34, 0.34)];
}

export function watch(ctx: Ctx, fx: MineFx, t: number): void {
  const bar = t / BAR;
  if (bar < 46 || bar > 57) return;
  eyes ??= findEyes(ctx);
  const e = eyes.find((q) => bar < q.pass + 0.06);
  const door = fx.door;
  const opening = (q: Eye): number => smooth(q.blink + 0.19, q.pass - 0.06, bar) ** 1.3;
  fx.door = (i) => {
    const q = eyes!.find((x) => x.seg.id === i);
    return q ? opening(q) : door(i);
  };
  if (!e) return;
  const b = bar - e.blink;
  // Before it has noticed us it looks around in quick jumps, half asleep. Two beats before the blink it finds us.
  const n = Math.floor(bar * 6);
  const jump = smooth(0, 0.22, bar * 6 - n);
  const h = (k: number, c: number): number => hash(k * 31 + c + e.seed * 977) * 2 - 1;
  const idle = (c: number, amp: number): number => amp * mix(h(n - 1, c), h(n, c), jump);
  const seen = smooth(-0.52, -0.47, b);
  const ship = towardShip(ctx, e, bar);
  fx.look = [mix(idle(1, 0.5), ship[0], seen), mix(idle(2, 0.22), ship[1], seen), 0, 0];
  // Lids: heavy, then wide open when it sees us, then the blink itself on the marker.
  const heavy = 0.34 * (1 - seen);
  const shut = smooth(0, 0.05, b) * (1 - smooth(0.1, 0.2, b));
  fx.look[2] = Math.max(heavy, shut);
  // The pupil tightens as it focuses, then lets go.
  const wide = smooth(0.12, 0.3, b);
  fx.eye = [mix(mix(0.95, 0.5, seen), 1.15, wide), 1.85, RAMP.ACID, RAMP.SODIUM];
}

// ---- Walls ---------------------------------------------------------------------------------------------
/** Meters the melting walls have run toward us. */
const run = new Integral((b) => 1.5 * (1.2 * smooth(40, 41, b) + 2.2 * smooth(42, 44, b) + 3.2 * smooth(44, 45, b) - 3.6 * smooth(47.5, 48.5, b)), 39, 65, 1040);

export function infect(s: FrameState, fx: MineFx, t: number): void {
  const bar = t / BAR;
  if (bar < 40) return;
  const L = s.post;
  const settle = 1 - smooth(63, SETTLED, bar); // the walls remember their shape just before the next world
  fx.melt = (0.55 * smooth(40, 41.5, bar) + 0.45 * smooth(43, 45, bar) - 0.3 * smooth(47.5, 48.5, bar)) * (1 - smooth(56, 57, bar));
  const river = smooth(43.6, 44.4, bar) * (1 - smooth(47.3, 48, bar)) + 1.1 * smooth(54.8, 56, bar) * (1 - smooth(57, 57.2, bar));
  const marble = smooth(55.1, 56.6, bar) * (bar < 60.6 ? 1 : 0);
  const chrome = smooth(59.2, 60.4, bar) * settle;
  fx.ooze = [run.at(bar), river, marble, chrome];
  fx.liquid = smooth(55.3, 57, bar) * settle;
  fx.ooze2[0] = t * 0.08;
  fx.ooze2[1] = 0.1 * smooth(59.5, 61, bar);
  // Trails: late, and only where the liquid is.
  const smear = smooth(58, 60, bar) * (1 - smooth(63.4, SETTLED, bar));
  L.streak = 1;
  L.persist = (0.75 * smooth(55.4, 56.2, bar) + 0.15 * smear) * (1 - smooth(63.4, SETTLED, bar));
  L.zoom = 1 + 0.018 * smooth(55.4, 56.2, bar) + 0.012 * smear;
}
