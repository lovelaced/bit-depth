// How the warship carries itself: every joint as a function of world time.
import { markers } from '../../score/markers.ts';
import { BAR } from '../../timeline.ts';
import { TAU, add, clamp, invB, lookAt, mul, mulB, noise1, norm, smooth, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { BONE, BONES } from './hull.ts';
import { shipPos, worldBar } from './stage.ts';
import type { Pose } from './stage.ts';
import { EaseTrack } from './tracks.ts';
import { ELBOW_L, ELBOW_R, FIN_AT, GUNS, GUN_LENGTH, LENS_AT, LENS_R, MUZZLE, POD_AT, PROW_AT, RACKS, SHOULDER_L, SHOULDER_R } from './warship.ts';

export const newBones = (): Pose[] => Array.from({ length: BONES }, () => ({ pos: [0, 0, 0] as V3, basis: ypr(0, 0) }));

// ---- The fire plan, straight from the shot list ----
export interface Volley {
  w: number;
  guns: readonly number[];
  quad: boolean;
  /** Its laser marker, and its number within it. */
  bar: number;
  n: number;
}
const LEFT = [0, 1], RIGHT = [2, 3];
/** One volley on every sixteenth of every laser marker. */
export const VOLLEYS: readonly Volley[] = markers('laser').flatMap((m) =>
  Array.from({ length: Math.round(m.dur * 16) }, (_, k): Volley => {
    const guns = m.value === 3 ? [0, 1, 2, 3] : m.value === 2 ? [LEFT[k % 2], RIGHT[k % 2]] : [(m.value === 1 ? RIGHT : LEFT)[k % 2]];
    return { w: worldBar(m.bar + k / 16), guns, quad: m.value === 3, bar: m.bar, n: k };
  }));
/** When each gun fires, and when its barrels are turning. */
const shotsOf = GUNS.map((_, g) => VOLLEYS.filter((v) => v.guns.includes(g)).map((v) => v.w));
const spins = GUNS.map((_, g) => [
  ...markers('laser').filter((m) => m.value > 1 || (m.value === 1) === (g > 1)).map((m) => [worldBar(m.bar), worldBar(m.bar + m.dur)] as const),
  ...markers('arm').filter((m) => m.value === 1).map((m) => [m.bar, m.bar + m.dur] as const),
]);
const recoil = (g: number, w: number): number => {
  let r = 0;
  for (const s of shotsOf[g]) if (w > s && w < s + 0.2) r += Math.exp(-(w - s) * 34);
  return r;
};
const spin = (g: number, w: number): number => {
  let a = w * 0.6;
  for (const [s, e] of spins[g]) a += TAU * 5.2 * (e - s + 0.5) * smooth(s - 0.3, e + 0.55, w);
  return a;
};

// ---- Armor that opens ----
type Keys = readonly (readonly [number, number])[];
const around = (list: readonly { bar: number; dur: number }[], lead: number, tail: number): [number, number][] =>
  list.flatMap((m): [number, number][] => [[m.bar - lead, 0], [m.bar - lead * 0.2, 1], [m.bar + m.dur + tail * 0.4, 1], [m.bar + m.dur + tail, 0]]);
/** Keys are given in song bars. */
const track = (keys: Keys): EaseTrack => new EaseTrack(keys.map(([b, v]) => [worldBar(b), v] as const));
/** Each weapon unfolds from its 'arm' marker and slams home this much later, with the sound. */
export const SLAM = 0.375;
/** Guns swing down out of their housings: 0 folded, 1 locked. */
const UNFOLD = (w: number): number => clamp((w - 105.5) / SLAM) ** 2.2;
/** Rack gills, 0 shut to 1 open. */
export const GILL = track([[106, 0], [106 + SLAM, 1], [106.62, 1], [106.8, 0], ...around(markers('salvo').filter((m) => m.bar === 124), 0.35, 2.2), ...around(markers('salvo').filter((m) => m.bar > 127), 0.3, 0.35)]);
/** Iris blades over the core. */
export const IRIS = track([[104.9, 0], [106.85, 0], [107.02, 1], [107.6, 1], [107.95, 0.12], [109.95, 0.12], [110.4, 1], [110.8, 1], [111.1, 0.12], [114.3, 0.12], [114.7, 1], [115.1, 1], [115.4, 0.12],
  [116, 0.12], [116.4, 1], [120, 1], [124, 0.3], [129.1, 0.3], [129.45, 1], [129.9, 0.4], [132, 0.4], [132.3, 1], [152, 1]]);
/** The cannon's petals and its glow. */
export const CHARGE = track([[106.5, 0], [106.5 + SLAM, 1], [107, 1], [107.3, 0], ...markers('charge').flatMap((m): [number, number][] => [[m.bar, 0], [m.bar + m.dur * 0.35, 0.7], [m.bar + m.dur, 1], [m.bar + m.dur + 0.3, 1], [m.bar + m.dur + 0.55, 0]])]);
/** Shutters over the lens: 0 shut to 1 open. It blinks when it is hit. */
const LIDS = new EaseTrack([[106.6, 0], [106.95, 0], [107.02, 1], [109.74, 1], [109.79, 0.35], [109.95, 1], [115.5, 1], [115.54, 0], [115.85, 0], [116.05, 0.85], [119.2, 1], [127.5, 1], [127.55, 0.15], [127.8, 0.9], [134, 1], [134.08, 0.3], [138, 0.4], [140, 0.75], [149, 1], [150, 1], [150.2, 0]]);
export const lidsOpen = (w: number): number => LIDS.at(w);
/** Claws: 0 at rest, positive reaches in and forward, negative spreads for a strike. */
const REACH = track([[106.7, -1], [106.9, -0.9], [107.02, 0.9], [107.5, 0.2], [109.9, 0], [111.35, -0.6], [111.6, 0.9], [112.1, 0], [115.45, 0], [115.55, -0.8], [115.95, -0.4], [116.05, 1], [117, 0.3], [119, -0.3], [119.1, 0.6], [120, 0],
  [128, 0], [130, -0.4], [133.2, -0.5], [133.35, 0.5], [134, 0.2], [138.05, 0.2], [138.5, 0.8], [139.7, 0.1], [142.2, -0.4], [143.05, 0.6], [144, 0], [148.4, 0], [149, 0.8], [150, 0.9], [150.3, -1]]);

const kick = (w: number): number => {
  let k = 0;
  for (const m of markers('plasma')) {
    const x = w - worldBar(m.bar);
    if (x > 0 && x < 1.2) k += (m.value > 0 ? m.value : 1) * Math.exp(-x * 5) * smooth(0, 0.02, x);
  }
  return k;
};
/** The whole ship lunges when it roars and flinches when it is hit. */
const LEAN = track([[106.4, 0], [106.85, 0.13], [107.02, -0.17], [107.8, 0], [109.7, 0], [109.8, -0.05], [110.3, 0], [115.48, 0], [115.56, 0.2], [115.95, 0.05], [116.04, -0.16], [116.8, 0], [118.8, 0.06], [119.03, -0.05], [119.6, 0],
  [127.48, 0], [127.58, 0.06], [128.2, 0], [133.95, 0], [134.12, 0.16], [138, 0.17], [138.4, -0.08], [139.6, 0], [149.98, 0], [150.06, 0.12], [151, 0.3]]);
const ROLL = track([[106, 0], [107, 0.03], [111, 0.07], [112.9, -0.06], [113.02, -0.18], [113.8, -0.03], [115.5, 0], [115.58, 0.13], [116.4, 0], [120, 0], [124, -0.08], [127.45, -0.05], [127.56, 0.24], [128.3, 0.05], [130, -0.08], [132, 0.06], [133.9, 0],
  [134.15, -0.12], [138.2, -0.12], [138.5, 0.12], [140, 0.1], [146, 0.04], [148, 0], [150, 0], [151.5, 0.2]]);

/** Song bars at which the dying ship jerks and drops plates. */
export const TWITCHES: readonly number[] = [146.6, 147.0, 147.25, 147.65, 148.0, 148.2];
/** One jerk and its ringing for each twitch, never quite the same twice. Slow enough to read as weight. */
const twitch = (w: number, k: number): number => {
  let a = 0;
  TWITCHES.forEach((bar, i) => {
    const x = (w - worldBar(bar)) * BAR;
    if (x > 0 && x < 1.4) a += (0.6 + 0.4 * Math.sin(i * 2.7 + k * 1.9)) * (Math.sin(i * 1.3 + k * 2.3) > 0 ? 1 : -1) * Math.exp(-x * 4.2) * Math.sin(x * 15) * (1 - smooth(1, 1.4, x));
  });
  return a;
};

const LID_OPEN = -1.12;
const lookBack = (dir: V3): Basis => lookAt([0, 0, 0], mul(dir, -1)); // meshes face -z

/** Fills `out` with every bone's pose at world bar w. */
export function warshipBones(w: number, out: Pose[]): void {
  const s = shipPos(w - 0.3);
  const face = clamp(Math.atan2(-s[0], -s[2]), -1.1, 1.1) * 0.5 * smooth(106.7, 107.3, w) * (1 - smooth(145, 148, w));
  const still = 1 - smooth(147, 149, w);
  const on = (p: Pose, pos: V3, basis: Basis): Pose => ({ pos: add(p.pos, xform(p.basis, pos)), basis: mulB(p.basis, basis) });
  const push = kick(w);
  const turn = ypr(face, LEAN.at(w) + noise1(w * 0.5, 22) * 0.03 + 0.09 * twitch(w, 0), ROLL.at(w) + noise1(w * 0.4, 23) * 0.03 + 0.15 * twitch(w, 1));
  const root: Pose = {
    pos: add([0, (Math.sin(w * 1.7) * 0.5 + noise1(w * 0.7, 21) * 0.4) * still, 0], xform(turn, [0, 0, push * 2.2 * still])),
    basis: turn,
  };
  const inv = invB(root.basis);
  const reach = REACH.at(w);
  out[BONE.HULL] = root;
  out[BONE.PROW] = on(root, PROW_AT, ypr(0, -0.03 * push));
  out[BONE.CANNON] = on(root, add(MUZZLE, [0, 0, 3.4 * push + 9 * (1 - smooth(106.5, 106.5 + SLAM, w))]), ypr(0, 0));
  out[BONE.POD] = on(root, POD_AT, ypr(0, 0));
  out[BONE.FIN] = on(root, FIN_AT, ypr(0, 0, noise1(w * 0.9, 33) * 0.02));
  const target = shipPos(w + 0.12);
  // The lens follows our ship, a little late.
  const eye = add(root.pos, xform(root.basis, LENS_AT));
  out[BONE.LENS] = { pos: eye, basis: lookBack(norm(sub(shipPos(w - 0.05), eye))) };
  const lids = lidsOpen(w) - 0.55 * Math.abs(twitch(w, 2));
  out[BONE.LID_T] = on(root, LENS_AT, ypr(0, LID_OPEN * lids));
  out[BONE.LID_B] = on(root, LENS_AT, ypr(0, -LID_OPEN * lids));
  // Wings flex, claws reach.
  const sway = noise1(w * 0.8, 24) * 0.03;
  const wl = on(root, SHOULDER_L, ypr(0, 0, -0.1 * reach + sway + 0.2 * twitch(w, 3)));
  const wr = on(root, SHOULDER_R, ypr(0, 0, 0.1 * reach - sway + 0.2 * twitch(w, 4)));
  out[BONE.WING_L] = wl;
  out[BONE.WING_R] = wr;
  out[BONE.CLAW_L] = on(wl, ELBOW_L, ypr(0.32 * reach + 0.4 * twitch(w, 5), 0.16 * reach + 0.25 * twitch(w, 6), 0.1 * reach));
  out[BONE.CLAW_R] = on(wr, ELBOW_R, ypr(-0.3 * reach, -0.14 * reach, 0));
  out[BONE.SPUR_R] = on(wr, ELBOW_R, ypr(-0.26 * reach, 0.2 * reach, -0.12 * reach));
  // Guns turn on their mounts and keep us in their sights.
  GUNS.forEach((at, g) => {
    const mount = g === 0 ? on(wl, sub(at, SHOULDER_L), ypr(0, 0)) : g === 3 ? on(wr, sub(at, SHOULDER_R), ypr(0, 0)) : on(root, at, ypr(0, 0));
    const dir = xform(inv, norm(sub(target, mount.pos)));
    const awake = UNFOLD(w) * (1 - smooth(150, 150.2, w));
    const d = norm([clamp(dir[0], -0.7, 0.7) * awake, clamp(dir[1], -0.6, 0.6) * awake + (w < 110 ? 2.2 : -0.25) * (1 - awake), -Math.max(0.55, -dir[2])]);
    const house: Pose = { pos: mount.pos, basis: mulB(root.basis, lookBack(d)) };
    const back = recoil(g, w);
    out[BONE.GUN + g * 2] = { pos: add(house.pos, mul(house.basis.f, back * 0.35)), basis: house.basis };
    out[BONE.GUN + g * 2 + 1] = { pos: add(house.pos, mul(house.basis.f, back * 1.5 + 9 * (1 - UNFOLD(w)))), basis: mulB(house.basis, ypr(0, 0, spin(g, w) * (g % 2 ? -1 : 1))) };
  });
  out[BONE.ORBIT] = { pos: [0, 0, 0], basis: ypr(0, 0) };
  out[BONE.WORLD] = { pos: [0, 0, 0], basis: ypr(0, 0) };
}

const scratch = newBones();
let scratchAt = NaN;
const bonesAt = (w: number): Pose[] => {
  if (scratchAt !== w) {
    warshipBones(w, scratch);
    scratchAt = w;
  }
  return scratch;
};
/** Any point fixed to a bone, in the room. */
export const onBone = (bone: number, p: V3, w: number): V3 => {
  const b = bonesAt(w)[bone];
  return add(b.pos, xform(b.basis, p));
};
export const boneBasis = (bone: number, w: number): Basis => bonesAt(w)[bone].basis;
export const gunMuzzle = (g: number, w: number): V3 => onBone(BONE.GUN + g * 2, [0, 0, -GUN_LENGTH - 0.6], w);
export const cannonMouth = (w: number): V3 => onBone(BONE.CANNON, [0, 0, -1.5], w);
/** The front of the lens: where the hunter looks out. */
export const lensEye = (w: number): V3 => onBone(BONE.LENS, [0, 0, -LENS_R], w);
/** Launch tube k of the racks: position and the way it points. */
export function tube(k: number, w: number): Pose {
  const n = k % 4 === 3 ? 1 : 0; // every fourth missile leaves the small rack on the left
  const r = RACKS[n];
  const cols = r.gills, rows = n ? 2 : 3;
  const c = (k * 2) % cols, v = Math.floor(k / cols) % rows;
  const p = add(r.at, add(mul(r.basis.r, ((c + 0.5) / cols - 0.5) * r.w * 0.94), add(mul(r.basis.u, ((v + 0.5) / rows - 0.5) * r.h * 0.94), mul(r.basis.f, 0.6))));
  return { pos: onBone(r.bone, p, w), basis: mulB(boneBasis(r.bone, w), r.basis) };
}
