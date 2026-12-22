// The pilot's seat: turns a flight into a camera, with the cockpit lagging slightly behind it.
import { add, clamp, invB, mix, mixB, mulB, noise1, smoother, sub, xform, ypr } from '../engine/math.ts';
import type { Basis, V3 } from '../engine/math.ts';
import type { CameraPose, FrameState } from '../engine/types.ts';
import { COCKPIT_GLASS, glassFillPose } from '../meshes/cockpit.ts';
import { flightAt, relate } from '../world/flight.ts';
import type { Flight } from '../world/flight.ts';
import { IDENT } from '../engine/math.ts';
import { poseInSeg } from '../world/mine.ts';
import { slerpB } from './arena/tracks.ts';
import type { Ctx } from './context.ts';

export interface Jolt {
  t: number; // seconds
  amp: number; // meters
}
const shake = (t: number, jolts: readonly Jolt[], calm: boolean): { pos: V3; rot: Basis } => {
  let a = 0;
  for (const j of jolts) {
    const x = t - j.t;
    if (x >= 0 && x < 0.45) a += j.amp * (1 - x / 0.45) ** 2;
  }
  if (calm) a *= 0.5;
  if (a === 0) return { pos: [0, 0, 0], rot: ypr(0, 0) };
  const n = (k: number) => noise1(t * 17, k + 40);
  return { pos: [n(1) * a, n(2) * a, 0], rot: ypr(n(3) * a * 0.12, n(4) * a * 0.12, n(5) * a * 0.18) };
};

/**
 * Put the camera in the pilot's seat at song time t.
 * Sets cam, prevCam, ship pose and cockpit offset, and returns the flight.
 */
export function sit(ctx: Ctx, s: FrameState, t: number, fovX: number, jolts: readonly Jolt[] = [], lag = 0.5): Flight {
  const w = ctx.world;
  const pose = (tt: number, ref?: Flight): { pos: V3; basis: Basis; ship: { pos: V3; basis: Basis }; f: Flight } => {
    const f = flightAt(w, tt / 1.5, ctx.calm);
    const late = relate(w, flightAt(w, (tt - 0.075) / 1.5, ctx.calm), f);
    const k = shake(tt, jolts, ctx.calm);
    const basis = mulB(mixB(f.ship.basis, late.basis, lag), k.rot);
    const pos = add(f.ship.pos, xform(f.ship.basis, k.pos));
    if (!ref || ref.i === f.i) return { pos, basis, ship: f.ship, f };
    const c = relate(w, { ...f, ship: { seg: f.ship.seg, pos, basis } }, ref);
    return { pos: c.pos, basis: c.basis, ship: relate(w, f, ref), f };
  };
  const now = pose(t);
  const was = pose(t - 1 / 60, now.f);
  s.cam = { pos: now.pos, basis: now.basis, fovX, seg: now.f.ship.seg };
  s.prevCam = { pos: was.pos, basis: was.basis, fovX, seg: now.f.ship.seg };
  s.shipPos = add(now.ship.pos, xform(now.ship.basis, [0, -0.9, 0.8]));
  s.shipBasis = now.ship.basis;
  ctx.mine.shipS = now.f.s;
  ctx.mine.fx.startSeg = now.f.ship.seg;
  // Nearby mine lamps also light the cockpit and anything else made of triangles.
  s.mineLamps = () => {
    const { mine } = w;
    for (let k = -2; k <= 3; k++) {
      const id = now.f.route[now.f.i + k];
      if (id === undefined) continue;
      const seg = mine.segs[id];
      const level = ctx.mine.fx.lamp(id);
      if (level <= 0.01) continue;
      for (const l of seg.lamps) {
        const p = poseInSeg(mine, now.f.route, { seg: id, pos: l.pos, basis: IDENT }, now.f.i + k, now.f.i);
        s.lights.push({ pos: p.pos, range: 22, lum: l.lum * level * 0.8, ramp: l.ramp, meshOnly: true });
      }
    }
  };
  // The cockpit follows the ship, the head follows the cockpit.
  const v = ctx.cockpit.view;
  const accel = clamp((flightAt(w, (t + 0.05) / 1.5).speed - flightAt(w, (t - 0.05) / 1.5).speed) / 0.1 / 60, -1, 1);
  v.basis = now.ship.basis;
  v.pos = add(now.ship.pos, xform(now.ship.basis, [0, 0, accel * 0.02]));
  return now.f;
}

/** The pilot leaning toward the map display in cockpit `at`: k = 0 upright, 1 when the glass fills the view. */
export function leanToGlass(seat: CameraPose, at: { pos: V3; basis: Basis }, k: number): CameraPose {
  const back = invB(at.basis);
  const p0 = xform(back, sub(seat.pos, at.pos));
  const b0 = mulB(back, seat.basis);
  const fill = glassFillPose(seat.fovX);
  const G = COCKPIT_GLASS.center;
  // Close in evenly: the glass grows by the same factor in equal steps of k.
  const o0 = sub(p0, G), o1 = sub(fill.pos, G);
  const l0 = Math.hypot(...o0), l1 = Math.hypot(...o1);
  const L = Math.exp(mix(Math.log(l0), Math.log(l1), k));
  const dir: V3 = [mix(o0[0] / l0, o1[0] / l1, k), mix(o0[1] / l0, o1[1] / l1, k), mix(o0[2] / l0, o1[2] / l1, k)];
  const dl = Math.hypot(...dir);
  const pos: V3 = k >= 1 ? fill.pos : [G[0] + (dir[0] / dl) * L, G[1] + (dir[1] / dl) * L, G[2] + (dir[2] / dl) * L];
  const basis = slerpB(b0, fill.basis, smoother(0, 0.75, k));
  return { pos: add(at.pos, xform(at.basis, pos)), basis: mulB(at.basis, basis), fovX: seat.fovX, seg: seat.seg };
}
