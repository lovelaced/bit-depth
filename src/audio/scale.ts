// The scale everything before bar 176 is written in: D, E flat, F, G, A, B flat, C.
// Counting in scale steps means no weapon can ever hit the two notes saved for the exit.
const SCALE = [0, 1, 3, 5, 7, 8, 10];
/** Note `step` scale steps above the D at `base`. */
export const degree = (step: number, base = 62): number => base + 12 * Math.floor(step / 7) + SCALE[((step % 7) + 7) % 7];
/** Move a note of the scale up or down by scale steps. */
export function climb(note: number, by: number): number {
  const rel = note - 62;
  const at = SCALE.indexOf(((rel % 12) + 12) % 12);
  if (at < 0) throw new Error(`Note ${note} is outside the scale`);
  return degree(Math.floor(rel / 12) * 7 + at + by);
}
