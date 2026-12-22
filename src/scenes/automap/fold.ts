// Folds the map. Each run of corridors is a chain of rigid pieces hinged at its portals. Folding turns
// the hinges from their real angles to the angles of the face, so corridors keep their length on the way.
import { EYES, lids } from '../arena/face.ts';
import { clamp, mix, smooth, smoother } from '../../engine/math.ts';
import { FACE_UNIT, RUN } from './chart.ts';
import type { Chart } from './chart.ts';
import { qApply, qInvMul, qMul, qSlerp } from './quat.ts';

/** How the eyes stand. */
export interface Look {
  open: number; // 0 asleep, 1 awake
  gazeX: number; // face units
  gazeY: number;
  dilate: number; // pupil size, 1 = as drawn in face.ts
}

const LID_N = 33;

export class Folder {
  /** World positions of all portal corners: 4 corners x 3 floats per joint. */
  readonly corner: Float32Array;
  /** Joint positions, 3 per joint. */
  readonly P: Float64Array;
  private c: Chart;
  private Q: Float64Array;
  private relRaw: Float64Array;
  private relFace: Float64Array;
  private dRaw: Float64Array;
  private dFace: Float64Array;
  private inv = new Float64Array(4);
  private q = new Float64Array(8);
  private lid: { sleep: Float64Array; up: Float64Array; low: Float64Array }[];

  constructor(c: Chart) {
    this.c = c;
    const n = c.joints;
    this.corner = new Float32Array(n * 12);
    this.P = new Float64Array(n * 3);
    this.Q = new Float64Array(n * 4);
    this.relRaw = new Float64Array(n * 4);
    this.relFace = new Float64Array(n * 4);
    this.dRaw = new Float64Array(n * 3);
    this.dFace = new Float64Array(n * 3);
    for (const r of c.runs) {
      for (let j = r.joint; j < r.joint + r.n; j++) {
        for (const [P, Q, rel, d] of [[c.rawP, c.rawQ, this.relRaw, this.dRaw], [c.faceP, c.faceQ, this.relFace, this.dFace]] as const) {
          qInvMul(rel, j * 4, Q, j * 4, Q, j * 4 + 4);
          for (let k = 0; k < 3; k++) this.inv[k] = -Q[j * 4 + k];
          this.inv[3] = Q[j * 4 + 3];
          const o = j * 3;
          qApply(d, o, this.inv, 0, P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2], 0, 0, 0);
        }
      }
    }
    this.lid = ([0, 1] as const).map((eye) => {
      const a = lids(eye, 0, LID_N);
      const b = lids(eye, 1, LID_N);
      const y = (l: readonly (readonly [number, number])[]) => Float64Array.from(l, (p) => p[1]);
      return { sleep: y(a.upper), up: y(b.upper), low: y(b.lower) };
    });
  }

  /** fold: 0 = the mine as it is, 1 = the face. */
  update(fold: number, look: Look): void {
    const { c, P, Q, q } = this;
    for (const r of c.runs) {
      const f = smoother(0, 1, clamp(fold * 1.5 - r.delay * 0.5));
      const a = r.joint;
      const z = a + r.n;
      if (f <= 0) {
        for (let i = a * 3; i < (z + 1) * 3; i++) P[i] = c.rawP[i];
        for (let i = a * 4; i < (z + 1) * 4; i++) Q[i] = c.rawQ[i];
      } else if (f >= 1) {
        const o = r.kind === RUN.LIDS ? look.open : 0;
        for (let i = a * 3; i < (z + 1) * 3; i++) P[i] = mix(c.faceP[i], c.wakeP[i], o);
        if (o <= 0) for (let i = a * 4; i < (z + 1) * 4; i++) Q[i] = c.faceQ[i];
        else for (let j = a; j <= z; j++) qSlerp(Q, j * 4, c.faceQ, j * 4, c.wakeQ, j * 4, clamp(o));
      } else {
        const m = a + (r.n >> 1);
        for (let k = 0; k < 3; k++) P[m * 3 + k] = mix(c.rawP[m * 3 + k], c.faceP[m * 3 + k], f);
        qSlerp(Q, m * 4, c.rawQ, m * 4, c.faceQ, m * 4, f);
        for (let j = m; j < z; j++) {
          qSlerp(q, 0, this.relRaw, j * 4, this.relFace, j * 4, f);
          const d = j * 3;
          qApply(P, d + 3, Q, j * 4, mix(this.dRaw[d], this.dFace[d], f), mix(this.dRaw[d + 1], this.dFace[d + 1], f), mix(this.dRaw[d + 2], this.dFace[d + 2], f), P[d], P[d + 1], P[d + 2]);
          qMul(Q, j * 4 + 4, Q, j * 4, q, 0);
        }
        for (let j = m - 1; j >= a; j--) {
          qSlerp(q, 0, this.relRaw, j * 4, this.relFace, j * 4, f);
          for (let k = 0; k < 3; k++) q[k] = -q[k]; // conjugate
          qMul(Q, j * 4, Q, j * 4 + 4, q, 0);
          const d = j * 3;
          qApply(P, d, Q, j * 4, -mix(this.dRaw[d], this.dFace[d], f), -mix(this.dRaw[d + 1], this.dFace[d + 1], f), -mix(this.dRaw[d + 2], this.dFace[d + 2], f), P[d + 3], P[d + 4], P[d + 5]);
        }
      }
      this.corners(a, z, f, r.kind, r.eye, look);
    }
  }

  private corners(a: number, z: number, f: number, kind: number, eye: number, look: Look): void {
    const { c, P, Q, corner } = this;
    const ball = kind === RUN.IRIS || kind === RUN.PUPIL;
    let gx = 0, gy = 0, cx = 0, cy = 0, k = 1;
    if (ball && f > 0) {
      const e = EYES[eye as 0 | 1].center;
      gx = look.gazeX * FACE_UNIT * f;
      gy = look.gazeY * FACE_UNIT * f;
      cx = (e[0] - EYES[0].center[0]) * FACE_UNIT;
      cy = (e[1] - EYES[0].center[1]) * FACE_UNIT;
      k = kind === RUN.PUPIL ? mix(1, look.dilate, f) : 1;
    }
    for (let j = a; j <= z; j++) {
      const s = mix(1, c.section[j], f);
      const p = j * 3;
      const X = k === 1 ? P[p] : cx + (P[p] - cx) * k;
      const Y = k === 1 ? P[p + 1] : cy + (P[p + 1] - cy) * k;
      for (let i = 0; i < 4; i++) {
        const o = j * 12 + i * 3;
        qApply(corner, o, Q, j * 4, c.quad[j * 8 + i * 2] * s, c.quad[j * 8 + i * 2 + 1] * s, 0, X + gx, Y + gy, P[p + 2]);
        if (ball && f > 0.4) {
          const y = this.behindLids(eye as 0 | 1, corner[o], corner[o + 1], look.open);
          corner[o + 1] = mix(corner[o + 1], y, smooth(0.4, 1, f));
        }
      }
    }
  }

  /** The eyeball only shows between the lids. */
  private behindLids(eye: 0 | 1, x: number, y: number, open: number): number {
    const e = EYES[eye];
    const E0 = EYES[0].center;
    const l = this.lid[eye];
    const u = clamp(((x / FACE_UNIT + E0[0] - e.center[0]) / e.half[0] + 1) / 2) * (LID_N - 1);
    const i = Math.min(LID_N - 2, Math.floor(u));
    const v = u - i;
    const sleep = mix(l.sleep[i], l.sleep[i + 1], v);
    const hi = mix(sleep, mix(l.up[i], l.up[i + 1], v), open);
    const lo = mix(sleep, mix(l.low[i], l.low[i + 1], v), open);
    return (clamp(y / FACE_UNIT + E0[1], lo, hi) - E0[1]) * FACE_UNIT;
  }
}
