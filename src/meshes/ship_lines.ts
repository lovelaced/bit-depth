// The form of our ship: the few points that everything else hangs on, and the feature edges drawn from them.
// Ship space: nose along +z, y up, meters. No GPU code, so the map and the tests can use it in plain Node.
// The full model in ship.ts is built on the same points.
import type { V3 } from './mesh.ts';

/** Fuselage cross-sections, right half: [x, y] of keel, chine (low, high), shoulder and deck edge. Nose first. */
export interface Station { z: number; keel: P2; low: P2; high: P2; shoulder: P2; deck: P2 }
type P2 = readonly [number, number];
const st = (z: number, keel: P2, low: P2, high: P2, shoulder: P2, deck: P2): Station => ({ z, keel, low, high, shoulder, deck });
export const HULL: readonly Station[] = [
  st(3.46, [0.025, -0.215], [0.055, -0.2], [0.055, -0.18], [0.035, -0.165], [0.018, -0.16]),
  st(2.45, [0.19, -0.36], [0.47, -0.22], [0.48, -0.15], [0.29, 0.00], [0.13, 0.035]),
  st(1.30, [0.34, -0.45], [0.84, -0.20], [0.86, -0.11], [0.50, 0.19], [0.27, 0.25]),
  st(0.10, [0.43, -0.48], [1.05, -0.18], [1.08, -0.07], [0.64, 0.32], [0.42, 0.38]),
  st(-0.50, [0.44, -0.48], [1.04, -0.17], [1.07, -0.05], [0.65, 0.35], [0.43, 0.42]),
  st(-0.92, [0.42, -0.46], [0.74, -0.17], [0.76, -0.04], [0.60, 0.33], [0.42, 0.40]),
  st(-2.30, [0.35, -0.35], [0.62, -0.13], [0.64, -0.02], [0.54, 0.24], [0.38, 0.30]),
  st(-2.58, [0.29, -0.26], [0.53, -0.10], [0.55, -0.02], [0.47, 0.20], [0.34, 0.24]),
];

/** Canopy corners, right side. The left is mirrored. */
export const CANOPY = {
  foot: [0.23, 0.262, 1.26],
  sillFront: [0.43, 0.375, 0.36],
  sillRear: [0.41, 0.42, -0.42],
  roofFront: [0.2, 0.80, 0.34],
  roofRear: [0.21, 0.82, -0.22],
  /** The spine behind it, down to the tail. */
  spine: [0.17, 0.72, -0.85],
  tail: [0.1, 0.44, -2.5],
} as const satisfies Record<string, V3>;

/** Wing: swept forward and down, guns at the tip. Leading and trailing edge at root and tip. */
export const WING = {
  root: [0.70, -0.08], tip: [2.16, -0.98],
  rootZ: [-0.72, -2.22], tipZ: [0.22, -0.92],
  thick: [0.2, 0.1],
  /** The painted band, as fractions of the span. */
  band: [0.62, 0.76],
} as const;
/** Point on the wing's middle plane: k along the span, c along the chord (0 leading edge). */
export const onWing = (side: number, k: number, c: number, lift = 0): V3 => {
  const { root, tip, rootZ, tipZ } = WING;
  const dx = tip[0] - root[0], dy = tip[1] - root[1], l = Math.hypot(dx, dy);
  const z0 = rootZ[0] + (tipZ[0] - rootZ[0]) * k, z1 = rootZ[1] + (tipZ[1] - rootZ[1]) * k;
  return [side * (root[0] + dx * k - (dy / l) * lift), root[1] + dy * k + (dx / l) * lift, z0 + (z1 - z0) * c];
};

/** Gun on each wing tip: axis position, then z of the breech, the housing's front and the muzzle. */
export const GUN = { x: 2.25, y: -1.03, breech: -1.3, front: 0.95, muzzle: 2.85, r: 0.125, barrel: 0.048 } as const;

/** Tail fin: out to a knee, then up and back in. [x, y, front z, rear z] */
export const FIN = {
  root: [0.68, 0.36, -1.28, -2.42], knee: [1.20, 0.93, -1.72, -2.74], tip: [1.02, 1.46, -2.22, -2.82],
} as const;

/** Engine cowl on the rear deck, right side: [z, x inner, x outer, y top, y bottom]. The last one is the exhaust slot. */
export const COWL = [
  [-0.62, 0.27, 0.64, 0.60, 0.40], [-1.05, 0.22, 0.70, 0.665, 0.34], [-1.9, 0.20, 0.71, 0.60, 0.26], [-2.72, 0.17, 0.69, 0.42, 0.17],
] as const;

/** Missiles under each wing: fraction of the span, drop below the wing, z of the nose. */
export const MISSILES = [[0.3, 0.2, 0.42], [0.52, 0.2, 0.72]] as const;

export interface ShipLine { pts: readonly V3[]; closed: boolean; /** Relative weight, 1 = main edge. */ width: number }

function lines(): ShipLine[] {
  const out: ShipLine[] = [];
  const m = (p: V3, s: number): V3 => [p[0] * s, p[1], p[2]];
  const at = (h: Station, k: 'keel' | 'low' | 'high' | 'shoulder' | 'deck', s: number): V3 => [h[k][0] * s, h[k][1], h.z];
  const C = CANOPY;
  const [nose, , mid, wide, cheek, waist] = HULL;
  const tail = HULL[HULL.length - 1];
  const add = (pts: readonly V3[], width: number, closed = false) => out.push({ pts, closed, width });
  const both = (f: (s: number) => readonly V3[], width: number, closed = false) => { for (const s of [-1, 1]) add(f(s), width, closed); };

  both((s) => HULL.map((h) => at(h, 'high', s)), 1); // chine: the planform
  both((s) => HULL.map((h) => at(h, 'keel', s)), 0.6);
  both((s) => [at(nose, 'deck', s), at(HULL[1], 'deck', s), m(C.foot, s)], 0.6);
  add([at(nose, 'high', -1), at(nose, 'deck', -1), at(nose, 'deck', 1), at(nose, 'high', 1), at(nose, 'keel', 1), at(nose, 'keel', -1)], 0.8, true);
  // Across the hull at the windshield, and the cheek that ends in the intake
  add([at(mid, 'keel', -1), at(mid, 'high', -1), at(mid, 'shoulder', -1), at(mid, 'shoulder', 1), at(mid, 'high', 1), at(mid, 'keel', 1)], 0.4);
  both((s) => [at(wide, 'keel', s), at(cheek, 'high', s), at(cheek, 'shoulder', s), at(waist, 'high', s)], 0.6);

  add([m(C.foot, -1), m(C.roofFront, -1), m(C.roofFront, 1), m(C.foot, 1)], 1, true); // windshield
  both((s) => [m(C.foot, s), m(C.sillFront, s), m(C.sillRear, s), m(C.roofRear, s), m(C.roofFront, s)], 0.9);
  both((s) => [m(C.sillFront, s), m(C.roofFront, s)], 0.6);
  both((s) => [m(C.roofRear, s), m(C.spine, s), m(C.tail, s)], 0.7);

  both((s) => [onWing(s, 0, 0), onWing(s, 1, 0), onWing(s, 1, 1), onWing(s, 0, 1)], 1, true);
  both((s) => [onWing(s, WING.band[0], 0), onWing(s, WING.band[0], 1), onWing(s, WING.band[1], 1), onWing(s, WING.band[1], 0)], 0.5);

  const G = GUN;
  both((s) => { // gun housing from the side and above, then the barrel
    const a = (r: number, z: number, y = 0): V3 => [s * (G.x + r), G.y + y, z];
    return [a(-G.r, G.breech), a(-G.r, G.front), a(G.r, G.front), a(G.r, G.breech)];
  }, 0.8, true);
  both((s) => [[s * G.x, G.y, G.front], [s * G.x, G.y, G.muzzle]], 1);
  both((s) => [0, 1, 2, 3, 4, 5].map((i): V3 => {
    const a = (i / 6) * Math.PI * 2;
    return [s * G.x + Math.cos(a) * G.r, G.y + Math.sin(a) * G.r, G.front];
  }), 0.6, true);

  const F = FIN;
  const fin = (p: readonly [number, number, number, number], s: number, rear: boolean): V3 => [s * p[0], p[1], p[rear ? 3 : 2]];
  both((s) => [fin(F.root, s, false), fin(F.knee, s, false), fin(F.tip, s, false), fin(F.tip, s, true), fin(F.knee, s, true), fin(F.root, s, true)], 1, true);
  both((s) => [fin(F.knee, s, false), fin(F.knee, s, true)], 0.7);

  both((s) => COWL.map((c): V3 => [s * (c[2] - 0.07), c[3], c[0]]), 0.7);
  const e = COWL[COWL.length - 1];
  both((s) => [[s * e[1], e[4], e[0]], [s * e[2], e[4], e[0]], [s * e[2], e[3], e[0]], [s * e[1], e[3], e[0]]], 0.9, true); // exhaust slots
  add([at(tail, 'keel', -1), at(tail, 'high', -1), at(tail, 'high', 1), at(tail, 'keel', 1)], 0.6, true);
  const [k, drop, z] = MISSILES[1];
  both((s) => { const p = onWing(s, k, 0, -drop); return [[p[0], p[1], z], [p[0], p[1], z - 1.3]]; }, 0.6);
  return out;
}

/** The hull's feature edges. They read as this ship from the front three-quarter, the side and above. */
export const SHIP_LINES: readonly ShipLine[] = lines();
