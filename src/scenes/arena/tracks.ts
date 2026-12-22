import { clamp, mix, smoother } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';

export type Key = readonly [bar: number, ...values: number[]];

/** Values that ease from key to key and rest on each one. */
export class EaseTrack {
  private keys: readonly Key[];
  constructor(keys: readonly Key[]) {
    this.keys = keys;
  }
  at(b: number, i = 0): number {
    const k = this.keys;
    if (b <= k[0][0]) return k[0][i + 1];
    for (let n = 1; n < k.length; n++) {
      if (b < k[n][0]) return mix(k[n - 1][i + 1], k[n][i + 1], smoother(k[n - 1][0], k[n][0], b));
    }
    return k[k.length - 1][i + 1];
  }
}

/** Values that flow through keys with continuous velocity (non-uniform cubic Hermite). */
export class FlowTrack {
  private keys: readonly Key[];
  private slopes: number[][];
  constructor(keys: readonly Key[], endSlope = 0) {
    this.keys = keys;
    const n = keys.length;
    this.slopes = keys.map((k, i) => k.slice(1).map((_, c) => {
      if (i === 0 || i === n - 1) {
        const [a, b] = i === 0 ? [keys[0], keys[1]] : [keys[n - 2], keys[n - 1]];
        return endSlope * ((b[c + 1] - a[c + 1]) / (b[0] - a[0]));
      }
      const p = keys[i - 1], q = keys[i + 1];
      const d0 = (k[c + 1] - p[c + 1]) / (k[0] - p[0]);
      const d1 = (q[c + 1] - k[c + 1]) / (q[0] - k[0]);
      const w0 = k[0] - p[0], w1 = q[0] - k[0];
      return (d0 * w1 + d1 * w0) / (w0 + w1);
    }));
  }
  at(b: number, i = 0): number {
    const k = this.keys;
    const last = k.length - 1;
    if (b <= k[0][0]) return k[0][i + 1] + this.slopes[0][i] * (b - k[0][0]);
    if (b >= k[last][0]) return k[last][i + 1] + this.slopes[last][i] * (b - k[last][0]);
    let n = 1;
    while (b >= k[n][0]) n++;
    const h = k[n][0] - k[n - 1][0];
    const t = (b - k[n - 1][0]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k[n - 1][i + 1] + (t3 - 2 * t2 + t) * h * this.slopes[n - 1][i]
      + (-2 * t3 + 3 * t2) * k[n][i + 1] + (t3 - t2) * h * this.slopes[n][i];
  }
  v3(b: number): V3 {
    return [this.at(b, 0), this.at(b, 1), this.at(b, 2)];
  }
}

export type Quat = readonly [number, number, number, number];
export function toQuat(b: Basis): Quat {
  const m00 = b.r[0], m10 = b.r[1], m20 = b.r[2], m01 = b.u[0], m11 = b.u[1], m21 = b.u[2], m02 = b.f[0], m12 = b.f[1], m22 = b.f[2];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}
export function fromQuat(q: Quat): Basis {
  const [x, y, z, w] = q;
  return {
    r: [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    u: [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    f: [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  };
}
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d = Math.abs(d);
  let wa = 1 - t, wb = t;
  if (d < 0.9995) {
    const th = Math.acos(clamp(d, -1, 1));
    const st = Math.sin(th);
    wa = Math.sin((1 - t) * th) / st;
    wb = Math.sin(t * th) / st;
  }
  wb *= s;
  const q: [number, number, number, number] = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
export const slerpB = (a: Basis, b: Basis, t: number): Basis =>
  t <= 0 ? a : t >= 1 ? b : fromQuat(slerp(toQuat(a), toQuat(b), t));
