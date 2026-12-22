// The warship. Built on screen from what it tears off the chamber walls, with the reactor core as its heart.
// Everything rakes forward: claw wings, dorsal blade, forked prow. Left and right are not the same.
import { TAU, add, cross, lookAt, mix, mul, norm, sub, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import type { Attr, MeshBuilder } from '../../meshes/mesh.ts';
import { RAMP } from '../../engine/ramps.ts';
import { BONE, MAT, Yard } from './hull.ts';
import type { WarshipMesh } from './hull.ts';
import { buildReactor } from './reactor.ts';

// ---- Joints, in ship space unless noted ----
export const LENS_AT: V3 = [-5, 10.2, -13];
export const LENS_R = 2.9;
export const MUZZLE: V3 = [0, -14, -25]; // the plasma cannon's mouth
export const PROW_AT: V3 = [0, -11, 0];
export const POD_AT: V3 = [12.5, 14.2, 3];
export const FIN_AT: V3 = [-11, 11, 11];
export const SHOULDER_L: V3 = [-15.5, 3.4, 6];
export const SHOULDER_R: V3 = [15.5, 2.4, 6];
export const ELBOW_L: V3 = [-20, 7, -5]; // from the shoulder
export const ELBOW_R: V3 = [18, 5, -4];
/** Gun housings: 0 and 1 left, 2 and 3 right. The outer ones hang under the wings. */
export const GUNS: readonly V3[] = [[-29, -0.5, -8], [-20.8, -5, -10], [21, -5.5, -11], [29, -2, -7]];
export const GUN_LENGTH = 15; // housing pivot to muzzle
export const GILLS = 5;
export const SLATS = 8;
export const CAVITY = 6.6; // radius of the opening in front of the core

const A = (ramp: number, albedo: number, mat: number = MAT.ARMOR, o: Partial<Attr> = {}): Attr => ({ ramp, albedo, mat, gloss: 0.45, ...o });
const PALE = A(RAMP.STEEL, 0.62), DEEP = A(RAMP.SLATE, 0.5), RUSTY = A(RAMP.RUST, 0.58), WARN = A(RAMP.HAZARD, 0.62, MAT.HAZARD);
const STEEL = A(RAMP.STEEL, 0.6, MAT.STEEL, { gloss: 0.7 }), DARK = A(RAMP.SLATE, 0.3, MAT.DARK);

/** n points on a circle in the plane of r and u. */
const circle = (c: V3, r: number, n: number, b: Basis = ypr(0, 0), phase = 0): V3[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU + phase;
    return add(c, add(mul(b.r, Math.cos(a) * r), mul(b.u, Math.sin(a) * r)));
  });
/** Hull section at z: eight corners, flat top and bottom, hard shoulders. */
const section = (z: number, w: number, t: number, b: number, x = 0, chin = 0.5, brow = 0.45): V3[] => [
  [x - w * brow, t, z], [x + w * brow, t, z], [x + w, t * 0.38 + b * 0.08, z], [x + w * 0.94, b * 0.5, z],
  [x + w * chin, b, z], [x - w * chin, b, z], [x - w * 0.94, b * 0.5, z], [x - w, t * 0.38 + b * 0.08, z],
];
/** A blade's section: c center, `wide` toward the cutting edge, `thick` across it. Six corners, sharp in front. */
const blade = (c: V3, edge: V3, side: V3, wide: number, thick: number): V3[] => {
  const p = (e: number, s: number): V3 => add(c, add(mul(edge, e * wide), mul(side, s * thick)));
  return [p(1, 0), p(0.25, 0.5), p(-0.75, 0.42), p(-1, 0), p(-0.75, -0.42), p(0.25, -0.5)];
};
/** Rings of a blade that sweeps along points. `inner` is where the cutting edge faces. */
function sweep(path: readonly V3[], wide: readonly number[], thick: readonly number[], inner: V3): V3[][] {
  return path.map((p, i) => {
    const t = norm(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]));
    const e0 = sub(inner, mul(t, inner[0] * t[0] + inner[1] * t[1] + inner[2] * t[2]));
    const e = norm(e0);
    return blade(p, e, cross(t, e), wide[i], thick[i]);
  });
}
const tubeZ = (m: MeshBuilder, prof: readonly (readonly [number, number])[], n: number, at: Attr, cap = true): void => {
  const f = ypr(0, 0);
  m.loft(prof.map(([z, r]) => circle([0, 0, z], r, n, f, Math.PI / n)), at, cap, cap);
};

export function buildWarship(): WarshipMesh {
  const y = new Yard();
  hull(y);
  engines(y);
  wingL(y);
  wingR(y);
  guns(y);
  fin(y);
  pod(y);
  lens(y);
  prow(y);
  slats(y);
  y.module = {};
  buildReactor(y);
  return y.done();
}

// ---- The hull around the core -----------------------------------------------------------------------
function hull(y: Yard): void {
  const rings = [
    section(-14, 13, 8.6, -9), section(-4.5, 17.4, 12, -11.5), section(9, 18, 13.4, -12), section(22, 14.4, 11.6, -10), section(32, 9, 7.8, -6.4),
  ];
  y.module = { mod: 'hull', lock: 105, from: [0, 0.35, 1] };
  // The skeleton: six ribs and eight stringers. You see it once the armor is gone.
  const bone = { ...STEEL, albedo: 0.5 };
  for (let i = 0; i < 6; i++) {
    const z = -3 + i * 6.4;
    const q = Math.min(3, rings.findIndex((r) => r[0][2] > z) - 1);
    const f = (z - rings[q][0][2]) / (rings[q + 1][0][2] - rings[q][0][2]);
    const S = (k: number, dz: number): V3[] => rings[q].map((p, j) => {
      const e = rings[q + 1][j];
      return [mix(p[0], e[0], f) * k, mix(p[1], e[1], f) * k, z + dz];
    });
    y.part(BONE.HULL, [0, 0, 0], ypr(0, 0), 14, (m) => {
      const [A, B, C, D] = [S(0.9, -0.6), S(0.9, 0.6), S(0.76, 0.6), S(0.76, -0.6)];
      for (let j = 0; j < 8; j++) {
        const n = (j + 1) % 8;
        for (const [P, Q] of [[A, B], [B, C], [C, D], [D, A]]) m.quad(P[j], P[n], Q[n], Q[j], bone);
      }
    }, { kind: 'frame', k: i });
  }
  for (let j = 0; j < 8; j++) {
    y.part(BONE.HULL, [0, 0, 0], ypr(0, 0), 16, (m) => {
      for (let r = 1; r < 4; r++) {
        const a = mul(rings[r][j], 0.84), b = mul(rings[r + 1][j], 0.84);
        const P = [a, b].map((c, k) => circle([c[0], c[1], rings[r + k][0][2]], 0.55, 4));
        m.loft(P, bone);
      }
    }, { kind: 'frame', k: 8 + j });
  }
  // A bulkhead behind the core, so its light only leaves to the front and through the gaps.
  y.part(BONE.HULL, [0, 0, 8], ypr(0, 0), 7, (m) => m.loft([circle([0, 0, -0.8], 8.4, 16), circle([0, 0, 0.8], 8, 16)], { ...DARK, albedo: 0.05 }), { kind: 'frame', k: 20 });
  y.skin(BONE.HULL, rings, 1.3, (r, i) => {
    if (i === 0) return r === 1 ? RUSTY : PALE;
    if (i === 1 || i === 7) return r === 2 ? DEEP : PALE;
    if (i === 2 || i === 6) return RUSTY;
    return DEEP;
  }, { bevel: 0.6, gap: 0.2 });
  // The funnel around the core, eight heavy wedges.
  const lip = section(-14.8, 13.2, 8.8, -9.2);
  for (let i = 0; i < 8; i++) {
    // Match each hull side with the mouth corner pair that lies in the same direction.
    const a = lip[i], b = lip[(i + 1) % 8];
    const near = (p: V3): V3 => mul3(norm([p[0], p[1], 0]), CAVITY + 0.2, -9.4);
    y.armor(BONE.HULL, [a, b, near(b), near(a)], 1.6, [0, 0, 6], i === 0 ? PALE : i === 1 || i === 7 ? PALE : i === 2 || i === 6 ? RUSTY : DEEP, { bevel: 0.5, gap: 0.14 });
  }
  // Cavity lining: dark, ribbed, so the core sits in a well.
  y.part(BONE.HULL, [0, 0, 0], ypr(0, 0), 8, (m) => {
    const n = 16;
    for (let k = 0; k < 6; k++) {
      const z0 = -9.2 + k * 2.6, r0 = CAVITY + 0.2 + (k % 2 ? 0.5 : 0);
      const P = circle([0, 0, z0], r0, n), Q = circle([0, 0, z0 + 2.6], r0, n);
      for (let i = 0; i < n; i++) m.quad(P[(i + 1) % n], P[i], Q[i], Q[(i + 1) % n], k % 2 ? STEEL : DARK);
    }
  }, { kind: 'frame' });
  // Spine: overlapping raked slabs, a serrated line in profile.
  for (let i = 0; i < 4; i++) {
    const z = 1 + i * 7, t = [12.6, 13.4, 12.6, 10.8][i], w = [3.4, 3.8, 3.2, 2.4][i];
    const top: V3[] = [[2 - w * 0.45, t + 3.4, z - 4.6], [2 + w * 0.45, t + 3.4, z - 4.6], [2 + w, t + 0.4, z + 5], [2 - w, t + 0.4, z + 5]];
    const low: V3[] = [[2 - w, t - 0.8, z - 2.4], [2 + w, t - 0.8, z - 2.4], [2 + w, t - 0.8, z + 5], [2 - w, t - 0.8, z + 5]];
    y.part(BONE.HULL, [0, 0, 0], ypr(0, 0), 5, (m) => m.loft([low, top], i % 2 ? RUSTY : PALE), { mod: 'spine', lock: 105.75, from: [0, 1, 0.3] });
  }
  // Sponsons that carry the inner guns.
  for (const g of [1, 2]) {
    const s = Math.sign(GUNS[g][0]);
    const at = GUNS[g];
    const P = [section(-8, 2.8, 2.4, -2.4), section(4, 4, 3.4, -3.4)].map((q) => q.map((p) => add(p, [at[0] - s * 3, at[1] + 0.6, 0]) as V3));
    y.skin(BONE.HULL, P, 0.8, (_, i) => (i % 2 ? DEEP : PALE), { bevel: 0.3 });
    y.frame(BONE.HULL, P, 0.7);
  }
}
const mul3 = (d: V3, r: number, z: number): V3 => [d[0] * r, d[1] * r, z];

// ---- Engines ------------------------------------------------------------------------------------------
export const ENGINES: readonly (readonly [V3, number])[] = [
  [[-11, 4.6, 30], 3.8], [[-12.4, -4.4, 28], 3.3], [[-5, -10, 27], 2.6],
  [[10.6, 4, 30], 4.4], [[11.4, -6, 28], 3.4], [[1.6, 11.6, 28], 2.6],
];
function engines(y: Yard): void {
  y.module = { mod: 'engine', lock: 105.125, from: [0, 0, 1] };
  ENGINES.forEach(([c, r], k) => {
    const cowl = [[-13, r * 0.7], [-8, r * 1.16], [1.6, r * 1.16], [4.4, r]].map(([z, q]) => circle([c[0], c[1], c[2] + z], q, 8, ypr(0, 0), Math.PI / 8));
    y.skin(BONE.HULL, cowl, 0.7, (q, i) => (q === 1 ? PALE : q === 2 ? RUSTY : DEEP), { bevel: 0.3, gap: 0.1 });
    y.part(BONE.HULL, c, ypr(0, 0), r, (m) => {
      const n = 12;
      const O = circle([0, 0, 4.4], r * 0.95, n), I = circle([0, 0, 1.2], r * 0.72, n);
      for (let i = 0; i < n; i++) m.quad(O[i], O[(i + 1) % n], I[(i + 1) % n], I[i], { ramp: RAMP.COLD, mat: MAT.ENGINE, emit: 0.35, albedo: 0.4 });
      for (let i = 0; i < n; i++) m.tri([0, 0, 0.6], I[i], I[(i + 1) % n], { ramp: RAMP.COLD, mat: MAT.ENGINE, emit: 1.5, albedo: 1 }, [[0.5, 0.5], [1, 0], [1, 1]]);
      tubeZ(m, [[-7, r * 0.7], [0.4, r * 0.95]], 8, DARK);
    }, { k });
  });
}

// ---- Wings ---------------------------------------------------------------------------------------------
/** A wing root to elbow: a thick, faceted slab. */
function arm(y: Yard, bone: number, elbow: V3, s: number, tone: readonly Attr[]): void {
  const at = (k: number, lead: number, trail: number, th: number): V3[] => {
    const c = mul(elbow, k);
    const p = (x: number, z: number, h: number): V3 => [c[0] + x, c[1] + h, c[2] + z];
    return [p(0, -lead, 0), p(0, -lead * 0.35, th), p(0, trail * 0.6, th * 0.8), p(0, trail, 0), p(0, trail * 0.5, -th * 0.7), p(0, -lead * 0.45, -th * 0.8)];
  };
  const rings = [at(-0.12, 12, 13, 5.2), at(0.3, 11.5, 11.5, 4.4), at(0.7, 11.5, 9, 3.4), at(1.02, 11.5, 6.5, 2.8)];
  y.frame(bone, rings, 0.8);
  y.skin(bone, rings, 0.9, (r, i) => (i === 0 || i === 5 ? tone[0] : i === 1 || i === 2 ? tone[r === 1 ? 2 : 1] : DEEP), { bevel: 0.45 });
  // A strip of warning lamps along the leading edge.
  for (let k = 0; k < 5; k++) {
    const q = 0.2 + k * 0.17;
    const c = add(mul(elbow, q), [0, 0.4, -12 + 0.4 * q]);
    y.part(bone, c, ypr(0, 0), 0.6, (m) => m.box([0, 0, 0], [0.55, 0.28, 0.6], { ramp: RAMP.SODIUM, mat: MAT.LAMP, emit: 1.3, albedo: 1 }), { k, side: s });
  }
}
/** Claw plates: the back of the blade is armor, the cutting edge bright steel. */
function claw(y: Yard, bone: number, rings: readonly (readonly V3[])[], tone: Attr): void {
  y.frame(bone, rings, 0.5);
  y.skin(bone, rings, 0.6, (r, i) => (i === 0 || i === 5 ? { ...STEEL, albedo: 0.85 } : i === 2 || i === 3 ? tone : DEEP), { bevel: 0.32, gap: 0.12 });
}
function wingL(y: Yard): void {
  y.module = { mod: 'armL', lock: 105.25, from: [-1, 0.25, 0.1] };
  arm(y, BONE.WING_L, ELBOW_L, -1, [RUSTY, PALE, WARN]);
  // One massive claw: out, forward, down, and back in.
  y.module = { mod: 'clawL', lock: 106.625, from: [-0.7, -0.4, -0.6] };
  claw(y, BONE.CLAW_L, sweep(
    [[1, 1.5, 7], [-3.2, -0.6, -2], [-6.4, -6.2, -13], [-5.4, -14, -25], [-0.8, -21, -36], [5.5, -25.5, -46]],
    [6.4, 8.4, 8, 6.4, 4, 0.4], [6, 6.4, 5.8, 4.4, 2.6, 0.3], [0.8, 0.1, -0.4],
  ), RUSTY);
  // Elbow spike, straight up and forward.
  y.module = { mod: 'spikeL', lock: 105.5, from: [-0.6, 1, 0] };
  claw(y, BONE.WING_L, sweep(
    [add(ELBOW_L, [1.5, 0, 5]), add(ELBOW_L, [-2.5, 7, 3]), add(ELBOW_L, [-5, 15, -4])], [5.4, 3.8, 0.35], [4.4, 3, 0.3], [0.3, 0, -1],
  ), DEEP);
}
function wingR(y: Yard): void {
  y.module = { mod: 'armR', lock: 105.375, from: [1, 0.25, 0.1] };
  arm(y, BONE.WING_R, ELBOW_R, 1, [RUSTY, PALE, PALE]);
  // Two thinner claws: one high and forward, one hooked down.
  y.module = { mod: 'clawR', lock: 106.75, from: [0.7, 0.4, -0.6] };
  claw(y, BONE.CLAW_R, sweep(
    [[-1, 1, 6], [4, 3.2, -4], [7.4, 4.4, -17], [6.4, 1.4, -31], [1.6, -4.4, -45]],
    [5.4, 6.4, 5.6, 3.8, 0.35], [5.2, 5.2, 4.2, 2.8, 0.3], [-0.5, -0.8, -0.1],
  ), RUSTY);
  y.module = { mod: 'spurR', lock: 106.875, from: [0.7, -0.6, -0.4] };
  claw(y, BONE.SPUR_R, sweep(
    [[-1, -1, 4], [3, -7, -3], [2.6, -16, -12], [-3.4, -23.5, -21], [-10, -27, -30]],
    [5, 5.8, 5, 3.2, 0.35], [4.6, 4.8, 3.8, 2.4, 0.3], [-0.9, 0.3, -0.2],
  ), PALE);
}

// ---- Guns ------------------------------------------------------------------------------------------------
function guns(y: Yard): void {
  GUNS.forEach((_, g) => {
    y.module = { mod: 'gun', lock: 105.5, from: [Math.sign(GUNS[g][0]) * 0.8, -0.5, -0.4] };
    const H = BONE.GUN + g * 2, B = H + 1;
    const big = g === 0 || g === 3 ? 1 : 1.08;
    // Housing: an armored drum with a hazard collar, open at the front.
    const drum = [[7.5, 1.5], [4.5, 2.9], [-2, 3.1], [-5, 2.7]].map(([z, r]) => circle([0, 0, -z * -1], r * big, 8, ypr(0, 0), Math.PI / 8));
    y.skin(H, drum, 0.6, (r, i) => (r === 2 ? WARN : i % 3 === 0 ? RUSTY : PALE), { bevel: 0.28, gap: 0.1 });
    y.part(H, [0, 0, 0], ypr(0, 0), 3, (m) => tubeZ(m, [[7.6, 1.4], [5, 2.5], [-4.6, 2.4]], 8, DARK));
    // Six barrels around a spindle, clamped twice.
    y.part(B, [0, 0, 0], ypr(0, 0), 6, (m) => {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        const c: V3 = [Math.cos(a) * 1.45 * big, Math.sin(a) * 1.45 * big, 0];
        const P = [-3, -13.6, -13.6, -GUN_LENGTH].map((z, q) => circle([c[0], c[1], z], (q < 2 ? 0.5 : 0.68) * big, 6));
        m.loft(P, STEEL);
        const f = circle([c[0], c[1], -GUN_LENGTH - 0.02], 0.4 * big, 6);
        for (let i = 1; i < 5; i++) m.tri(f[0], f[i + 1], f[i], { ramp: RAMP.SODIUM, mat: MAT.TUBE, emit: 0.9, albedo: 1 });
      }
      for (const [z, r, h] of [[-7.5, 2.25, 0.6], [-12.2, 2.3, 0.7]]) {
        const P = [z + h, z - h].map((q) => circle([0, 0, q], r * big, 12));
        m.loft(P, { ...PALE, mat: MAT.STEEL, albedo: 0.75 });
      }
      m.loft([circle([0, 0, -3], 0.8, 6), circle([0, 0, -13], 0.7, 6)], DARK);
    });
  });
  // Pylons under the wings for the outer guns.
  for (const g of [0, 3]) {
    const s = Math.sign(GUNS[g][0]);
    const base = s < 0 ? SHOULDER_L : SHOULDER_R;
    const p = sub(GUNS[g], base);
    y.module = { mod: 'gun', lock: 105.5, from: [0, -1, -0.2] };
    const R = [[-3, 6], [-4.5, 7]].map(([a, b], k) => [[-1.3, -4 + a], [1.3, -4 + a], [1.3, b], [-1.3, b]].map(([x, z]) => [p[0] + x * (1 + k * 0.4), p[1] + 1.5 + k * 5.4, p[2] + z] as V3));
    y.part(s < 0 ? BONE.WING_L : BONE.WING_R, [0, 0, 0], ypr(0, 0), 4, (m) => m.loft([...R].reverse(), DEEP));
  }
}

// ---- Dorsal blade, left -----------------------------------------------------------------------------------
function fin(y: Yard): void {
  y.module = { mod: 'fin', lock: 105.75, from: [-0.3, 1, 0.2] };
  const R = sweep(
    [[0.5, -1, 1], [-1.6, 6, 0], [-3.8, 13, -4.5], [-5.4, 19.5, -11], [-6.2, 24.5, -19]],
    [12, 10.4, 8, 5, 0.45], [6.2, 5.4, 4.2, 2.6, 0.3], [0, -0.2, -1],
  );
  y.frame(BONE.FIN, R, 0.5);
  y.skin(BONE.FIN, R, 0.7, (r, i) => (i === 0 || i === 5 ? { ...STEEL, albedo: 0.8 } : r === 1 ? WARN : i < 3 ? PALE : RUSTY), { bevel: 0.36, gap: 0.14 });
}

// ---- Missile racks -----------------------------------------------------------------------------------------
/** The rack's mouth: gills hinge on their inner edge. Frame has forward out of the face. */
export const RACKS: readonly { bone: number; at: V3; basis: Basis; w: number; h: number; gills: number }[] = [
  { bone: BONE.POD, at: [1.4, 0.4, -12], basis: lookAt([0, 0, 0], norm([0.3, 0.16, -0.94])), w: 14, h: 7.6, gills: GILLS },
  { bone: BONE.HULL, at: [-15.6, 7.8, -8], basis: lookAt([0, 0, 0], norm([-0.4, 0.2, -0.89])), w: 7, h: 5, gills: 3 },
];
function pod(y: Yard): void {
  RACKS.forEach((k, n) => {
    y.module = { mod: n ? 'rackL' : 'pod', lock: n ? 105.625 : 106, from: [n ? -0.6 : 0.7, 1, 0.2] };
    const { basis: b, w, h } = k;
    const P = (x: number, v: number, z: number): V3 => add(k.at, add(mul(b.r, x), add(mul(b.u, v), mul(b.f, z))));
    const rect = (z: number, s: number, dy: number): V3[] => {
      const a = (w / 2) * s, c = (h / 2) * s, q = Math.min(a, c) * 0.42;
      return [[-a + q, c], [a - q, c], [a, c - q], [a, -c + q], [a - q, -c], [-a + q, -c], [-a, -c + q], [-a, c - q]].map(([x, v]) => P(x, v + dy, z));
    };
    const long = n ? 12 : 23;
    const rings = [rect(0.4, 1.22, 0), rect(-long * 0.3, 1.3, -0.2), rect(-long * 0.72, 1.1, -0.9), rect(-long, 0.62, -1.6)];
    y.skin(k.bone, rings, 1, (r, i) => (r === 0 ? WARN : i === 0 ? PALE : i % 2 ? RUSTY : i === 4 ? DEEP : PALE), { bevel: 0.45 });
    y.frame(k.bone, [rect(-3.4, 1.15, 0), ...rings.slice(1)], 0.9);
    // Rim, back wall and tubes.
    const cols = k.gills, rows = n ? 2 : 3;
    const iw = w * 0.94, ih = h * 0.94;
    y.part(k.bone, k.at, b, w / 2, (m) => {
      const I = (x: number, v: number, z: number): V3 => [x, v, z];
      m.quad(I(-iw / 2, -ih / 2, -3), I(iw / 2, -ih / 2, -3), I(iw / 2, ih / 2, -3), I(-iw / 2, ih / 2, -3), { ramp: RAMP.VEIN_A, mat: MAT.TUBE, emit: 0.35, albedo: 0.4 });
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const x = ((c + 0.5) / cols - 0.5) * iw, v = ((r + 0.5) / rows - 0.5) * ih;
          const q = Math.min(iw / cols, ih / rows) * 0.42;
          m.loft([circle([x, v, -3.4], q, 8), circle([x, v, -0.9], q, 8)], STEEL, false, false);
          const F = circle([x, v, -1.1], q * 0.8, 8);
          for (let i = 1; i < 7; i++) m.tri(F[0], F[i], F[i + 1], { ramp: RAMP.SODIUM, mat: MAT.TUBE, emit: 1.1, albedo: 1 });
        }
      }
    }, { kind: 'frame', k: n });
    for (let c = 0; c < cols; c++) {
      const g = iw / cols;
      const x = ((c + 0.5) / cols - 0.5) * iw;
      const lean = h * 0.1; // slanted like a shark's
      const q: V3[] = [P(x - g * 0.5 + lean, h / 2, 0.5), P(x + g * 0.62 + lean, h / 2, 0.2), P(x + g * 0.62 - lean, -h / 2, 0.2), P(x - g * 0.5 - lean, -h / 2, 0.5)];
      const id = y.armor(k.bone, q, 0.5, P(x, 0, -5), c % 2 ? PALE : { ...RUSTY, albedo: 0.7 }, { bevel: 0.26, gap: 0.08, kind: 'gill', k: c + n * 16 });
      const pl = y.plates[id];
      pl.hinge = sub(P(x - g * 0.5, 0, 0.3), pl.pos);
      pl.axis = b.u;
    }
  });
  // The neck that holds the pod.
  y.module = { mod: 'neck', lock: 105.75, from: [0.4, 1, 0.2] };
  y.part(BONE.HULL, [12, 11, 4], ypr(0, 0), 4, (m) => m.loft([section(-8, 5, 3, -3), section(9, 5, 3, -3)], DEEP), { kind: 'frame' });
}

// ---- Targeting lens ------------------------------------------------------------------------------------------
function lens(y: Yard): void {
  y.module = { mod: 'lens', lock: 106.25, from: [0, 0.6, -1] };
  // Fixed collar on the hull, with a visor that overhangs the lens.
  const c = LENS_AT;
  const col = [[7, 4.4], [2.6, 4.9], [-1.4, 4.3]].map(([z, r]) => circle([c[0], c[1], c[2] + z], r, 8, ypr(0, 0), Math.PI / 8));
  y.skin(BONE.HULL, col, 0.8, (r, i) => (r === 0 ? (i % 2 ? DEEP : PALE) : i % 2 ? PALE : RUSTY), { bevel: 0.36, gap: 0.12 });
  y.part(BONE.HULL, c, ypr(0, 0), 4, (m) => tubeZ(m, [[7, 3.8], [0, 3.7]], 12, DARK), { kind: 'frame' });
  // A hood that starts as an overhang and runs back into the hull.
  const hood = [[-5.6, 3.4, 2.9, 4.1], [1, 5.2, 3.4, 5.6], [9, 5, 2.4, 5.2], [18, 3, 1, 3.4]].map(([z, w, lo, hi]) =>
    [[-w * 0.6, hi, z], [w * 0.6, hi, z], [w, lo, z], [w * 0.8, lo - (z < 0 ? 0.5 : 3), z], [-w * 0.8, lo - (z < 0 ? 0.5 : 3), z], [-w, lo, z]].map((p) => add(p as unknown as V3, c)));
  y.module = { mod: 'hood', lock: 106.25, from: [0, 1, 0] };
  y.frame(BONE.HULL, hood, 0.5);
  y.skin(BONE.HULL, hood, 0.7, (r, i) => (i === 0 ? PALE : i === 1 || i === 5 ? RUSTY : DEEP), { bevel: 0.32, gap: 0.12 });
  y.module = { mod: 'eye', lock: 106.25, from: [0, 0.6, -1] };
  // The eye: a ball whose lens looks along -z of its bone.
  y.part(BONE.LENS, [0, 0, 0], ypr(0, 0), LENS_R, (m) => {
    const n = 20;
    const prof = [[-2.7, 1.0], [-2.3, 1.9], [-1.3, 2.75], [0, LENS_R]] as const;
    const R = prof.map(([z, r]) => circle([0, 0, z], r, n));
    const at: Attr = { ramp: RAMP.VEIN_C, mat: MAT.LENS, emit: 1.1, albedo: 1 };
    const uv = (p: V3): [number, number] => [p[0] / LENS_R, p[1] / LENS_R];
    for (let k = 0; k + 1 < R.length; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.tri(R[k][j], R[k][i], R[k + 1][i], at, [uv(R[k][j]), uv(R[k][i]), uv(R[k + 1][i])]);
      m.tri(R[k][j], R[k + 1][i], R[k + 1][j], at, [uv(R[k][j]), uv(R[k + 1][i]), uv(R[k + 1][j])]);
    }
    for (let i = 0; i < n; i++) m.tri([0, 0, -2.85], R[0][i], R[0][(i + 1) % n], at, [[0, 0], uv(R[0][i]), uv(R[0][(i + 1) % n])]);
  });
  // Two armored shutters in front of it.
  for (const [bone, s] of [[BONE.LID_T, 1], [BONE.LID_B, -1]] as const) {
    y.part(bone, [0, 0, 0], ypr(0, 0), 3, (m) => {
      // A quarter of a shell around the ball. It rolls straight back into the collar.
      const n = 8, rows = 4;
      const at = (i: number, k: number, r: number): V3 => {
        const az = ((i / n) * 2 - 1) * 1.5, el = (k / rows) * 1.42;
        return [Math.sin(az) * Math.cos(el) * r, s * Math.sin(el) * r, -Math.cos(az) * Math.cos(el) * r];
      };
      const face = (P: V3, Q: V3, R: V3, S: V3, a: Attr) => (s > 0 ? m.quad(P, Q, R, S, a) : m.quad(S, R, Q, P, a));
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < rows; k++) face(at(i, k, 3.5), at(i, k + 1, 3.5), at(i + 1, k + 1, 3.5), at(i + 1, k, 3.5), { ...PALE, mat: MAT.STEEL, albedo: k === 0 ? 0.7 : (i + k) % 2 ? 0.46 : 0.4 });
        face(at(i, 0, 3.12), at(i, 0, 3.5), at(i + 1, 0, 3.5), at(i + 1, 0, 3.12), { ...PALE, mat: MAT.STEEL, albedo: 0.85 });
      }
    });
  }
}

// ---- Prow and plasma cannon ----------------------------------------------------------------------------------
function prow(y: Yard): void {
  y.module = { mod: 'prow', lock: 106.5, from: [0, -0.7, -0.7] };
  const o = (q: readonly V3[]): V3[] => q.map((p) => sub(p, PROW_AT));
  const box = (z: number, w: number, t: number, b: number): V3[] => o([
    [-w * 0.7, t, z], [w * 0.7, t, z], [w, mix(t, b, 0.3), z], [w * 0.86, mix(t, b, 0.72), z], [w * 0.4, b, z], [-w * 0.4, b, z], [-w * 0.86, mix(t, b, 0.72), z], [-w, mix(t, b, 0.3), z],
  ]);
  const rings = [box(16, 9, -9, -14), box(4, 15.4, -8, -20), box(-8, 16, -7.4, -23), box(-19, 13.6, -8, -21)];
  y.frame(BONE.PROW, rings, 1.2);
  y.skin(BONE.PROW, rings, 1.2, (r, i) => (i === 0 ? DEEP : i === 1 || i === 7 ? PALE : i === 2 || i === 6 ? RUSTY : DEEP), { bevel: 0.55, gap: 0.18 });
  // Fork: two long rails beside the cannon, the left one longer.
  for (const [s, len] of [[-1, 46], [1, 41]] as const) {
    y.module = { mod: s < 0 ? 'tuskL' : 'tuskR', lock: 106.5, from: [s * 0.5, -0.4, -1] };
    const tip = -len;
    const f = [
      [-15, 9.8, -7.8, 5, 11.5], [-26, 11.4, -9.4, 4.4, 10.5], [-36, 10.6, -12.4, 3, 7.4], [tip, 7.4, -17.5, 0.25, 0.8],
    ].map(([z, x, t, w, h]) => o([[s * x - w * 0.5, t, z], [s * x + w * 0.5, t, z], [s * (x + w * 0.62), t - h * 0.5, z], [s * x + w * 0.4, t - h, z], [s * x - w * 0.4, t - h, z], [s * (x - w * 0.62), t - h * 0.5, z]].map(([a, b, c]) => [a, b, c] as V3)));
    const g = f.map((q) => (s > 0 ? q : [q[0], q[1], q[5], q[3], q[4], q[2]]));
    y.frame(BONE.PROW, g, 0.4);
    y.skin(BONE.PROW, g, 0.8, (r, i) => (r === 2 ? { ...STEEL, albedo: 0.8 } : i === 0 ? PALE : i % 3 === 2 ? DEEP : RUSTY), { bevel: 0.36, gap: 0.12 });
  }
  // Keel: a raked blade under it all.
  y.module = { mod: 'keel', lock: 106.5, from: [0, -1, 0] };
  const K = sweep([[0, -9, 8], [0, -14.5, -3], [0, -19, -17]], [9.5, 6, 0.4], [3.6, 2.6, 0.25], [0, -0.3, -1]);
  y.frame(BONE.PROW, K, 0.4);
  y.skin(BONE.PROW, K, 0.7, (r, i) => (i === 0 || i === 5 ? { ...STEEL, albedo: 0.8 } : r ? RUSTY : DEEP), { bevel: 0.36 });
  // The cannon: a barrel you could park our ship in, with six focusing petals and a glowing throat.
  y.module = { mod: 'cannon', lock: 106.5, from: [0, -0.7, -0.7] };
  const inner = 3.4;
  y.part(BONE.CANNON, [0, 0, 0], ypr(0, 0), 5, (m) => {
    const n = 12;
    const prof = [[12, 3.6], [3, 4.2], [2.4, 4.9], [0.6, 4.9], [0, 4.4]] as const;
    m.loft([...prof].map(([z, r]) => circle([0, 0, z], r, n, ypr(0, 0), Math.PI / n)).reverse(), { ...PALE, mat: MAT.STEEL, albedo: 0.7, gloss: 0.7 }, false, true);
    const O = circle([0, 0, 0], 4.4, n, ypr(0, 0), Math.PI / n), I = circle([0, 0, 0.4], inner, n, ypr(0, 0), Math.PI / n), D = circle([0, 0, 7], inner * 0.8, n, ypr(0, 0), Math.PI / n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.quad(O[j], O[i], I[i], I[j], { ...WARN, mat: MAT.STEEL, albedo: 0.8 });
      m.quad(I[j], I[i], D[i], D[j], { ramp: RAMP.VEIN_A, mat: MAT.TUBE, emit: 0.5, albedo: 0.4 });
      m.tri([0, 0, 7.4], D[j], D[i], { ramp: RAMP.VEIN_A, mat: MAT.TUBE, emit: 1.5, albedo: 1 });
    }
  });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + TAU / 12;
    const r: V3 = [Math.cos(a), Math.sin(a), 0], t: V3 = [-Math.sin(a), Math.cos(a), 0];
    const P = [[1.5, 5.3, 1.5], [-3.5, 5.6, 1.1], [-7.5, 4.6, 0.3]].map(([z, q, w]) => [
      add(add(mul(r, q), mul(t, -w)), [0, 0, z]), add(add(mul(r, q + 0.9), [0, 0, z]), mul(t, 0)), add(add(mul(r, q), mul(t, w)), [0, 0, z]), add(mul(r, q - 0.5), [0, 0, z]),
    ] as V3[]);
    y.part(BONE.CANNON, [0, 0, 0], ypr(0, 0), 4, (m) => m.loft([...P].reverse(), k % 2 ? { ...PALE, mat: MAT.STEEL } : { ...RUSTY, mat: MAT.STEEL }), { kind: 'petal', k, hinge: [r[0] * 5.4, r[1] * 5.4, 1.5], axis: t, mod: 'cannon' });
  }
}

// ---- Armor blades over the core ---------------------------------------------------------------------------------
/** Eight armored blades close over the core like an iris and fold outward like claws when it charges. */
function slats(y: Yard): void {
  y.module = { mod: 'slat', lock: 105, from: [0, 0, -1] };
  for (let i = 0; i < SLATS; i++) {
    const a = ((i + 0.5) / SLATS) * TAU;
    const r: V3 = [Math.cos(a), Math.sin(a), 0], t: V3 = [-Math.sin(a), Math.cos(a), 0];
    const R = CAVITY + 0.3, h = R * Math.tan(Math.PI / SLATS) * 0.93;
    const P = (q: number, v: number, z: number): V3 => add(add(mul(r, q), mul(t, v)), [0, 0, z]);
    // Each blade twists past its neighbor, so the gaps between them turn like a turbine.
    const id = y.armor(BONE.HULL, [P(R, -h, -10.6), P(R, h, -10.6), P(R * 0.42, h * 0.62, -13), P(0.9, 0.9, -14.6), P(R * 0.4, -h * 0.2, -13)], 0.8, [0, 0, 0], i % 2 ? { ...PALE, albedo: 0.75 } : { ...RUSTY, albedo: 0.7 }, { bevel: 0.36, gap: 0.16, kind: 'slat', k: i });
    y.plates[id].hinge = sub(P(R, 0, -10), y.plates[id].pos);
    y.plates[id].axis = t;
  }
}
