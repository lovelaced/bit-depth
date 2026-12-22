// Leaning into the map display (bars 88-89) and back out of it (bars 187-190).
import { add, invB, mix, mulB, smoother, sub, xform } from '../engine/math.ts';
import type { Basis, V3 } from '../engine/math.ts';
import type { CameraPose } from '../engine/types.ts';
import { COCKPIT_GLASS, glassFillPose } from '../meshes/cockpit.ts';
import { slerpB } from './arena/tracks.ts';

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
