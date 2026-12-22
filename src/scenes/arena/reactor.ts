// The reactor's plumbing: glass pipes from the chamber walls, the cradle that holds the sphere, and the
// shell that hatches. All of it is blown away at bar 104, when the core turns out to be a warship's heart.
import { TAU, cross, mix, mul, norm, sub, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { BONE, MAT } from './hull.ts';
import type { Yard } from './hull.ts';

/** Color pipes, spread over the sphere but clear of the flight path along z. */
export const PIPES: readonly { dir: V3; ramp: number }[] = (() => {
  const ramps = [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.HAZARD, RAMP.VEIN_C, RAMP.ACID, RAMP.TRIM, RAMP.COLD, RAMP.VEIN_A, RAMP.PHOSPHOR, RAMP.SODIUM, RAMP.VEIN_B, RAMP.VEIN_C];
  return ramps.map((ramp, i) => {
    const a = (i / ramps.length) * TAU + 0.26;
    const z = [0.12, 0.62, -0.18, 0.45, 0.05, 0.7, -0.1, 0.35, 0.58, 0.02, 0.5, 0.25][i];
    const s = Math.sqrt(1 - z * z);
    return { dir: [Math.cos(a) * s, Math.sin(a) * s, z] as V3, ramp };
  });
})();

export function buildReactor(y: Yard): void {
  const ring = (q: number, z: number, n: number): V3[] => Array.from({ length: n }, (_, j) => [Math.cos((j / n) * TAU) * q, Math.sin((j / n) * TAU) * q, z] as V3);
  PIPES.forEach((p, k) => {
    const f = p.dir;
    const r = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f));
    const b: Basis = { r, u: cross(f, r), f };
    const n = 9;
    const z0 = 8.2, z1 = 98;
    for (let i = 0; i < n; i++) {
      const a = mix(z0, z1, i / n), c = mix(z0, z1, (i + 1) / n);
      y.part(BONE.WORLD, mul(f, (a + c) / 2), b, (c - a) / 2, (m) => {
        const h = (c - a) / 2;
        const G = 8;
        const A = ring(0.95, -h + 0.7, G), B = ring(0.95, h - 0.7, G);
        for (let j = 0; j < G; j++) {
          const q = (j + 1) % G;
          m.quad(A[j], A[q], B[q], B[j], { ramp: p.ramp, mat: MAT.PIPE, albedo: 1, emit: 0.7, gloss: 0.9, part: k }, [[j / G, a + 0.7], [(j + 1) / G, a + 0.7], [(j + 1) / G, c - 0.7], [j / G, c - 0.7]]);
        }
        m.loft([ring(1.3, -h, 8), ring(1.3, -h + 0.8, 8)], { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.6, gloss: 0.6 });
        m.loft([ring(1.3, h - 0.8, 8), ring(1.3, h, 8)], { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.6, gloss: 0.6 });
      }, { kind: 'pipe', k: k * 16 + i });
    }
  });
  // Cradle: claws that hold the sphere where the pipes meet it.
  for (let k = 0; k < PIPES.length; k++) {
    const f = PIPES[k].dir;
    const r = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f));
    y.part(BONE.WORLD, mul(f, 7.4), { r, u: cross(f, r), f }, 2, (m) => {
      m.loft([ring(2.2, -1.0, 6), ring(2.0, -0.2, 6), ring(1.3, 1.1, 6)], { ramp: RAMP.RUST, mat: MAT.STEEL, albedo: 0.62, gloss: 0.5 });
    }, { kind: 'cradle', k });
  }
  // The shell, hidden inside the smooth sphere until it hatches.
  const RING = [RAMP.VEIN_A, RAMP.TRIM, RAMP.SODIUM, RAMP.HAZARD, RAMP.ACID, RAMP.PHOSPHOR, RAMP.VEIN_B, RAMP.COLD, RAMP.VEIN_C];
  for (let i = 0; i < 7; i++) {
    const n = [4, 8, 11, 12, 11, 8, 4][i];
    for (let j = 0; j < n; j++) {
      const la = (v: number) => (v / 7 - 0.5) * Math.PI;
      const lo = (v: number) => ((v + (i % 2) * 0.5) / n) * TAU;
      const jit = () => y.rnd.sign() * 0.12;
      const P = (x: number, v: number, r: number): V3 => {
        const a = la(v), b = lo(x);
        return [Math.cos(a) * Math.cos(b) * r, Math.sin(a) * r, Math.cos(a) * Math.sin(b) * r];
      };
      const q = [[j + jit(), i + jit()], [j + 1 + jit(), i + jit()], [j + 1 + jit(), i + 1 + jit()], [j + jit(), i + 1 + jit()]];
      const c = P(j + 0.5, i + 0.5, 5.8);
      y.part(BONE.WORLD, c, ypr(0, 0), 2, (m) => {
        const F = q.map(([x, v]) => sub(P(x, v, 6), c));
        const B = q.map(([x, v]) => sub(P(x, v, 5.45), c));
        m.quad(F[0], F[1], F[2], F[3], { ramp: RING[(i + Math.floor(j / 3)) % 9], mat: MAT.WELL, emit: 1.0, albedo: 1 });
        m.quad(B[3], B[2], B[1], B[0], { ramp: RAMP.SLATE, mat: MAT.STEEL, albedo: 0.35 });
        for (let e = 0; e < 4; e++) m.quad(F[e], B[e], B[(e + 1) % 4], F[(e + 1) % 4], { ramp: RAMP.WHITE, mat: MAT.STEEL, albedo: 0.9 });
      }, { kind: 'shell', k: i * 12 + j });
    }
  }
}
