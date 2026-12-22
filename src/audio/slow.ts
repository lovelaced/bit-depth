// Bullet time. The world runs down like a tape while the kick keeps counting, then snaps back.
// The mix stage bends the sound with this, and the score bends its event times with it.
import { markers } from '../score/markers.ts';
import { BAR } from '../timeline.ts';

export interface Slow { from: number; to: number }
/** In seconds. */
export const SLOWS: readonly Slow[] = markers('slow').map((m) => ({ from: m.bar * BAR, to: (m.bar + m.dur) * BAR }));

/** How fast the world runs once it has slowed down. */
const FLOOR = 0.2;
/** Fraction of the window spent braking. */
const BRAKE = 0.16;

/** World time passed at u, both as fractions of the window. Starts at full speed. */
export function worldAt(u: number): number {
  const t = Math.min(1, u / BRAKE);
  return FLOOR * u + (1 - FLOOR) * BRAKE * (t - t ** 3 + t ** 4 / 2);
}
/** Speed of the world at u: 1 is normal. */
export function speedAt(u: number): number {
  const t = Math.min(1, u / BRAKE);
  return FLOOR + (1 - FLOOR) * (1 - t * t * (3 - 2 * t));
}
/** When a world event written at t is heard, or null if time snaps back before it happens. */
export function heardAt(t: number): number | null {
  const w = SLOWS.find((x) => t >= x.from - 1e-9 && t < x.to - 1e-9);
  if (!w) return t;
  const len = w.to - w.from;
  const x = (t - w.from) / len;
  if (x <= 0) return w.from;
  if (x >= worldAt(1)) return null;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (worldAt(mid) < x) lo = mid; else hi = mid; }
  return w.from + hi * len;
}
