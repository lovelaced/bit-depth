import type { V3 } from '../meshes/mesh.ts';
export type { V3 } from '../meshes/mesh.ts';
export { add, cross, dot, len, lerp3, mul, norm, sub } from '../meshes/mesh.ts';

export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1): number => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const step01 = (a: number, b: number, x: number): number => clamp((x - a) / (b - a));
export const smooth = (a: number, b: number, x: number): number => {
  const t = step01(a, b, x);
  return t * t * (3 - 2 * t);
};
export const smoother = (a: number, b: number, x: number): number => {
  const t = step01(a, b, x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
/** Deterministic hash, 0..1. */
export const hash = (n: number): number => {
  let v = (Math.imul(n | 0, 747796405) + 2891336453) >>> 0;
  v = Math.imul((v >>> ((v >>> 28) + 4)) ^ v, 277803737) >>> 0;
  return ((v >>> 22) ^ v) >>> 0 === 0 ? 0 : (((v >>> 22) ^ v) >>> 0) / 4294967296;
};
/** Smooth 1D value noise, -1..1. */
export const noise1 = (x: number, seed = 0): number => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return mix(hash(i + seed * 7919), hash(i + 1 + seed * 7919), u) * 2 - 1;
};
/** Damped overshoot, 0 at x<=0 and settling on 1. */
export const spring = (x: number, freq = 2.2, damp = 5): number =>
  x <= 0 ? 0 : 1 - Math.exp(-damp * x) * Math.cos(TAU * freq * x);

/** Orthonormal basis: right, up, forward. Forward is +z in local space. */
export interface Basis {
  r: V3;
  u: V3;
  f: V3;
}
export const IDENT: Basis = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] };

export const xform = (b: Basis, v: V3): V3 => [
  b.r[0] * v[0] + b.u[0] * v[1] + b.f[0] * v[2],
  b.r[1] * v[0] + b.u[1] * v[1] + b.f[1] * v[2],
  b.r[2] * v[0] + b.u[2] * v[1] + b.f[2] * v[2],
];
export const xformInv = (b: Basis, v: V3): V3 => [
  b.r[0] * v[0] + b.r[1] * v[1] + b.r[2] * v[2],
  b.u[0] * v[0] + b.u[1] * v[1] + b.u[2] * v[2],
  b.f[0] * v[0] + b.f[1] * v[1] + b.f[2] * v[2],
];
/** a applied after b: (a*b) v = a (b v). */
export const mulB = (a: Basis, b: Basis): Basis => ({ r: xform(a, b.r), u: xform(a, b.u), f: xform(a, b.f) });
export const invB = (b: Basis): Basis => ({
  r: [b.r[0], b.u[0], b.f[0]],
  u: [b.r[1], b.u[1], b.f[1]],
  f: [b.r[2], b.u[2], b.f[2]],
});
/** Yaw turns right (+x), pitch turns up (+y), roll tips the right side down. Radians. */
export const ypr = (yaw: number, pitch: number, roll = 0): Basis => {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f: V3 = [sy * cp, sp, cy * cp];
  const r0: V3 = [cy, 0, -sy];
  const u0: V3 = [-sy * sp, cp, -cy * sp];
  const c = Math.cos(roll), s = Math.sin(roll);
  return {
    r: [r0[0] * c - u0[0] * s, r0[1] * c - u0[1] * s, r0[2] * c - u0[2] * s],
    u: [u0[0] * c + r0[0] * s, u0[1] * c + r0[1] * s, u0[2] * c + r0[2] * s],
    f,
  };
};
export const lookAt = (from: V3, to: V3, up: V3 = [0, 1, 0], roll = 0): Basis => {
  const d: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const L = Math.hypot(...d) || 1;
  const f: V3 = [d[0] / L, d[1] / L, d[2] / L];
  let r: V3 = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]];
  const rl = Math.hypot(...r) || 1;
  r = [r[0] / rl, r[1] / rl, r[2] / rl];
  const u: V3 = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  return roll ? mulB({ r, u, f }, ypr(0, 0, roll)) : { r, u, f };
};
export const orthonormal = (b: Basis): Basis => {
  const f = nrm(b.f);
  const d = b.r[0] * f[0] + b.r[1] * f[1] + b.r[2] * f[2];
  const r = nrm([b.r[0] - f[0] * d, b.r[1] - f[1] * d, b.r[2] - f[2] * d]);
  return { r, u: [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]], f };
};
const nrm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** Shortest-path blend for bases less than about 150 degrees apart. */
export const mixB = (a: Basis, b: Basis, t: number): Basis => orthonormal({
  r: [mix(a.r[0], b.r[0], t), mix(a.r[1], b.r[1], t), mix(a.r[2], b.r[2], t)],
  u: a.u,
  f: [mix(a.f[0], b.f[0], t), mix(a.f[1], b.f[1], t), mix(a.f[2], b.f[2], t)],
});
/** Integrates a quantity sampled as f(x) into a lookup table. Deterministic, built once. */
export class Integral {
  private table: Float64Array;
  private a: number;
  private dt: number;
  constructor(f: (x: number) => number, a: number, b: number, n: number) {
    this.a = a;
    this.dt = (b - a) / n;
    this.table = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const x = a + i * this.dt;
      this.table[i + 1] = this.table[i] + (this.dt / 6) * (f(x) + 4 * f(x + this.dt / 2) + f(x + this.dt));
    }
  }
  at(x: number): number {
    const p = clamp((x - this.a) / this.dt, 0, this.table.length - 1);
    const i = Math.min(this.table.length - 2, Math.floor(p));
    return mix(this.table[i], this.table[i + 1], p - i);
  }
}
