// Where the nave stands: the route of bars 64-72 laid out in ordinary space, and a center line that
// follows it loosely, so the ship drifts from side to side inside a much larger room.
import { IDENT, mulB, xform } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { curveAt } from '../../world/flight.ts';
import { locate } from '../../world/mine.ts';
import { ORIGIN } from '../../world/route.ts';
import type { MineWorld } from '../../world/route.ts';
import { distanceAtBar } from '../../world/speed.ts';

export interface Place { pos: V3; basis: Basis }
export interface Nave {
  /** Mine segment id to its frame in nave space. */
  places: Map<number, Place>;
  /** Center line: x = a + b * g((z - c) * d), g(t) = t / sqrt(1 + t * t). */
  axis: readonly [number, number, number, number];
  /** Route distance to nave z. */
  zOf(s: number): number;
}
export const axisX = ([a, b, c, d]: Nave['axis'], z: number): number => {
  const t = (z - c) * d;
  return a + (b * t) / Math.sqrt(1 + t * t);
};

export function layNave(w: MineWorld): Nave {
  const route = w.inbound;
  const sAt = (bar: number) => ORIGIN + distanceAtBar(bar);
  const first = locate(w.mine, route, sAt(63)).i;
  const zero = locate(w.mine, route, sAt(64)).i;
  const last = Math.min(route.length - 1, locate(w.mine, route, sAt(74)).i);
  // Frames of all segments, first relative to the first one.
  const rel: Place[] = [{ pos: [0, 0, 0], basis: IDENT }];
  for (let i = first + 1; i <= last; i++) {
    const s = w.mine.segs[route[i]];
    const p = rel[rel.length - 1];
    const q = xform(p.basis, s.parentPos);
    rel.push({ pos: [p.pos[0] + q[0], p.pos[1] + q[1], p.pos[2] + q[2]], basis: mulB(p.basis, s.parentBasis) });
  }
  // Turn everything so the segment at bar 64 looks along +z from the origin.
  const o = rel[zero - first];
  const inv: Basis = {
    r: [o.basis.r[0], o.basis.u[0], o.basis.f[0]], u: [o.basis.r[1], o.basis.u[1], o.basis.f[1]], f: [o.basis.r[2], o.basis.u[2], o.basis.f[2]],
  };
  const places = new Map<number, Place>();
  rel.forEach((p, k) => {
    places.set(route[first + k], {
      pos: xform(inv, [p.pos[0] - o.pos[0], p.pos[1] - o.pos[1], p.pos[2] - o.pos[2]]), basis: mulB(inv, p.basis),
    });
  });
  const pts: V3[] = [];
  const ss: number[] = [];
  for (let k = 0; k <= 96; k++) {
    const s = sAt(64) + ((sAt(72) - sAt(64)) * k) / 96;
    const c = curveAt(w, route, s);
    const f = places.get(c.seg)!;
    const q = xform(f.basis, c.pos);
    pts.push([q[0] + f.pos[0], q[1] + f.pos[1], q[2] + f.pos[2]]);
    ss.push(s);
  }
  // Fit one gentle S. The nave never turns faster than this, whatever the corridor does.
  let axis: [number, number, number, number] = [0, 0, 0, 1];
  let best = Infinity;
  for (let c = 0; c <= 260; c += 10) {
    for (const len of [45, 60, 80, 110]) {
      let sg = 0, sgg = 0, sx = 0, sgx = 0;
      const g = pts.map((p) => { const t = (p[2] - c) / len; return t / Math.sqrt(1 + t * t); });
      pts.forEach((p, i) => { sg += g[i]; sgg += g[i] * g[i]; sx += p[0]; sgx += g[i] * p[0]; });
      const n = pts.length;
      const det = n * sgg - sg * sg;
      if (Math.abs(det) < 1e-6) continue;
      const b = (n * sgx - sg * sx) / det;
      const a = (sx - b * sg) / n;
      const err = pts.reduce((e, p, i) => e + (a + b * g[i] - p[0]) ** 2, 0) + Math.abs(b / len) * 40;
      if (err < best) { best = err; axis = [a, b, c, 1 / len]; }
    }
  }
  const zOf = (s: number): number => {
    const x = ((s - ss[0]) / (ss[96] - ss[0])) * 96;
    const i = Math.max(0, Math.min(95, Math.floor(x)));
    return pts[i][2] + (pts[i + 1][2] - pts[i][2]) * (x - i);
  };
  return { places, axis, zOf };
}
