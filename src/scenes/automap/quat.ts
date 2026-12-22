// Quaternion helpers that write into flat arrays, so folding the map allocates nothing.
import type { Basis } from '../../engine/math.ts';
import { toQuat } from '../arena/tracks.ts';

export const quatOf = (b: Basis): readonly number[] => toQuat(b);

/** o = a * b */
export function qMul(o: Float64Array, oi: number, a: Float64Array, ai: number, b: Float64Array, bi: number): void {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** o = conj(a) * b */
export function qInvMul(o: Float64Array, oi: number, a: Float64Array, ai: number, b: Float64Array, bi: number): void {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** Shortest-path blend. */
export function qSlerp(o: Float64Array, oi: number, a: Float64Array, ai: number, b: Float64Array, bi: number, t: number): void {
  let d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3];
  const s = d < 0 ? -1 : 1;
  d = Math.min(1, Math.abs(d));
  let wa = 1 - t, wb = t;
  if (d < 0.9995) {
    const th = Math.acos(d);
    const st = Math.sin(th);
    wa = Math.sin((1 - t) * th) / st;
    wb = Math.sin(t * th) / st;
  }
  wb *= s;
  let l = 0;
  for (let k = 0; k < 4; k++) {
    const v = a[ai + k] * wa + b[bi + k] * wb;
    o[oi + k] = v;
    l += v * v;
  }
  l = 1 / Math.sqrt(l);
  for (let k = 0; k < 4; k++) o[oi + k] *= l;
}
/** Rotate (x, y, z) by quaternion q and add it to p; the result goes to o. */
export function qApply(
  o: Float64Array | Float32Array, oi: number, q: Float64Array, qi: number, x: number, y: number, z: number, px: number, py: number, pz: number,
): void {
  const qx = q[qi], qy = q[qi + 1], qz = q[qi + 2], qw = q[qi + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + qw * tx + (qy * tz - qz * ty) + px;
  o[oi + 1] = y + qw * ty + (qz * tx - qx * tz) + py;
  o[oi + 2] = z + qw * tz + (qx * ty - qy * tx) + pz;
}
