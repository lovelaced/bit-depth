// The pilot looks out of the side window at the other ship, then back at the road.
import { add, mulB, smoother, xform, ypr } from '../../engine/math.ts';
import type { FrameState } from '../../engine/types.ts';

/** Radians to the left. */
export const glanceAt = (bar: number, calm: boolean): number =>
  (calm ? 0.36 : 0.60) * smoother(74.1, 75.1, bar) * (1 - smoother(77.2, 78.3, bar));

/** Turns the head only. The ship and the cockpit fly on as they were. */
export function glance(s: FrameState, bar: number, calm: boolean): void {
  for (const [c, b] of [[s.cam, bar], [s.prevCam, bar - 1 / 90]] as const) {
    const a = glanceAt(b, calm);
    if (a <= 0) continue;
    c.pos = add(c.pos, xform(c.basis, [0.27 * a, 0.03 * a, 0.57 * a])); // leaning in clears the window frame
    c.basis = mulB(c.basis, ypr(-a, a * 0.16));
  }
}
