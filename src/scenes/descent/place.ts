// Stands things in the corridor. Results are in the space of the segment the ship is in, like every mesh.
import type { Flight } from '../../world/flight.ts';
import { locate, poseInSeg } from '../../world/mine.ts';
import type { Pose, Seg } from '../../world/mine.ts';
import { ORIGIN } from '../../world/route.ts';
import { distanceAtBar } from '../../world/speed.ts';
import type { Ctx } from '../context.ts';
import { IDENT, add, mixB, mulB, xform, ypr } from '../util.ts';
import type { Basis, V3 } from '../util.ts';

/** Route distance at which the ship arrives on a bar. */
export const sAt = (bar: number): number => ORIGIN + distanceAtBar(bar);

export interface Spot {
  pos: V3;
  basis: Basis;
}
/** The segment a route distance falls in, with the corridor's own frame there. */
function at(ctx: Ctx, now: Flight, s: number): { seg: Seg; along: number; i: number; frame: Basis } {
  const { seg, along, i } = locate(ctx.world.mine, now.route, s);
  return { seg, along, i, frame: mixB(IDENT, seg.exitBasis, along) };
}
const here = (ctx: Ctx, now: Flight, p: Pose, i: number): Spot => {
  const q = poseInSeg(ctx.world.mine, now.route, p, i, now.i);
  return { pos: q.pos, basis: q.basis };
};

/** On the floor at route distance s. x: -1 left wall .. 1 right wall. yaw 0 looks the way we fly. */
export function onFloor(ctx: Ctx, now: Flight, s: number, x: number, yaw: number, lift = 0): Spot {
  const a = at(ctx, now, s);
  const p = ctx.world.mine.point(a.seg, a.along, x, -1);
  return here(ctx, now, { seg: a.seg.id, pos: add(p, xform(a.frame, [0, lift, 0])), basis: mulB(a.frame, ypr(yaw, 0)) }, a.i);
}

/** A point on a side wall, `up` meters above the floor and `out` meters off the wall. side: -1 left, 1 right. */
export function onWall(ctx: Ctx, now: Flight, s: number, side: number, up: number, out = 0): Spot {
  const a = at(ctx, now, s);
  const { mine } = ctx.world;
  const f = mine.point(a.seg, a.along, side, -1);
  const c = mine.point(a.seg, a.along, side, 1);
  const k = up / Math.hypot(c[0] - f[0], c[1] - f[1], c[2] - f[2]);
  const p: V3 = [f[0] + (c[0] - f[0]) * k, f[1] + (c[1] - f[1]) * k, f[2] + (c[2] - f[2]) * k];
  return here(ctx, now, { seg: a.seg.id, pos: add(p, xform(a.frame, [-side * out, 0, 0])), basis: a.frame }, a.i);
}

/** True while something at route distance s is worth drawing. */
export const near = (now: Flight, s: number, ahead = 90, behind = 9): boolean => s - now.s < ahead && now.s - s < behind;
