// Folds the map. The tunnel splits into lengths that wind up into one thick cable around the ship's long
// axis, every length a strand. Then the cable unscrews onto the hull from tail to nose, one section per hit.
import { clamp, mix, smooth, smoother } from '../../engine/math.ts';
import { markers } from '../../score/markers.ts';
import { AXLE_Y, NOSE, TAIL } from './chart.ts';
import type { Chart } from './chart.ts';
import { qApply, qFrom, qSlerp } from './quat.ts';

/** Bars. The mine lets go at FREE, and each hit slams one more section into place. The lead plays on all of them. */
export const FREE = 90.2;
export const LOCK: readonly number[] = markers('lock').map((m) => m.bar);
/** How far toward the nose each hit gets: engines and fins, wings, their guns, canopy, gun barrels, nose. */
const REACH: readonly number[] = [-1.75, -0.75, 0.2, 1.2, 2.3, NOSE + 0.1];
/** Length of the piece that bends between cable and hull, in ship meters. */
const BEND = 1.5;
const START = TAIL - BEND;
/** Radius of the cable, how tightly it is twisted (radians per meter), and how fast it turns (radians per bar). */
const THICK = 1.12;
const TWIST = 0.62;
const TURN = 5.5;
/** Bars a section takes to come down. It is fastest when it hits. The first one has the longest way. */
const FALL: readonly number[] = [0.24, 0.12, 0.12, 0.12, 0.12, 0.1];

/** How far toward the nose the hull is finished. */
export function front(bar: number): number {
  let z = START;
  LOCK.forEach((hit, i) => {
    const x = clamp((bar - hit) / FALL[i] + 1);
    z += (REACH[i] - (i ? REACH[i - 1] : START)) * x * x;
  });
  return z;
}
/** The hit that locks a point of the hull. */
export const lockOf = (z: number): number => LOCK[Math.max(0, REACH.findIndex((r) => z <= r))];

export class Folder {
  /** Map positions of all portal corners: 4 corners x 3 floats per joint. */
  readonly corner: Float32Array;
  /** Joint positions, 3 per joint. */
  readonly P: Float64Array;
  /** 0 a piece of the mine, 1 a strand of the cable or part of the ship. Per joint. */
  readonly wound: Float32Array;
  /** Middle of everything drawn, by length. */
  readonly middle: [number, number, number] = [0, 0, 0];
  private c: Chart;
  private Q: Float64Array;

  constructor(c: Chart) {
    this.c = c;
    this.corner = new Float32Array(c.joints * 12);
    this.P = new Float64Array(c.joints * 3);
    this.Q = new Float64Array(c.joints * 4);
    this.wound = new Float32Array(c.joints);
  }

  update(bar: number): void {
    const { c, P, Q, corner, wound } = this;
    const { at, basis: B, scale } = c.ship;
    if (bar <= FREE || bar >= LOCK[LOCK.length - 1]) {
      const done = bar > FREE;
      P.set(done ? c.shipP : c.rawP);
      Q.set(done ? c.shipQ : c.rawQ);
      wound.fill(done ? 1 : 0);
    } else {
      const zf = front(bar);
      const spin = TURN * Math.max(0, LOCK[0] - FALL[0] / 2 - bar);
      // Where every joint is: on its way from the mine into the cable, or from the cable onto the hull.
      for (let j = 0; j < c.joints; j++) {
        const start = FREE + 0.06 * (1 - c.along[j]); // the near end lets go first
        const e = (wound[j] = smoother(start, start + 0.28, bar));
        const a1 = c.round[j * 3], r1 = c.round[j * 3 + 1], z1 = c.round[j * 3 + 2];
        const a0 = c.strand[j * 2], z0 = c.strand[j * 2 + 1];
        const on = 1 - smooth(0, BEND, z1 - zf);
        const a = mix(a0 + TWIST * (z0 - zf) + spin, a1, on);
        const r = mix(THICK, r1, on);
        const x = Math.cos(a) * r * scale, y = (Math.sin(a) * r + AXLE_Y) * scale, z = mix(z0, z1, on) * scale;
        for (let k = 0; k < 3; k++) {
          const p = at[k] + B.r[k] * x + B.u[k] * y + B.f[k] * z;
          P[j * 3 + k] = mix(c.rawP[j * 3 + k], p, e);
        }
      }
      // Which way they point: along the run, ceiling away from the axis, as in the finished ship.
      const [ox, oy, oz] = [0, 1, 2].map((k) => at[k] + B.u[k] * AXLE_Y * scale);
      for (const r of c.runs) {
        for (let j = r.joint; j <= r.joint + r.n; j++) {
          const p = Math.max(r.joint, j - 1) * 3, n = Math.min(r.joint + r.n, j + 1) * 3;
          let fx = P[n] - P[p], fy = P[n + 1] - P[p + 1], fz = P[n + 2] - P[p + 2];
          const fl = Math.hypot(fx, fy, fz) || 1;
          fx /= fl; fy /= fl; fz /= fl;
          let ux = P[j * 3] - ox, uy = P[j * 3 + 1] - oy, uz = P[j * 3 + 2] - oz;
          const along = ux * B.f[0] + uy * B.f[1] + uz * B.f[2];
          ux -= B.f[0] * along; uy -= B.f[1] * along; uz -= B.f[2] * along;
          const d = ux * fx + uy * fy + uz * fz;
          ux -= fx * d; uy -= fy * d; uz -= fz * d;
          const ul = Math.hypot(ux, uy, uz) || 1;
          ux /= ul; uy /= ul; uz /= ul;
          qFrom(Q, j * 4, uy * fz - uz * fy, uz * fx - ux * fz, ux * fy - uy * fx, ux, uy, uz, fx, fy, fz);
          if (wound[j] < 1) qSlerp(Q, j * 4, c.rawQ, j * 4, Q, j * 4, smooth(0, 0.6, wound[j]));
        }
      }
    }
    const m = this.middle;
    m[0] = m[1] = m[2] = 0;
    let sum = 0;
    for (const q of c.tubes) {
      if (q.depth) continue;
      sum += q.seg.len;
      for (let k = 0; k < 3; k++) m[k] += (P[q.a * 3 + k] + P[q.b * 3 + k]) * 0.5 * q.seg.len;
    }
    for (let k = 0; k < 3; k++) m[k] /= sum;
    for (let j = 0; j < c.joints; j++) {
      const s = mix(1, c.section[j], wound[j]);
      const p = j * 3;
      for (let i = 0; i < 4; i++) {
        qApply(corner, j * 12 + i * 3, Q, j * 4, c.quad[j * 8 + i * 2] * s, c.quad[j * 8 + i * 2 + 1] * s, 0, P[p], P[p + 1], P[p + 2]);
      }
    }
  }
}
