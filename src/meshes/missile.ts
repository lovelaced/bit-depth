import { MAT, Solid, ringAt } from './build.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';
import { RAMP } from '../engine/ramps.ts';

/** 1.5 m, nose along +z, centered on the origin. Drawn larger than life when the camera rides it. */
export function buildMissile(): MeshData {
  const b = new Solid();
  const body: Attr = { ramp: RAMP.HULL, mat: MAT.PLAIN, albedo: 0.72, gloss: 0.5, part: 1 };
  const red: Attr = { ramp: RAMP.TRIM, mat: MAT.PLAIN, albedo: 0.8, gloss: 0.5, part: 2 };
  const steel: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.32, gloss: 0.6, part: 3 };
  const prof: [number, number][] = [[-0.62, 0.1], [-0.5, 0.125], [-0.16, 0.125], [-0.08, 0.125], [0.28, 0.125], [0.36, 0.125], [0.42, 0.12], [0.62, 0.075], [0.76, 0.012]];
  b.lathe([0, 0, 0], [0, 0, 1], prof, 8, (r) => (r >= 6 || r === 2 ? red : r === 4 ? { ...red, ramp: RAMP.HAZARD, part: 4 } : r === 0 ? steel : body), true, true);
  b.lathe([0, 0, -0.62], [0, 0, -1], [[0, 0.075], [0.09, 0.105]], 8, steel, false, false);
  const disc = ringAt([0, 0, -0.66], [0, 0, 1], 0.09, 8, 0.5);
  b.poly(disc, { ramp: RAMP.SODIUM, mat: MAT.NOZZLE, emit: 3.6, albedo: 0.2, part: 5 }, [0, 0, 0], disc.map((p) => [p[0] / 0.09, p[1] / 0.09] as const));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const c = Math.cos(a), s = Math.sin(a);
    const p = (r: number, z: number, w: number): V3 => [c * r - s * w, s * r + c * w, z];
    const fin = (r0: number, r1: number, z0: number, z1: number, z2: number, z3: number, at: Attr) => b.skin([
      [p(r0, z0, -0.012), p(r0, z1, -0.012), p(r0, z1, 0.012), p(r0, z0, 0.012)],
      [p(r1, z2, -0.006), p(r1, z3, -0.006), p(r1, z3, 0.006), p(r1, z2, 0.006)],
    ], at);
    fin(0.11, 0.33, -0.28, -0.62, -0.5, -0.7, { ...red, part: 6 });
    fin(0.11, 0.21, 0.24, 0.08, 0.14, 0.06, { ...steel, part: 7 });
  }
  return b.build();
}

/** Missile exhaust: hot core in a longer orange tail. Unit length along -z, starts at the origin. */
export function buildFlame(): MeshData {
  const b = new Solid();
  const layer = (r: number, z1: number, ramp: number, emit: number, part: number, z0: number) => {
    const n = 7;
    const prof = [[z0, r * 0.6], [z0 - z1 * 0.22, r], [z0 - z1 * 0.6, r * 0.55], [z0 - z1, 0.004]] as const;
    for (let k = 0; k < 3; k++) {
      const A = ringAt([0, 0, prof[k][0]], [0, 0, 1], prof[k][1], n, 0);
      const B = ringAt([0, 0, prof[k + 1][0]], [0, 0, 1], prof[k + 1][1], n, 0);
      const t = (q: number) => (z0 - prof[q][0]) / z1;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.poly([A[i], A[j], B[j], B[i]], { ramp, mat: MAT.FLAME, albedo: 0, emit, part, line: 0 }, [0, 0, (prof[k][0] + prof[k + 1][0]) / 2],
          [[i, t(k)], [i + 1, t(k)], [i + 1, t(k + 1)], [i, t(k + 1)]]);
      }
    }
  };
  layer(0.13, 1, RAMP.SODIUM, 2.2, 1, 0);
  return b.build();
}
