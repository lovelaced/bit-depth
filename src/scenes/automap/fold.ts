// Folds the map. Each run of corridors is a chain of rigid pieces hinged at its portals. Folding turns
// the hinges from their real angles to the angles of the ship, so corridors keep their length on the way.
import { clamp, mix, smoother } from '../../engine/math.ts';
import type { Chart } from './chart.ts';
import { qApply, qInvMul, qMul, qSlerp } from './quat.ts';

export class Folder {
  /** Map positions of all portal corners: 4 corners x 3 floats per joint. */
  readonly corner: Float32Array;
  /** Joint positions, 3 per joint. */
  readonly P: Float64Array;
  private c: Chart;
  private Q: Float64Array;
  private relRaw: Float64Array;
  private relShip: Float64Array;
  private dRaw: Float64Array;
  private dShip: Float64Array;
  private q = new Float64Array(8);

  constructor(c: Chart) {
    this.c = c;
    const n = c.joints;
    this.corner = new Float32Array(n * 12);
    this.P = new Float64Array(n * 3);
    this.Q = new Float64Array(n * 4);
    this.relRaw = new Float64Array(n * 4);
    this.relShip = new Float64Array(n * 4);
    this.dRaw = new Float64Array(n * 3);
    this.dShip = new Float64Array(n * 3);
    const inv = new Float64Array(4);
    for (const r of c.runs) {
      for (let j = r.joint; j < r.joint + r.n; j++) {
        for (const [P, Q, rel, d] of [[c.rawP, c.rawQ, this.relRaw, this.dRaw], [c.shipP, c.shipQ, this.relShip, this.dShip]] as const) {
          qInvMul(rel, j * 4, Q, j * 4, Q, j * 4 + 4);
          for (let k = 0; k < 3; k++) inv[k] = -Q[j * 4 + k];
          inv[3] = Q[j * 4 + 3];
          const o = j * 3;
          qApply(d, o, inv, 0, P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2], 0, 0, 0);
        }
      }
    }
  }

  /** fold: 0 = the mine as it is, 1 = the ship. */
  update(fold: number): void {
    const { c, P, Q, q, corner, relRaw, relShip, dRaw, dShip } = this;
    for (const r of c.runs) {
      const f = smoother(0, 1, clamp(fold * 1.5 - r.delay * 0.5));
      const a = r.joint;
      const z = a + r.n;
      if (f <= 0 || f >= 1) {
        const fromP = f <= 0 ? c.rawP : c.shipP, fromQ = f <= 0 ? c.rawQ : c.shipQ;
        for (let i = a * 3; i < (z + 1) * 3; i++) P[i] = fromP[i];
        for (let i = a * 4; i < (z + 1) * 4; i++) Q[i] = fromQ[i];
      } else {
        const m = a + (r.n >> 1);
        for (let k = 0; k < 3; k++) P[m * 3 + k] = mix(c.rawP[m * 3 + k], c.shipP[m * 3 + k], f);
        qSlerp(Q, m * 4, c.rawQ, m * 4, c.shipQ, m * 4, f);
        for (let j = m; j < z; j++) {
          qSlerp(q, 0, relRaw, j * 4, relShip, j * 4, f);
          const d = j * 3;
          qApply(P, d + 3, Q, j * 4, mix(dRaw[d], dShip[d], f), mix(dRaw[d + 1], dShip[d + 1], f), mix(dRaw[d + 2], dShip[d + 2], f), P[d], P[d + 1], P[d + 2]);
          qMul(Q, j * 4 + 4, Q, j * 4, q, 0);
        }
        for (let j = m - 1; j >= a; j--) {
          qSlerp(q, 0, relRaw, j * 4, relShip, j * 4, f);
          for (let k = 0; k < 3; k++) q[k] = -q[k]; // conjugate
          qMul(Q, j * 4, Q, j * 4 + 4, q, 0);
          const d = j * 3;
          qApply(P, d, Q, j * 4, -mix(dRaw[d], dShip[d], f), -mix(dRaw[d + 1], dShip[d + 1], f), -mix(dRaw[d + 2], dShip[d + 2], f), P[d + 3], P[d + 4], P[d + 5]);
        }
      }
      for (let j = a; j <= z; j++) {
        const s = mix(1, c.section[j], f);
        const p = j * 3;
        for (let i = 0; i < 4; i++) {
          qApply(corner, j * 12 + i * 3, Q, j * 4, c.quad[j * 8 + i * 2] * s, c.quad[j * 8 + i * 2 + 1] * s, 0, P[p], P[p + 1], P[p + 2]);
        }
      }
    }
  }
}
