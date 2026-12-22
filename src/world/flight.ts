// The ship's path through the mine: a smooth curve through the portals, with a pilot on top of it.
import { add, clamp, mix, mixB, mul, mulB, noise1, smooth, smoother, sub, xform, xformInv, ypr, lookAt } from '../engine/math.ts';
import { cornerAt } from './hall.ts';
import type { Basis, V3 } from '../engine/math.ts';
import { FLAG, locate, poseInSeg } from './mine.ts';
import type { Pose } from './mine.ts';
import type { MineWorld } from './route.ts';
import { MOUTH, ORIGIN } from './route.ts';
import { distanceAtBar, metersToMouth } from './speed.ts';

/** The route curve at distance s: position and portal-aligned frame, in the segment's own space. */
export function curveAt(w: MineWorld, route: readonly number[], s: number): Pose & { i: number } {
  const { seg, along, i } = locate(w.mine, route, s);
  const L = seg.len;
  if (along > 1) { // beyond the last portal: straight on
    const o = (along - 1) * L;
    const f = seg.exitBasis.f;
    return { seg: seg.id, pos: [seg.exitPos[0] + f[0] * o, seg.exitPos[1] + f[1] * o, seg.exitPos[2] + f[2] * o], basis: seg.exitBasis, i };
  }
  const t = along;
  if (seg.flags & FLAG.RING) return { seg: seg.id, ...cornerAt(t), i };
  const P3 = seg.exitPos;
  const f3 = seg.exitBasis.f;
  // Hermite with portal normals as tangents.
  const t2 = t * t;
  const t3 = t2 * t;
  const h1 = t3 - 2 * t2 + t;
  const h2 = -2 * t3 + 3 * t2;
  const h3 = t3 - t2;
  const pos: V3 = [
    P3[0] * h2 + f3[0] * L * h3,
    P3[1] * h2 + f3[1] * L * h3,
    L * h1 + P3[2] * h2 + f3[2] * L * h3,
  ];
  const basis = mixB({ r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] }, seg.exitBasis, clamp(t));
  return { seg: seg.id, pos, basis, i };
}

/** Signed bend of the route near s in radians per meter: x = right, y = up. */
function bend(w: MineWorld, route: readonly number[], s: number, span = 7): [number, number] {
  const a = curveAt(w, route, s - span / 2);
  const b0 = curveAt(w, route, s + span / 2);
  const b = poseInSeg(w.mine, route, b0, b0.i, a.i);
  const f = xformInv(a.basis, b.basis.f);
  return [Math.atan2(f[0], f[2]) / span, Math.atan2(f[1], f[2]) / span];
}

export interface Flight {
  ship: Pose;
  i: number; // route index of ship.seg
  route: readonly number[];
  s: number; // route distance
  speed: number; // m/s, signed along the direction of flight
  reverse: boolean;
}

// ---- Scene 4, bars 71-91 -------------------------------------------------------------------------
/** How far the nose points into the pillar while circling it, in radians, on top of the usual look-ahead. */
const circleSlip = (bar: number): number => 0.72 * smoother(78.6, 81.6, bar) * (1 - 0.42 * smoother(86.7, 88.4, bar));
/** 1 while circling. A long steady turn needs far less bank than a corner. */
const circling = (bar: number): number => smooth(79.2, 80.6, bar);
/** The hall's circle starts all at once. Averaging the bend over 18 m lets bank and drift grow into it. */
function easedBend(w: MineWorld, route: readonly number[], s: number, span?: number): [number, number] {
  let x = 0, y = 0;
  for (let k = -5; k <= 5; k++) {
    const b = bend(w, route, s + k * 1.8, span);
    const c = Math.cos((k * Math.PI) / 12) ** 2 / 6;
    x += b[0] * c;
    y += b[1] * c;
  }
  return [x, y];
}
/** The twist rolls by whole segments. Averaging the up vector over 20 m eases it in and out. */
function easedUp(w: MineWorld, route: readonly number[], s: number, c: Pose & { i: number }): V3 {
  let u: V3 = [0, 0, 0];
  for (let k = -8; k <= 8; k++) {
    const a = curveAt(w, route, s + k * 1.25);
    u = add(u, mul(poseInSeg(w.mine, route, a, a.i, c.i).basis.u, Math.cos((k * Math.PI) / 18) ** 2));
  }
  return mul(u, 1 / Math.hypot(...u));
}

/**
 * Where the ship is at a bar. Bars 0-88 fly in, bars 152-176 fly out along the same segments.
 * After bar 88 the ship keeps coasting around the last corner and has almost stopped by bar 90.6.
 */
export function flightAt(w: MineWorld, bar: number, calm = false): Flight {
  const out = bar >= 120;
  const route = out ? w.escape : w.inbound;
  const dist = (b: number) => (out ? MOUTH + metersToMouth(b) : ORIGIN + distanceAtBar(b));
  const s = dist(bar);
  const sign = out ? -1 : 1;
  const speed = ((dist(bar + 0.01) - dist(bar - 0.01)) / 0.03) * sign;
  const c = curveAt(w, route, s);

  // The pilot looks through the bend, brakes late and swings a little wide.
  const reach = out ? mix(16, 26, clamp((bar - 152) / 24)) : 5.5 + speed * 0.12;
  const a0 = curveAt(w, route, s + sign * reach);
  const ahead = poseInSeg(w.mine, route, a0, a0.i, c.i);
  const ease = out ? 0 : smoother(75, 77.5, bar); // scene 4 goes over to the averaged bend
  const curve = (...a: Parameters<typeof bend>): [number, number] => {
    if (ease === 0) return bend(...a);
    const p = bend(...a), q = easedBend(...a);
    return [mix(p[0], q[0], ease), mix(p[1], q[1], ease)];
  };
  const [bx, by] = curve(w, route, s + sign * 3);
  const [lx, ly] = curve(w, route, s - sign * 5); // where we were: the late half of the overshoot
  const wide = clamp(speed / 24, 0, 1.4);
  const T = bar * 1.5;
  const drift: V3 = [
    clamp(-bx * 7 * wide - (lx - bx) * 5, -1.3, 1.3) + noise1(T * 0.37, 1) * 0.35,
    clamp(-by * 6 * wide - (ly - by) * 4, -1.1, 1.1) + noise1(T * 0.31, 2) * 0.28 - 0.2,
    0,
  ];
  const hover = 1 - smooth(3, 5, bar);
  const bob = !out ? hover * Math.sin(T * 1.7) * 0.14 : 0;
  const pos = add(c.pos, xform(c.basis, [drift[0] * (1 - hover), drift[1] * (1 - hover) + bob, 0]));

  const up = !out && bar > 71.2 ? easedUp(w, route, s, c) : c.basis.u;
  const target = add(ahead.pos, xform(ahead.basis, [drift[0] * 0.3, drift[1] * 0.3, 0]));
  let basis: Basis = lookAt(pos, target, up);
  const dir = out ? -1 : 1;
  const [bankBend] = curve(w, route, s + sign * 4, Math.max(8, speed * 0.42));
  const bank = clamp(bankBend * dir * speed * 0.28, -0.75, 0.75) * (calm ? 0.5 : 1) * (out ? 1 : 1 - 0.62 * circling(bar));
  const wobble = (noise1(T * 0.9, 3) * 0.02 + noise1(T * 2.3, 4) * 0.008) * (calm ? 0.4 : 1);
  if (!out && bar > 78.6) basis = mulB(basis, ypr(circleSlip(bar), 0));
  basis = mulB(basis, ypr(noise1(T * 0.7, 5) * 0.012, noise1(T * 0.8, 6) * 0.01, bank + wobble));
  return { ship: { seg: c.seg, pos, basis }, i: c.i, route, s, speed, reverse: out };
}

/** Express another flight's pose in this flight's segment. */
export const relate = (w: MineWorld, from: Flight, to: Flight): Pose => poseInSeg(w.mine, to.route, from.ship, from.i, to.i);

export const offset = (p: Pose, v: V3): V3 => add(p.pos, xform(p.basis, v));
export { mul, sub };
