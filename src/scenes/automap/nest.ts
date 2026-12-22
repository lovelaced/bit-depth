// The fall through our own ship: ship inside screen inside ship.
//
// Every ship carries a map screen in its cockpit, and behind the glass of that screen floats the next ship,
// smaller by SHRINK. All of them hang on one line that runs through the canopy and square into the glass.
// The camera slides down that line toward the point where all the screens meet, so one number describes the
// whole fall: the logarithm of the distance to that point. Falling through a screen changes nothing but the
// name of the ship we measure from.
import { add, cross, dot, lookAt, mix, mul, mulB, norm, smooth, smoother, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { COCKPIT_GLASS } from '../../meshes/cockpit_model.ts';
import { SHIP } from '../../meshes/ship.ts';
import { MARKERS } from '../../score/markers.ts';

const rad = (d: number): number => (d * Math.PI) / 180;
export const NEST_FOV = rad(80);

/** Size of the next ship against this one, and how far behind the glass it hangs. */
export const SHRINK = 0.05;
const BEHIND = 8.2 * SHRINK;

const EYE = SHIP.eye;
/** The screen in ship space. */
export const GLASS = { center: add(EYE, COCKPIT_GLASS.center), basis: COCKPIT_GLASS.basis, halfW: COCKPIT_GLASS.halfW, halfH: COCKPIT_GLASS.halfH };
const AXIS = GLASS.basis.f;
/** Distance from a glass to the point where all the screens meet, in meters of that ship. */
export const DEEP = BEHIND / (1 - SHRINK);
const MEET = add(GLASS.center, mul(AXIS, DEEP));
/** Where a turning ship has its axle. */
const AXLE: V3 = [0, 0, 0.3];

const at = (kind: string): number[] => MARKERS.filter((m) => m.kind === kind).map((m) => m.bar);
export const POWER = at('eyes')[0];
export const DIVE = at('dive')[0];
/** The hits: 94, 94.5, 94.75, 95, 95.125 and 95.25. */
export const HITS: readonly number[] = at('nest');
/**
 * Bars at which we pass a screen. Some give way by a frame against the hit, because a fall that keeps
 * getting faster cannot take the same time twice.
 */
export const PASS: readonly number[] = HITS.map((b, i) => b + [0, 0, 0.01, -0.012, 0.004, 0][i]);
/** Ships in the fall. The screen of the last one shows the reactor. */
export const SHIPS = PASS.length;
export const LAND = 96;
const LAST = PASS[SHIPS - 1];

// ---- How far to go ----------------------------------------------------------------------------------
const STEP = Math.log(1 / SHRINK);
/** [bar, log of the distance to the meeting point in meters of the first ship]. */
const KEYS: readonly (readonly [number, number])[] = [
  [90, Math.log(12)], [91.4, Math.log(10.3)], [92.2, Math.log(10)], [93, Math.log(9.5)], [93.6, Math.log(1.85)],
  ...PASS.map((b, i): [number, number] => [b, Math.log(DEEP) - i * STEP]),
  [LAST + 0.06, Math.log(DEEP) - (SHIPS - 1) * STEP - 1.05], [LAST + 0.2, Math.log(DEEP) - (SHIPS - 1) * STEP - 2.4],
  [LAST + 0.45, Math.log(DEEP) - (SHIPS - 1) * STEP - 3.7], [LAND, Math.log(DEEP) - (SHIPS - 1) * STEP - 5],
];
const SLOPES = KEYS.map((_, j) => {
  if (j === 0 || j === KEYS.length - 1) return 0;
  const h0 = KEYS[j][0] - KEYS[j - 1][0], h1 = KEYS[j + 1][0] - KEYS[j][0];
  const d0 = (KEYS[j][1] - KEYS[j - 1][1]) / h0, d1 = (KEYS[j + 1][1] - KEYS[j][1]) / h1;
  if (d0 * d1 <= 0) return 0;
  const w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
  return (w0 + w1) / (w0 / d0 + w1 / d1);
});
/** Log distance to the meeting point, in meters of the first ship. */
export function depth(bar: number): number {
  if (bar <= KEYS[0][0]) return KEYS[0][1];
  const k = KEYS;
  if (bar >= k[k.length - 1][0]) return k[k.length - 1][1];
  let i = 0;
  while (bar >= k[i + 1][0]) i++;
  const h = k[i + 1][0] - k[i][0];
  const t = (bar - k[i][0]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * SLOPES[i] + (-2 * t3 + 3 * t2) * k[i + 1][1] + (t3 - t2) * h * SLOPES[i + 1];
}
/** Distance to the meeting point in meters of ship k. */
export const reach = (bar: number, k: number): number => Math.exp(depth(bar) + k * STEP);
/** The ship we are at: 0 up to the first pass, SHIPS once we are through the last screen. */
export const levelAt = (bar: number): number => {
  let k = 0;
  while (k < SHIPS && bar >= PASS[k]) k++;
  return k;
};

// ---- The camera -------------------------------------------------------------------------------------
export interface Pose { pos: V3; basis: Basis }
/** One full turn around the line of the fall. It ends upright, when the chamber opens. */
const spin = (bar: number): number => Math.PI * 2 * smoother(PASS[0] - 0.15, LAST + 0.42, bar);

/** A long lens for the ship, a wide one for the fall. It opens while we swing around. */
export const heroFov = (bar: number): number => mix(rad(47), NEST_FOV, smoother(DIVE + 0.05, 93.7, bar));

/** Where the whole mine fits the frame best, from the center of the mine: found by trying all angles. */
export const OVER_FAR = 820;
export function overview(bar: number): Pose {
  const basis = ypr(-1.6 + 0.2 * (bar - 90.1), 0.6, -0.15);
  return { pos: xform(basis, [-492, -22, -OVER_FAR]), basis };
}

const around = (az: number, el: number): V3 => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];

/** The camera around the first ship, in its space, bars 90 to 94. Azimuth 0 looks at its nose. */
export function heroPose(bar: number): Pose {
  const swing = smoother(DIVE, 93.62, bar);
  const drift = bar - 91.4;
  const az = mix(rad(41 - 8 * drift), Math.PI, swing);
  const el = mix(rad(17 - 3 * drift), -Math.asin(AXIS[1]), swing) + rad(12) * Math.sin(Math.PI * swing);
  // It banks toward us as it powers up. In the swing we lean into the turn.
  const bank = rad(mix(16, -13, smoother(91.75, 93.15, bar)));
  const roll = bank * (1 - smoother(DIVE, 93.5, bar)) + rad(24) * Math.sin(Math.PI * swing) ** 2;
  const k = smoother(DIVE - 0.05, 93.5, bar);
  const focus: V3 = [mix(0.05, MEET[0], k), mix(mix(-0.3, 0.08, smoother(92.5, 93.1, bar)), MEET[1], k), mix(0.35, MEET[2], k)];
  const pos = add(focus, mul(around(az, el), Math.exp(depth(bar))));
  return { pos, basis: mulB(lookAt(pos, focus), ypr(0, 0, roll + spin(bar))) };
}

/** The camera on the line of the fall, `r` meters from the meeting point, in the space of any ship. */
const onLine = (bar: number, r: number): Pose => ({ pos: sub(MEET, mul(AXIS, r)), basis: mulB(GLASS.basis, ypr(0, 0, spin(bar))) });

/**
 * The camera in the reactor chamber, given the pilot's seat there: behind it by what is left of the fall.
 * `far` is the distance in chamber meters.
 */
export const CHAMBER_SCALE = DEEP / 5;
export function chamberPose(bar: number, seat: Pose): Pose & { far: number } {
  const far = (reach(bar, SHIPS - 1) / CHAMBER_SCALE) * (1 - smooth(95.6, LAND, bar));
  return { pos: sub(seat.pos, mul(seat.basis.f, far)), basis: bar >= LAST + 0.42 ? seat.basis : mulB(seat.basis, ypr(0, 0, spin(bar))), far };
}

// ---- Transforms: 3 rows of 4 ------------------------------------------------------------------------
export type Mat = Float64Array;
export const compose = (a: Mat, b: Mat): Mat => {
  const o = new Float64Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  }
  return o;
};
export const apply = (m: Mat, p: V3): V3 => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];
const turnOnly = (m: Mat, v: V3): V3 => norm([
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2],
]);
/** Space of a camera to view space, `scale` view units per meter. */
export function viewFrom(p: Pose, scale: number): Mat {
  const o = new Float64Array(12);
  [p.basis.r, p.basis.u, p.basis.f].forEach((a, r) => {
    for (let c = 0; c < 3; c++) o[r * 4 + c] = a[c] * scale;
    o[r * 4 + 3] = -dot(a, p.pos) * scale;
  });
  return o;
}
/** Placement of something: out = pos + basis * scale * in. */
export function placed(pos: V3, basis: Basis, scale: number): Mat {
  const o = new Float64Array(12);
  for (let r = 0; r < 3; r++) {
    o[r * 4] = basis.r[r] * scale;
    o[r * 4 + 1] = basis.u[r] * scale;
    o[r * 4 + 2] = basis.f[r] * scale;
    o[r * 4 + 3] = pos[r];
  }
  return o;
}
/** Inverse of a transform made of a turn, one scale and a move. */
export function inverse(m: Mat): Mat {
  const s2 = m[0] * m[0] + m[4] * m[4] + m[8] * m[8];
  const o = new Float64Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) o[r * 4 + c] = m[c * 4 + r] / s2;
    o[r * 4 + 3] = -(m[r] * m[3] + m[4 + r] * m[7] + m[8 + r] * m[11]) / s2;
  }
  return o;
}

/** How far ship k + 1 has still to turn on the screen of ship k before we are lined up with it. */
function turn(k: number, bar: number): number {
  const len = (PASS[k + 1] ?? LAND) - PASS[k];
  const y = (PASS[k] + 0.46 * len - bar) / len;
  return y <= 0 ? 0 : (k % 2 ? -1 : 1) * 5.6 * (y * y) / (y + 0.4);
}
/** Ship k + 1 in the space of ship k. */
function child(k: number, bar: number): Mat {
  const a = turn(k, bar);
  const b = ypr(a, 0);
  const o = sub(AXLE, xform(b, AXLE)); // turn around the axle
  const c = sub(add(GLASS.center, mul(AXIS, BEHIND)), mul(GLASS.center, SHRINK)); // its glass sits on our line
  return placed(add(c, mul(o, SHRINK)), b, SHRINK);
}

/** Five half-spaces in view space, [normal, offset]: the four sides of the view through a glass, and behind it. */
export type Window = Float32Array;
export const OPEN: Window = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
export const NOWHERE: Window = Float32Array.from([0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1]);
/** The view through ship k's screen, or null if we look at the back of it. */
function windowOf(m: Mat): Window | null {
  const { center, basis, halfW, halfH } = GLASS;
  const q = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => apply(m, add(center, add(mul(basis.r, x * halfW), mul(basis.u, y * halfH)))));
  const n = turnOnly(m, basis.f);
  const d = dot(n, q[0]);
  if (d <= 0) return null;
  const o = new Float32Array(20);
  const mid = apply(m, center);
  for (let i = 0; i < 4; i++) {
    let e = norm(cross(q[i], q[(i + 1) & 3]));
    if (dot(e, mid) < 0) e = mul(e, -1);
    o.set([...e, 0], i * 4);
  }
  // A hair behind the pane, so the frame around it is never cut.
  o.set([...n, -d], 16);
  return o;
}

export interface Level {
  k: number;
  /** Ship space to view space. The meeting point is always 10 view units away. */
  m: Mat;
  /** Distance of the camera from the meeting point, in meters of this ship. */
  reach: number;
  /** Only what is seen through these screens. */
  through: Window[];
  /** The view through its own screen, where the next ship is instead. */
  own: Window | null;
}

/** View units between the camera and the meeting point. */
export const UNIT = 10;

/** The camera of the first ship, in its own space, and the transform into view space. `pose` overrides it while the mine folds. */
export function levels(bar: number, pose: Pose | null, count: number): Level[] {
  const L = levelAt(bar);
  if (L >= SHIPS) return [];
  const base = Math.max(0, L - 1);
  const r0 = reach(bar, base);
  const cam = base === 0 && bar < PASS[1] ? pose ?? heroPose(bar) : onLine(bar, r0);
  let m = viewFrom(cam, UNIT / r0);
  if (L > base) m = compose(m, child(base, bar));
  const out: Level[] = [];
  let through: Window[] = [];
  for (let k = L; k < SHIPS && k < L + count; k++) {
    const own = windowOf(m);
    out.push({ k, m, reach: reach(bar, k), through, own });
    if (!own) break;
    through = [...through, own].slice(-2);
    if (k + 1 < SHIPS) m = compose(m, child(k, bar));
  }
  return out;
}
