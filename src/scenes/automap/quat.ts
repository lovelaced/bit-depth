// Quaternion helpers that write into flat arrays, so folding the map allocates nothing.
import type { Basis } from '../../engine/math.ts';
import { toQuat } from '../arena/tracks.ts';

export const quatOf = (b: Basis): readonly number[] => toQuat(b);

/** The quaternion of a basis given as right, up and forward. */
export function qFrom(o: Float64Array, i: number, rx: number, ry: number, rz: number, ux: number, uy: number, uz: number, fx: number, fy: number, fz: number): void {
  const tr = rx + uy + fz;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    o[i] = (uz - fy) / s; o[i + 1] = (fx - rz) / s; o[i + 2] = (ry - ux) / s; o[i + 3] = s / 4;
  } else if (rx > uy && rx > fz) {
    const s = Math.sqrt(1 + rx - uy - fz) * 2;
    o[i] = s / 4; o[i + 1] = (ux + ry) / s; o[i + 2] = (fx + rz) / s; o[i + 3] = (uz - fy) / s;
  } else if (uy > fz) {
    const s = Math.sqrt(1 + uy - rx - fz) * 2;
    o[i] = (ux + ry) / s; o[i + 1] = s / 4; o[i + 2] = (fy + uz) / s; o[i + 3] = (fx - rz) / s;
  } else {
    const s = Math.sqrt(1 + fz - rx - uy) * 2;
    o[i] = (fx + rz) / s; o[i + 1] = (fy + uz) / s; o[i + 2] = s / 4; o[i + 3] = (ry - ux) / s;
  }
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
