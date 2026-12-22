// The pilot looks out of the side window at the other ship, then back at the road.
import { add, mulB, smoother, xform, ypr } from '../../engine/math.ts';
import type { FrameState } from '../../engine/types.ts';

/** 0 = eyes on the road, 1 = looking out of the window. */
const glanceAt = (bar: number): number => smoother(74.1, 75.1, bar) * (1 - smoother(77.2, 78.3, bar));

/** Turns the head only. The ship and the cockpit fly on as they were. */
export function glance(s: FrameState, bar: number, calm: boolean): void {
  for (const [c, b] of [[s.cam, bar], [s.prevCam, bar - 1 / 90]] as const) {
    const g = glanceAt(b);
    if (g <= 0) continue;
    // Leaning in clears the window frame. Calm mode turns the head less but leans just as far.
    c.pos = add(c.pos, xform(c.basis, [0.16 * g, 0.018 * g, 0.34 * g]));
    const a = (calm ? 0.36 : 0.60) * g; // radians to the left
    c.basis = mulB(c.basis, ypr(-a, a * 0.16));
  }
}
