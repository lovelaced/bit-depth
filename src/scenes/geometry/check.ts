// Samples the camera of bars 71-88 at 240 per second and reports the largest speed, turn and roll.
//   node src/scenes/geometry/check.ts
// Fails when the picture would jump, roll faster than 180 degrees per second, or change room off the bar.
import { invB, mul, mulB, sub, xformInv } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { baseState } from '../../engine/state.ts';
import { flightAt } from '../../world/flight.ts';
import { ROOM_SHIFT, FLAG, poseInSeg } from '../../world/mine.ts';
import { buildMine } from '../../world/route.ts';
import type { Ctx } from '../context.ts';
import { sit } from '../seat.ts';
import { glance } from './glance.ts';

const world = buildMine();
const RATE = 240, DEG = 180 / Math.PI;
let bad = 0;
const say = (ok: boolean, text: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };

for (const calm of [false, true]) {
  const ctx = { world, calm, mine: { fx: {} }, cockpit: { view: {} } } as unknown as Ctx;
  const look = (t: number): { pos: V3; basis: Basis; seg: number; i: number } => {
    const s = baseState(t);
    const f = sit(ctx, s, t, 1.4);
    glance(s, t / 1.5, calm);
    return { pos: s.cam.pos, basis: s.cam.basis, seg: f.ship.seg, i: f.i };
  };
  const top = { speed: [0, 0], turn: [0, 0], roll: [0, 0], push: [0, 0], twist: [0, 0] };
  const note = (k: keyof typeof top, v: number, bar: number): void => { if (v > top[k][0]) top[k] = [v, bar]; };
  let was = look(71 * 1.5), v0: V3 | null = null, w0: V3 | null = null;
  for (let n = 1; n <= 17 * 1.5 * RATE; n++) {
    const t = 71 * 1.5 + n / RATE, bar = t / 1.5;
    const now = look(t);
    const p = poseInSeg(world.mine, world.inbound, { seg: now.seg, pos: now.pos, basis: now.basis }, now.i, was.i);
    const v = xformInv(was.basis, mul(sub(p.pos, was.pos), RATE));
    const d = mulB(invB(was.basis), p.basis);
    const w: V3 = [Math.atan2(d.f[0], d.f[2]) * RATE * DEG, Math.atan2(d.f[1], d.f[2]) * RATE * DEG, Math.atan2(d.r[1], d.r[0]) * RATE * DEG];
    note('speed', Math.hypot(...v), bar);
    note('turn', Math.hypot(w[0], w[1]), bar);
    note('roll', Math.abs(w[2]), bar);
    if (v0) note('push', Math.hypot(...sub(v, v0)), bar);
    if (w0) note('twist', Math.hypot(...sub(w, w0)), bar);
    v0 = v; w0 = w; was = now;
  }
  const at = (k: keyof typeof top, d = 1): string => `${top[k][0].toFixed(d)} at bar ${top[k][1].toFixed(2)}`;
  const mode = calm ? 'calm' : 'full';
  say(top.speed[0] < 60, `${mode}: speed ${at('speed')} (m/s)`);
  say(top.turn[0] < 120, `${mode}: turn ${at('turn')} (deg/s)`);
  say(top.roll[0] < 180, `${mode}: roll ${at('roll')} (deg/s)`);
  say(top.push[0] < 1.5, `${mode}: largest change of velocity in 1/240 s ${at('push', 2)} (m/s)`);
  say(top.twist[0] < 8, `${mode}: largest change of turn rate in 1/240 s ${at('twist', 2)} (deg/s)`);
}
const room = (bar: number): number => {
  const { flags } = world.mine.segs[flightAt(world, bar).ship.seg];
  return flags & FLAG.RING ? (flags >> ROOM_SHIFT) & 3 : -1;
};
for (const [bar, from, to] of [[80, -1, 0], [82.5, 0, 1], [85, 1, 2], [87.5, 2, 0]]) {
  say(room(bar - 0.002) === from && room(bar + 0.002) === to, `bar ${bar}: room ${room(bar - 0.002)} to ${room(bar + 0.002)}`);
}
say(!world.escape.some((i) => world.mine.pillar.includes(i)), 'the way out does not enter the hall');
process.exit(bad ? 1 : 0);
