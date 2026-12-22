// Set dressing for scene 1: the yard in front of the mouth, and the machines abandoned along the gallery.
import type { MeshInstance } from '../../engine/meshlayer.ts';
import { RAMP } from '../../engine/ramps.ts';
import type { FrameState } from '../../engine/types.ts';
import { FX, score } from '../../score/index.ts';
import { BAR } from '../../timeline.ts';
import type { Flight } from '../../world/flight.ts';
import type { Ctx } from '../context.ts';
import { TAU, add, clamp, hash, mulB, noise1, smooth, sub, xform, ypr } from '../util.ts';
import type { V3 } from '../util.ts';
import { DRILL_LIFT, DRILL_REACH } from './machines.ts';
import { near, onFloor, onWall, sAt } from './place.ts';

const rad = (d: number): number => (d * Math.PI) / 180;

/** Loose things on the floor. x: -1 left wall .. 1 right wall, yaw in degrees (0 = the way we fly). */
interface Prop { bar: number; ds?: number; x: number; yaw: number; mesh: 'flood' | 'cart' | 'drums' | 'loader' | 'crates'; size?: number }
const PROPS: readonly Prop[] = [
  // Bars 5-14: small signs of work, never in the way.
  { bar: 7.9, x: 0.66, yaw: 20, mesh: 'crates', size: 0.8 },
  { bar: 9.7, x: -0.6, yaw: 150, mesh: 'drums', size: 0.9 },
  { bar: 11.5, x: 0.72, yaw: -10, mesh: 'drums', size: 0.8 },
  { bar: 13.6, x: 0.55, yaw: 160, mesh: 'cart', size: 0.8 },
  // The gallery.
  { bar: 15.5, x: -0.62, yaw: 8, mesh: 'cart' },
  { bar: 16.0, x: 0.66, yaw: -14, mesh: 'drums' },
  { bar: 17.6, x: 0.62, yaw: 6, mesh: 'cart' },
  { bar: 18.2, x: -0.7, yaw: 30, mesh: 'crates' },
  { bar: 19.2, x: -0.62, yaw: 172, mesh: 'cart' },
  { bar: 20.55, x: -0.5, yaw: 158, mesh: 'loader' },
  { bar: 21.5, x: -0.66, yaw: 60, mesh: 'drums' },
  { bar: 22.2, x: 0.68, yaw: 4, mesh: 'cart' },
];

/** Drills. Each bites a side wall and has a work lamp trained on it. `alive`: this one was never switched off. */
interface Drill { bar: number; side: -1 | 1; yaw: number; size: number; ramp: number; alive?: boolean; lamp: readonly [ds: number, x: number] }
const DRILLS: readonly Drill[] = [
  { bar: 16.85, side: -1, yaw: 112, size: 0.74, ramp: RAMP.VEIN_A, lamp: [-6.5, -0.2] },
  { bar: 19.75, side: 1, yaw: 108, size: 0.86, ramp: RAMP.VEIN_B, lamp: [-7.5, 0.1] },
  { bar: 21.75, side: 1, yaw: 104, size: 0.9, ramp: RAMP.VEIN_C, alive: true, lamp: [-7, -0.1] },
];

/** The wall under each drill is awake: a steady glow in the seam it was sent to find. */
export const drillPulses = (now: Flight): { s: number; amp: number; ramp: number; width: number }[] =>
  DRILLS.filter((d) => near(now, sAt(d.bar), 95, 12)).map((d) => ({ s: sAt(d.bar) + 1, amp: 0.3, ramp: 0, width: 5 }));

const push = (ctx: Ctx, mesh: string, o: MeshInstance): void => ctx.props.push(mesh, o);

/** The hits of the drill sound. They turn the one machine that still runs. */
const bites = score.lanes.fx.events.filter((e) => e.value === FX.drill).map((e) => e.t);

function drill(ctx: Ctx, s: FrameState, now: Flight, t: number, d: Drill, id: number): void {
  const s0 = sAt(d.bar);
  if (!near(now, s0, 95, 12)) return;
  const k = d.size;
  const base = onFloor(ctx, now, s0, 0, d.side * rad(d.yaw));
  const wall = onWall(ctx, now, s0, d.side, (DRILL_LIFT - 0.1) * k, -0.25);
  const o = add(sub(wall.pos, xform(base.basis, [0, 0, DRILL_REACH * k])), xform(base.basis, [0, 0.1 * k, 0]));
  // The living drill kicks round a notch on every hit, and throws light on the rock.
  let turn = hash(id) * 3;
  let spark = 0;
  let shove = 0;
  if (d.alive) {
    let n = 0;
    while (n < bites.length && bites[n] <= t) n++;
    const age = n ? t - bites[n - 1] : 9;
    const ease = 1 - Math.exp(-age * 26);
    turn += (Math.max(0, n - 1) + ease) * (TAU / 9);
    spark = Math.exp(-age * 15);
    shove = 0.07 * Math.exp(-age * 18);
  }
  const at = add(o, xform(base.basis, [0, 0, -shove]));
  push(ctx, 'drill_body', { pos: at, basis: base.basis, scale: k, seed: id, id: 60 + id, emit: d.alive ? 1 : 0.35 });
  const spin = mulB(base.basis, ypr(0, 0, turn));
  const c: V3 = [0, -0.1 * k, 0];
  push(ctx, 'drill_cutter', { pos: add(at, sub(xform(base.basis, c), xform(spin, c))), basis: spin, scale: k, seed: id, id: 70 + id });
  // Raw color where the cutter meets the rock.
  const tip = add(at, xform(base.basis, [0, 0.25, DRILL_REACH * k - 1.0]));
  const breathe = 0.8 + 0.2 * noise1(t * 0.9, id + 3);
  s.lights.push({ pos: tip, range: 7.5, lum: 2.3 * breathe + 3 * spark, ramp: spark > 0.5 ? RAMP.SODIUM : d.ramp });
  // Its work lamp.
  const stand = onFloor(ctx, now, s0 + d.lamp[0], d.lamp[1] * d.side, 0);
  const aim = sub(add(at, xform(base.basis, [0, -0.4 * k, 1.2 * k])), add(stand.pos, xform(stand.basis, [0, 3, 0])));
  const ax = aim[0] * stand.basis.r[0] + aim[1] * stand.basis.r[1] + aim[2] * stand.basis.r[2];
  const az = aim[0] * stand.basis.f[0] + aim[1] * stand.basis.f[1] + aim[2] * stand.basis.f[2];
  const rig = mulB(stand.basis, ypr(Math.atan2(ax, az), 0));
  push(ctx, 'flood', { pos: stand.pos, basis: rig, id: 80 + id });
  const L = Math.hypot(...aim) || 1;
  // Twin heads, one cold and one warm: two colors of equal strength leave the paint of the machine readable.
  const level = 0.22 + 0.78 * smooth(-1, 9, s0 + d.lamp[0] - now.s); // turned down as we pass, or it would bleach the cockpit
  const dir: V3 = [aim[0] / L, aim[1] / L, aim[2] / L];
  for (const [ramp, lum, x] of [[RAMP.COLD, 8.5, -0.5], [RAMP.SODIUM, 11, 0.5]] as const) {
    s.lights.push({ pos: add(stand.pos, xform(rig, [x, 3.08, 0.5])), dir, cosOuter: 0.62, cosInner: 0.9, range: 24, ramp, lum: lum * level });
  }
}

/** The yard: work lights on the facade, a parked machine on either side of the mouth. */
function yard(ctx: Ctx, s: FrameState, now: Flight, t: number): void {
  if (now.s > 60) return;
  const stand = (z: number, x: number, yaw: number, mesh: string, size: number, id: number) => {
    const p = onFloor(ctx, now, z, x, rad(yaw));
    push(ctx, mesh, { pos: p.pos, basis: p.basis, scale: size, id, seed: id });
    return p;
  };
  stand(36.5, -0.52, 8, 'cart', 1.15, 40);
  stand(39.5, -0.36, -30, 'crates', 1.2, 41);
  stand(38, 0.36, 24, 'drums', 1.25, 42);
  const dr = onFloor(ctx, now, 37.5, 0.62, rad(-28), DRILL_LIFT);
  push(ctx, 'drill_body', { pos: dr.pos, basis: dr.basis, id: 43, seed: 1, emit: 0.35 });
  push(ctx, 'drill_cutter', { pos: dr.pos, basis: dr.basis, id: 44, seed: 1 });
  for (const [z, x, yaw, i] of [[31, -0.34, -8, 0], [33, 0.3, 10, 1]] as const) {
    const p = stand(z, x, yaw, 'flood', 1, 45 + i);
    const dir = xform(p.basis, [0, 0.42, 0.9]);
    const L = Math.hypot(...dir);
    s.lights.push({ pos: add(p.pos, xform(p.basis, [0, 3.1, 0.5])), dir: [dir[0] / L, dir[1] / L, dir[2] / L], cosOuter: 0.72, cosInner: 0.93, range: 34, lum: 16 * (i ? 1 : flickering(t, 7)), ramp: RAMP.SODIUM });
  }
}

/** A lamp with a tired ballast: mostly steady, sometimes a short stutter. 0..1 */
export function flickering(t: number, seed: number): number {
  const slow = noise1(t * 0.8 + seed * 13.7, seed);
  const bad = smooth(0.35, 0.55, slow); // stretches of trouble
  return clamp(1 - bad * (0.35 + 0.65 * smooth(0.0, 0.25, noise1(t * 5.5, seed + 90))));
}

export function dress(ctx: Ctx, s: FrameState, now: Flight, t: number): void {
  const bar = t / BAR;
  if (bar < 5) yard(ctx, s, now, t);
  if (bar > 26) return;
  PROPS.forEach((p, i) => {
    const at = sAt(p.bar) + (p.ds ?? 0);
    if (!near(now, at)) return;
    const q = onFloor(ctx, now, at, p.x, rad(p.yaw));
    push(ctx, p.mesh, { pos: q.pos, basis: q.basis, scale: p.size ?? 1, id: 90 + i, seed: i });
  });
  DRILLS.forEach((d, i) => drill(ctx, s, now, t, d, i));
}
