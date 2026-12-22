// The face that both the automap and the Palette Keeper wear.
// 2D curves in face units: x -1..1 across the cheeks, y -1.25 (chin) .. +1.25 (brow line of the crown).
// +x is the viewer's right. "Left pupil" in the story means the viewer's left eye, EYES[0].
// Everything is a polyline, so it can be mine corridors, sheet metal or a relief in rock.

export type P2 = readonly [number, number];
export type Curve = readonly P2[];

const mirror = (c: Curve): P2[] => c.map(([x, y]) => [-x, y] as P2);

/** Closed outline: a long, hard-edged mask. Cheekbones wide, chin cut square, brow notched. */
const RIGHT_EDGE: Curve = [
  [0.0, 1.02], [0.22, 1.18], [0.62, 1.12], [0.9, 0.82], [0.98, 0.34],
  [0.86, -0.1], [0.72, -0.56], [0.44, -1.04], [0.2, -1.22],
];
export const OUTLINE: Curve = [...RIGHT_EDGE, ...mirror(RIGHT_EDGE).reverse().slice(0, -1)];

export interface EyeSpec {
  center: P2;
  /** Half width and half height of the open eye. */
  half: P2;
  /** Radius of the iris and the pupil. */
  iris: number;
  pupil: number;
}
/** The viewer's left eye is larger. The asymmetry is what makes the face recognizable. */
export const EYES: readonly [EyeSpec, EyeSpec] = [
  { center: [-0.42, 0.3], half: [0.3, 0.2], iris: 0.17, pupil: 0.075 },
  { center: [0.44, 0.33], half: [0.25, 0.15], iris: 0.13, pupil: 0.055 },
];

/** Upper and lower lid of an eye. open 0 = asleep (both lids lie on one sagging arc), 1 = wide awake. */
export function lids(eye: 0 | 1, open: number, n = 9): { upper: P2[]; lower: P2[] } {
  const e = EYES[eye];
  const upper: P2[] = [];
  const lower: P2[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1;
    const arc = 1 - u * u;
    const x = e.center[0] + u * e.half[0];
    const sleep = e.center[1] - arc * e.half[1] * 0.55; // closed lids sag downward
    // The upper lid is flat and heavy, higher toward the nose: a stare, not surprise.
    const inner = eye === 0 ? u : -u;
    const up = e.center[1] + e.half[1] * (Math.min(1, arc * 1.5) - 0.28 * inner * arc);
    const lo = e.center[1] - e.half[1] * Math.min(1, arc * 1.15) * 0.8;
    upper.push([x, sleep + (up - sleep) * open]);
    lower.push([x, sleep + (lo - sleep) * open]);
  }
  return { upper, lower };
}

/** Brow ridges, outer end first. They drop and tilt inward when the face wakes. */
export const BROWS: readonly [Curve, Curve] = [
  [[-0.86, 0.5], [-0.62, 0.68], [-0.3, 0.64], [-0.1, 0.5]],
  [[0.84, 0.56], [0.62, 0.72], [0.32, 0.66], [0.1, 0.5]],
];

/** One line from the left brow down the bridge and around the nose, like a single corridor. */
export const NOSE: Curve = [
  [-0.1, 0.5], [-0.07, 0.2], [-0.12, -0.12], [-0.22, -0.3], [-0.1, -0.38], [0.04, -0.34], [0.18, -0.3],
];

/** Mouth. open 0 = shut line, 1 = roar. Both polylines share their end points. */
export function mouth(open: number): { upper: P2[]; lower: P2[] } {
  const xs = [-0.46, -0.28, -0.1, 0.1, 0.3, 0.42];
  const base = [-0.66, -0.62, -0.645, -0.645, -0.61, -0.63];
  const up = [0, 0.1, 0.13, 0.13, 0.09, 0];
  const dn = [0, -0.2, -0.3, -0.31, -0.22, 0];
  return {
    upper: xs.map((x, i) => [x, base[i] + up[i] * open] as P2),
    lower: xs.map((x, i) => [x, base[i] + dn[i] * open] as P2),
  };
}

/** Lines that run down each cheek. On the Keeper these are the seams between plates. */
export const CHEEKS: readonly [Curve, Curve] = [
  [[-0.8, 0.12], [-0.56, -0.2], [-0.5, -0.5], [-0.34, -0.9]],
  [[0.8, 0.14], [0.58, -0.18], [0.5, -0.48], [0.34, -0.9]],
];

/** Crown spokes: seven doors fanned behind the head. angle in degrees from straight up, length in face units. */
export const CROWN: readonly { angle: number; length: number; width: number }[] = [
  { angle: -78, length: 0.62, width: 0.34 },
  { angle: -52, length: 0.86, width: 0.36 },
  { angle: -26, length: 1.02, width: 0.36 },
  { angle: 0, length: 1.2, width: 0.4 },
  { angle: 26, length: 0.98, width: 0.36 },
  { angle: 52, length: 0.74, width: 0.36 },
  { angle: 78, length: 0.5, width: 0.32 },
];
