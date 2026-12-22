// Where everything is, as pure functions of time. Bars are used throughout: `b` is song time in bars,
// `w` is world time in bars. They differ only during bullet time.
import { BAR } from '../../timeline.ts';
import {
  TAU, add, clamp, cross, hash, invB, lookAt, mix, mul, mulB, noise1, norm, smooth, smoother, spring, step01, sub, xform, ypr,
} from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { ARENA_R } from './cells.ts';
import { EYES } from './face.ts';
import { FACE, HEAD_AT, SHIELD_AT, SHOULDER, UPPER_ARM } from './keeper.ts';
import { EaseTrack, FlowTrack, slerpB } from './tracks.ts';

export interface Pose {
  pos: V3;
  basis: Basis;
}

// ---- World time -----------------------------------------------------------------------------------
const FREEZE = 134.125;
const THAW = 138;
const CATCH = 139.5;
const frozen = (b: number): number => FREEZE + 0.13 * (1 - Math.exp(-(b - FREEZE) / 0.14)) + 0.01 * (b - FREEZE);
/** Song bars to world bars. Nearly stops for the frozen explosion, then slams back into step. */
export function worldBar(b: number): number {
  if (b < FREEZE || b >= CATCH) return b;
  if (b < THAW) return frozen(b);
  const a = frozen(THAW);
  const span = CATCH - THAW;
  const x = (b - THAW) / span;
  return a + span * x + (CATCH - a - span) * (1 - (1 - x) ** 3);
}
/** World time in seconds for song time in seconds. Equal to song time outside the fight. */
export const arenaWorld = (t: number): number => worldBar(t / BAR) * BAR;

// ---- The way out ----------------------------------------------------------------------------------
/** Tunnel mouth behind the Keeper. Forward points out of the chamber. */
export const ARENA_EXIT: Pose = { pos: [0, 0, ARENA_R + 1.5], basis: ypr(0, 0) };

// ---- Our ship -------------------------------------------------------------------------------------
const SHIP = new FlowTrack([
  // reactor approach: 4 m/s = 6 m per bar
  [94, 0, 0, -92], [96, 0, 0, -80], [98, 0.4, 0.2, -68], [100, -0.3, 0.1, -56], [102, 0, 0, -44.5], [103, 0, 0, -40.5], [104, 0, 0, -39.6],
  [104.9, 0, 0, -39.4], [105.4, -2.5, -5, -52], [106, -4, -8, -61], [107, -3.5, -8, -63], [108, -4, -7, -62],
  // color phase: strafing runs between the shockwaves
  [109, -17, -2, -58], [110.1, -27, 7, -50], [111.1, -8, 14, -52], [112, 16, 9, -50], [113, 29, -4, -46], [114, 25, -13, -50], [115.4, 8, -16, -56],
  // texture phase
  [116.5, 3, -14, -44], [119, 1, -13, -40], [120.5, -3, -10, -50], [121.4, 9, -13, -55], [122.3, -11, -4, -53], [123.2, 2, -14, -58],
  [124, -26, -44, -56], [125, -4, -60.5, -56], [126, 30, -61, -46], [126.55, 52, -40, -50], [127.0, 57, -2, -48], [127.5, 52, 13, -48],
  // geometry phase
  [128.5, 34, 8, -52], [130, 10, 2, -62], [132, -4, -6, -64], [134, -6, -5, -60], [134.4, -6, -5, -60],
  [138.4, -10, -9, -74], [139.5, -9, -8, -79], [142, -7, -6, -76], [146, -2.5, -3, -67], [148, 0, 0, -60],
  // the last run, straight through the ribs and out
  [149, 0, 0, -52], [150, 0, 0, -36], [150.5, 0, -1.6, -20], [151, 0, -2.2, 14], [151.5, 0, -1.4, 52.6], [152, 0, -1.4, 86],
], 1);
/** The last keys run at about 45 m/s. handoff.ts takes over from them during bar 151. */
export const shipPos = (w: number): V3 => SHIP.v3(w);
const AIM = new EaseTrack([[104.9, 1], [105.0, 1], [108, 1], [109, 0.7], [115, 0.8], [116, 1], [123, 1], [124, 0], [126.4, 0], [127.2, 1], [152, 1]]);
const shipVel = (w: number): V3 => mul(sub(shipPos(w + 0.02), shipPos(w - 0.02)), 1 / (0.04 * BAR));
const shipDir = (w: number): V3 => {
  const v = shipVel(w);
  const p = shipPos(w);
  const toKeeper: V3 = w > 147.5 ? [0, -p[1] * 0.02, 1] : norm(sub([0, mix(0, 6, smooth(107, 109, w)), 0], p));
  const a = AIM.at(w);
  const vn = norm(v);
  return norm([mix(vn[0], toKeeper[0], a), mix(vn[1], toKeeper[1], a), mix(vn[2], toKeeper[2], a)]);
};
export function shipPose(w: number): Pose {
  const pos = shipPos(w);
  const f = shipDir(w);
  // Bank into sideways acceleration.
  const acc = mul(sub(shipVel(w + 0.06), shipVel(w - 0.06)), 1 / (0.12 * BAR));
  const flat = lookAt([0, 0, 0], f);
  const side = acc[0] * flat.r[0] + acc[1] * flat.r[1] + acc[2] * flat.r[2];
  let roll = clamp(side * 0.022, -1.05, 1.05);
  // Knocked about by the first shockwave and by the blast on bar 138.
  let tumble: V3 = [0, 0, 0];
  for (const [at, s] of [[105, 1], [138.0, 0.8]] as const) {
    const x = (w - (at === 138 ? 134.3 : at)) * BAR;
    if (x > 0) {
      const e = Math.exp(-x * (at === 138 ? 0.55 : 1.25)) * Math.min(1, x * 6) * s;
      tumble = add(tumble, [Math.sin(x * 3.1) * 0.8 * e, Math.sin(x * 2.3 + 0.6) * -0.55 * e, Math.sin(x * 2.0) * 1.5 * e]);
    }
  }
  const hov: V3 = [noise1(w * 0.9, 3) * 0.02, noise1(w * 0.8, 4) * 0.02, noise1(w * 0.6, 5) * 0.04];
  roll += tumble[2] + hov[2];
  return { pos, basis: mulB(flat, ypr(tumble[0] + hov[0], tumble[1] + hov[1], roll)) };
}
export const shipDamage = (w: number): number =>
  0.2 * smooth(105, 105.05, w) + 0.2 * smooth(112.72, 112.76, w) + 0.2 * smooth(126.2, 126.25, w) + 0.25 * smooth(134.27, 134.5, w) + 0.05 * smooth(150.6, 150.7, w);

// ---- Portals in the folding room --------------------------------------------------------------------
// The missile leaves through `a` and comes back through `b`. Frames have forward along the flight.
export interface Portal {
  open: number;
  close: number;
  pass: number; // bar when the missile crosses
  a: Pose;
  b: Pose;
  radius: number;
}
const facing = (pos: V3, to: V3): Pose => ({ pos, basis: lookAt(pos, to) });
const P1A: V3 = [68, 18, 34], P1B: V3 = [-38, 66, -30];
const P2A: V3 = [44, -56, 24], P2B: V3 = [-70, -12, 30];
const P3A: V3 = [36, 58, -38], P3B: V3 = [44, -30, -62];
const outward = (p: V3, from: V3): Pose => ({ pos: p, basis: lookAt([0, 0, 0], norm(sub(p, from))) });
const START: V3 = [30, 6, -48];
export const SHIELD_HIT: V3 = [-24, 2, -11];
export const PORTALS: readonly Portal[] = [
  { open: 128.6, close: 130.2, pass: 129.6, a: outward(P1A, START), b: facing(P1B, [0, 6, -6]), radius: 8 },
  { open: 130.4, close: 132.0, pass: 131.25, a: outward(P2A, [8, 6, -8]), b: facing(P2B, [0, 4, -14]), radius: 8 },
  { open: 132.1, close: 133.7, pass: 132.75, a: outward(P3A, [-4, 8, -20]), b: facing(P3B, SHIELD_HIT), radius: 8 },
];
/** Maps a point in front of portal exit b into the space beyond portal entrance a. */
export function throughPortal(p: Portal, x: Pose): Pose {
  const local = xform(invB(p.b.basis), sub(x.pos, p.b.pos));
  return { pos: add(p.a.pos, xform(p.a.basis, local)), basis: mulB(p.a.basis, mulB(invB(p.b.basis), x.basis)) };
}

// ---- Missiles --------------------------------------------------------------------------------------
export interface MissileState extends Pose {
  id: number;
  alive: boolean;
  /** Portal space: how many portals it has crossed. */
  space: number;
}
interface MissileDef {
  fire: number;
  hit: number;
  path: FlowTrack;
  curl: number;
}
const from = (w: number, dy = -0.5): [number, number, number] => {
  const p = shipPos(w);
  return [p[0], p[1] + dy, p[2]];
};
const MISSILES: readonly MissileDef[] = [
  { fire: 102, hit: 103, curl: 0, path: new FlowTrack([[102, ...from(102)], [102.25, 0, -0.45, -40.5], [103, 0, 0, -6]], 1) },
  // Rides at the head, misses over the shoulder.
  { fire: 108, hit: 110.7, curl: 0.5, path: new FlowTrack([[108, ...from(108)], [108.35, -6, -6, -54], [109, 15, 2, -44], [109.6, 17, 21, -20], [109.95, 12.5, 27, 4], [110.7, 20, 42, 84]], 1) },
  // Around the back, then into a door that swings by.
  { fire: 110, hit: 113, curl: 0.6, path: new FlowTrack([[110, ...from(110)], [110.4, -26, 12, -34], [111, 2, 34, 28], [111.6, 34, 14, 34], [112.2, 50, -10, -14], [112.65, 30, -6, -40], [113, 6, 5, -37]], 1) },
  { fire: 113.5, hit: 115.5, curl: 0.35, path: new FlowTrack([[113.5, ...from(113.5)], [113.9, 30, -14, -38], [114.5, 40, 2, -26], [115.1, 28, 15, -22], [115.5, 16, 14, -5]], 1) },
  { fire: 126.75, hit: 127.5, curl: 0.2, path: new FlowTrack([[126.75, ...from(126.75)], [127.1, 42, 10, -36], [127.5, 6, 14, -9]], 1) },
  { fire: 128.5, hit: 134, curl: 0.25, path: new FlowTrack([[128.5, ...START], [129, ...P1A]], 1) }, // flown on LEGS instead
  { fire: 148, hit: 150, curl: 0, path: new FlowTrack([[148, ...from(148)], [148.4, 0, -0.8, -54], [149, 0, -0.6, -40], [149.6, 0, 0, -18], [150, 0, 0, -4.6]], 1) },
];
const LEGS: readonly { t0: number; t1: number; path: FlowTrack }[] = (() => {
  const leg = (t0: number, a: V3, t1: number, b: V3, da: V3, db: V3, bow: V3) => {
    const L = Math.hypot(...sub(b, a));
    const m1 = add(add(a, mul(da, L * 0.3)), bow), m2 = add(add(b, mul(db, -L * 0.3)), bow);
    // Dead straight at both ends, so one leg runs into the next through the portal without a kink.
    const s1 = add(a, mul(da, L * 0.1)), s2 = add(b, mul(db, -L * 0.1));
    const s0 = add(a, mul(da, L * 0.05)), s3 = add(b, mul(db, -L * 0.05));
    return { t0, t1, path: new FlowTrack([[t0, ...a], [mix(t0, t1, 0.05), ...s0], [mix(t0, t1, 0.1), ...s1], [mix(t0, t1, 0.36), ...m1], [mix(t0, t1, 0.64), ...m2], [mix(t0, t1, 0.9), ...s2], [mix(t0, t1, 0.95), ...s3], [t1, ...b]], 1) };
  };
  const [p1, p2, p3] = PORTALS;
  return [
    leg(128.5, START, p1.pass, p1.a.pos, norm(sub(P1A, START)), p1.a.basis.f, [0, 0, 0]),
    leg(p1.pass, p1.b.pos, p2.pass, p2.a.pos, p1.b.basis.f, p2.a.basis.f, [2, 2, -16]),
    leg(p2.pass, p2.b.pos, p3.pass, p3.a.pos, p2.b.basis.f, p3.a.basis.f, [0, 0, -18]),
    leg(p3.pass, p3.b.pos, 134, SHIELD_HIT, p3.b.basis.f, norm(sub(SHIELD_HIT, P3B)), [0, 0, 0]),
  ];
})();

const missilePos = (i: number, w: number): { pos: V3; space: number } => {
  const m = MISSILES[i];
  let pos: V3;
  let space = 0;
  if (i === 5) {
    while (space < LEGS.length - 1 && w >= LEGS[space].t1) space++;
    pos = LEGS[space].path.v3(w);
  } else pos = m.path.v3(w);
  if (m.curl) {
    // Corkscrew that starts and ends straight.
    const env = m.curl * smooth(m.fire, m.fire + 0.4, w) * (1 - smooth(m.hit - 0.35, m.hit, w))
      * (i === 5 ? Math.min(...PORTALS.map((p) => smooth(0.12, 0.4, Math.abs(w - p.pass)))) : 1);
    const a = w * 9;
    pos = add(pos, [Math.cos(a) * env, Math.sin(a) * env, 0]);
  }
  return { pos, space };
};
export function missile(i: number, w: number): MissileState {
  const m = MISSILES[i];
  const a = missilePos(i, w);
  const c = missilePos(i, w + 0.012);
  const d = missilePos(i, w - 0.012);
  const fwd = c.space === a.space ? sub(c.pos, d.space === a.space ? d.pos : a.pos) : sub(a.pos, d.pos);
  return { id: i, pos: a.pos, space: a.space, basis: lookAt([0, 0, 0], norm(fwd), [0, 1, 0]), alive: w >= m.fire && w < m.hit };
}
export const MISSILE_COUNT = MISSILES.length;
export const missileFire = (i: number): number => MISSILES[i].fire;
export const missileHit = (i: number): number => MISSILES[i].hit;

export interface Blast {
  bar: number; // world bar
  pos: V3;
  size: number;
}
export const BLASTS: readonly Blast[] = [
  { bar: 103, pos: [0, 0, -6], size: 1.2 },
  { bar: 110.7, pos: [20, 42, 84], size: 2 },
  { bar: 113, pos: [6, 5, -37], size: 2.4 },
  { bar: 115.5, pos: [16, 14, -5], size: 3.2 },
  { bar: 127.5, pos: [6, 14, -9], size: 3.6 },
  { bar: 134, pos: [-24, 2, -10], size: 7 },
  { bar: 150, pos: [0, 0, -4], size: 6 },
];

// ---- The Keeper's body ------------------------------------------------------------------------------
const WAVES = [108, 110, 112, 114] as const;
export const JAW = new EaseTrack([
  [106.85, 0], [107.02, 1], [107.75, 0.95], [108.1, 0.05], [109.6, 0.05], [109.75, 0.6], [110.1, 0.1], [115.45, 0.1], [115.6, 0.9], [115.9, 0.2],
  [116.0, 0.2], [116.12, 1], [117, 0.9], [117.6, 0.1], [123.8, 0.05], [124.05, 0.8], [124.7, 0.15], [125.05, 0.8], [125.7, 0.15], [126.05, 0.85],
  [126.7, 0.15], [127.48, 0.1], [127.6, 0.9], [128, 0.2], [133.95, 0.15], [134.15, 1], [139, 0.9], [140, 0.25], [145, 0.1], [149.9, 0.15], [150.04, 1.1], [150.8, 0.9], [151.8, 0.15],
]);
const LIDS = new EaseTrack([
  [106.5, 0], [106.7, 0.35], [106.9, 0.3], [107.02, 1.1], [107.5, 1], [111.9, 1], [111.95, 0.1], [112.05, 1], [115.5, 1], [115.55, 0.15], [115.8, 0.9], [118.4, 1], [118.45, 0], [118.55, 1],
  [127.48, 1], [127.55, 0.05], [127.9, 0.8], [133.9, 0.95], [134.1, 1.15], [139, 0.9], [141, 0.55], [145, 0.45], [149.95, 0.6], [150.05, 1.2], [150.6, 1.0], [151.6, 0],
]);
export const RIBS = new EaseTrack([
  [107.7, 0], [108.0, 0.6], [108.5, 0.0], [109.75, 0], [110.0, 0.6], [110.5, 0], [111.75, 0], [112, 0.6], [112.5, 0], [113.75, 0], [114, 0.7], [114.6, 0.15],
  [144.9, 0.1], [146, 1], [150, 1], [150.1, 1.5],
]);
const HEAD = new FlowTrack([ // yaw, pitch, roll
  [104, 0, -0.5, 0], [106.6, 0, -0.42, 0.05], [107, 0, 0.16, 0], [108, 0.05, 0, 0.04], [109.6, -0.35, 0.1, -0.08], [110.2, -0.6, 0.15, -0.1], [111, 0.1, 0, 0.06],
  [112.4, 0.35, -0.1, 0.05], [114, 0.1, 0, -0.04], [115.45, 0.1, 0, 0], [115.6, -0.5, 0.18, -0.24], [116.1, 0, 0.12, 0], [117.5, 0, -0.05, 0], [120, 0, 0, 0],
  [124, 0.1, -0.2, 0.05], [127.4, -0.3, 0, 0], [127.55, 0.5, 0.2, 0.2], [128.2, 0.05, 0, 0], [130, -0.15, 0.05, 0.05], [132, 0.2, -0.05, -0.05], [133.9, 0.15, 0, 0],
  [134.2, -0.35, 0.22, -0.2], [139, -0.4, 0.2, -0.22], [140, -0.05, -0.12, -0.1], [144, 0.05, -0.22, -0.08], [148, 0, -0.26, -0.05], [149.95, 0, -0.2, 0], [150.1, 0, 0.5, 0.05], [151.5, 0, -0.5, 0.2],
]);
const wavePush = (w: number): number => {
  let s = 0;
  for (const k of WAVES) {
    const x = w - k;
    if (x > -0.35 && x < 1) s += x < 0 ? -0.35 * smooth(-0.35, -0.08, x) * (1 - smooth(-0.08, 0, x)) : Math.exp(-x * 4.5) * smooth(0, 0.05, x);
  }
  const x = w - 116;
  if (x > 0) s += Math.exp(-x * 2.5) * 0.8 * smooth(0, 0.05, x);
  return s;
};
const STAB = new EaseTrack([[111.1, 0], [111.45, -0.3], [111.7, 1], [112.1, 0.8], [112.7, 0], [125.7, 0], [126.0, -0.25], [126.25, 1], [126.8, 0.1], [130.2, 0], [130.7, 0.5], [131.5, 0], [139, 0], [140, -0.2], [150, -0.2]]);

export const BONE_COUNT = 18;
const rotY = (a: number): Basis => ypr(a, 0);
/** Fills `out` with every bone's pose at world bar w. */
export function keeperBones(w: number, out: Pose[]): void {
  const s = shipPos(w - 0.35);
  const face = clamp(Math.atan2(-s[0], -s[2]), -1.1, 1.1) * 0.55 * smooth(106.8, 107.4, w) * (1 - smooth(145, 148, w));
  const bob = Math.sin(w * 1.7) * 0.7 + noise1(w * 0.7, 21) * 0.5;
  const fall = smooth(150.1, 152.4, w);
  const root: Pose = {
    pos: [0, bob * (1 - smooth(147, 149, w)), 0],
    basis: mulB(rotY(face), ypr(0, noise1(w * 0.5, 22) * 0.04, noise1(w * 0.4, 23) * 0.05)),
  };
  const on = (p: Pose, pos: V3, basis: Basis): Pose => ({ pos: add(p.pos, xform(p.basis, pos)), basis: mulB(p.basis, basis) });
  const push = wavePush(w);
  const jaw = JAW.at(w);
  const open = LIDS.at(w);
  const rib = RIBS.at(w) + noise1(w * 1.3, 31) * 0.02;
  out[0] = root;
  const head = on(root, add(HEAD_AT, [0, fall * -7, push * -2.2]), ypr(HEAD.at(w, 0), HEAD.at(w, 1) * -1, HEAD.at(w, 2)));
  out[1] = head;
  out[2] = on(head, [0, -jaw * 3.4, jaw * 0.8], ypr(0, jaw * 0.3));
  const look = sub(shipPos(w - 0.08), head.pos);
  const lk = xform(invB(head.basis), norm(look));
  ([0, 1] as const).forEach((e) => {
    const lift = open * 0.36 * FACE * (EYES[e].half[1] / 0.2);
    // Lids are built wide open. Closing slides them over the lamp.
    const shut = 1 - open;
    out[3 + e] = on(head, [0, -shut * EYES[e].half[1] * FACE * 1.05, -0.2], ypr(0, 0));
    out[16 + e] = on(head, [0, shut * EYES[e].half[1] * FACE * 0.7, 0.1], ypr(0, 0));
    out[5 + e] = on(head, [clamp(lk[0] * 2.6, -0.95, 0.95), clamp(lk[1] * 2.2, -0.6, 0.6) + (lift - lift), 0.35], ypr(0, 0));
  });
  // Shield: carried low, swung forward with every shockwave.
  const guard = smooth(128.8, 129.8, w) * (1 - smooth(134, 134.1, w));
  out[7] = on(root, add(SHIELD_AT, [push * 6 + guard * 5, Math.sin(w * 1.1) * 0.8 + push * 3, -push * 9 - guard * 5]),
    ypr(-0.32 + push * 0.5 + guard * 0.22, noise1(w * 0.6, 24) * 0.06, 0.1 + noise1(w * 0.5, 25) * 0.05 - push * 0.12));
  // Drill arm: hangs, then stabs at the ship.
  const st = STAB.at(w);
  const sway = noise1(w * 0.6, 26) * 0.08;
  const restU: V3 = norm([0.86, -0.42 + sway, -0.28]);
  const restF: V3 = norm([0.14, -0.88, -0.46 + sway]);
  const sh = add(root.pos, xform(root.basis, SHOULDER));
  const target = shipPos(w - 0.1);
  const aim = xform(invB(root.basis), norm(sub(target, sh)));
  const uDir = norm([mix(restU[0], aim[0], st * 0.8), mix(restU[1], aim[1], st * 0.8), mix(restU[2], aim[2], st * 0.8)]);
  const upper = on(root, SHOULDER, lookAt([0, 0, 0], uDir));
  out[8] = upper;
  const elbow = add(upper.pos, mul(upper.basis.f, UPPER_ARM));
  const aim2 = xform(invB(root.basis), norm(sub(target, elbow)));
  const fDir = norm([mix(restF[0], aim2[0], Math.max(0, st)), mix(restF[1], aim2[1], Math.max(0, st)), mix(restF[2], aim2[2], Math.max(0, st))]);
  const fore = { pos: elbow, basis: mulB(root.basis, lookAt([0, 0, 0], fDir)) };
  out[9] = fore;
  out[10] = on(fore, [0, 0, 10.4], ypr(0, 0, w * 3.2 + Math.max(0, st) * w * 0));
  out[11] = on(root, [-rib * 7, 0, -rib * 1], ypr(rib * 0.75, 0, rib * 0.1));
  out[12] = on(root, [rib * 7, 0, -rib * 1], ypr(-rib * 0.75, 0, -rib * 0.1));
  out[13] = on(root, [0, 0, 0], ypr(noise1(w * 0.8, 27) * 0.12, 0, Math.sin(w * 1.3) * 0.05));
  out[14] = { pos: root.pos, basis: ypr(0, 0) };
  out[15] = { pos: [0, 0, 0], basis: ypr(0, 0) };
}

// ---- Camera -----------------------------------------------------------------------------------------
export interface CamShot extends Pose {
  fov: number; // degrees, horizontal
}
const D = 180 / Math.PI;
const cam = (pos: V3, look: V3, fov: number, roll = 0, up: V3 = [0, 1, 0]): CamShot => ({ pos, basis: lookAt(pos, look, up, roll), fov });
const behind = (p: Pose, back: number, up: number, side = 0): V3 =>
  add(p.pos, add(mul(p.basis.f, -back), add([0, up, 0], mul(p.basis.r, side))));
const eyeWorld = (w: number): V3 => {
  const bones = scratch;
  keeperBones(w, bones);
  return add(bones[1].pos, xform(bones[1].basis, [EYES[0].center[0] * FACE, EYES[0].center[1] * FACE, -4.6]));
};
const scratch: Pose[] = Array.from({ length: BONE_COUNT }, () => ({ pos: [0, 0, 0] as V3, basis: ypr(0, 0) }));

/** 270 degrees around the splash at (-24, 6, -28), as azimuth, radius, height. */
const ORBIT = new FlowTrack(([[0, -38, 40, -16], [0.12, -10, 60, 2], [0.28, 32, 74, 38], [0.42, 72, 66, 44], [0.58, 116, 58, 24], [0.74, 164, 50, 0], [0.88, 202, 50, -8], [1, 232, 50, 0]] as const)
  .map(([k, az, R, y]): [number, number, number, number] => [k, -24 + Math.cos((az * Math.PI) / 180) * R, 6 + y, -28 + Math.sin((az * Math.PI) / 180) * R]), 1);

/** The hull is out of the frame from here on, and the cockpit is drawn instead. */
const SEAT_FROM = 151.18;

/** Shot functions. Each is defined a little outside its own range so neighbors can blend. */
const shots: readonly { start: number; blend: number; at(b: number, w: number): CamShot }[] = [
  { // Pilot's seat
    start: 90, blend: 0,
    at: (b, w) => {
      const s = shipPose(w);
      const lag = shipPose(w - 0.05);
      const fov = mix(80, 58, smoother(98, 102, b)) - 16 * smoother(103.35, 103.95, b) + 26 * smooth(104, 104.3, b);
      return { pos: s.pos, basis: slerpB(s.basis, lag.basis, 0.6), fov };
    },
  },
  { // Knocked out. The ship in front of us, the Keeper assembling behind it.
    start: 105.0, blend: 0.3,
    at: (b, w) => {
      const p = shipPose(w).pos;
      const c: V3 = [p[0] + mix(5, 6.5, smooth(105, 107.6, b)), p[1] + mix(4.5, 6.4, smooth(105, 107, b)), p[2] - mix(10, 21, smooth(105.1, 106.8, b))];
      const kick = Math.exp(-Math.max(0, b - 105) * 3.4) * Math.sin(Math.max(0, b - 105) * 9);
      return cam(c, [mix(0, 0.5, smooth(105, 107, b)), mix(-3, 4.5, smooth(105.2, 107, b)), 0], 80, kick * 0.45);
    },
  },
  { // First missile, over the shoulder
    start: 108.2, blend: 0.28,
    at: (b) => {
      const m = missile(1, b), c = missile(1, b - 0.09);
      const p = behind(c, 5.2, 1.7);
      return cam(p, add(m.pos, mul(m.basis.f, 16)), 88, (m.basis.f[0] - missile(1, b - 0.12).basis.f[0]) * -0.9);
    },
  },
  { // It misses. We sail past the face, which turns to watch us.
    start: 109.68, blend: 0.22,
    at: (b, w) => {
      const e = eyeWorld(w);
      const p = new FlowTrack([[109.4, 16.5, 17, -30], [109.7, 16.5, 23.5, -19], [110.1, 15, 25, -10.5], [110.5, 9, 27, -15], [110.9, 4, 30, -8]], 1).v3(b);
      return cam(p, [mix(e[0], 0, smooth(110.3, 110.7, b)), mix(e[1] - 1, 34, smooth(110.3, 110.7, b)), mix(e[2], 22, smooth(110.3, 110.7, b))], 84, -0.12);
    },
  },
  { // Whip onto the second missile, round the back and through the orbiting doors
    start: 110.72, blend: 0.2,
    at: (b) => {
      const m = missile(2, Math.max(110.05, b)), c = missile(2, Math.max(110.02, b - 0.1));
      const ahead = missile(2, b + 0.18).pos;
      const p = behind(c, 5.6, 1.9);
      return cam(p, add(m.pos, mul(sub(ahead, m.pos), 0.8)), 90, clamp((ahead[0] - m.pos[0]) * -0.018, -0.5, 0.5));
    },
  },
  { // Explosion throws us wide; the third missile leaves the ship
    start: 113.03, blend: 0.24,
    at: (b, w) => {
      const p = new FlowTrack([[112.9, 14, 6, -40], [113.15, 20, 9, -58], [113.6, 38, -4, -68], [114.1, 40, -13, -56]], 1).v3(b);
      const s = shipPose(w).pos;
      const k = smooth(113.1, 113.5, b);
      return cam(p, [mix(6, s[0] - 6, k), mix(5, s[1] + 7, k), mix(-37, s[2] + 14, k)], 84);
    },
  },
  { // Third missile, straight at the body
    start: 113.98, blend: 0.26,
    at: (b) => {
      const m = missile(3, Math.max(113.55, b)), c = missile(3, Math.max(113.52, b - 0.09));
      return cam(behind(c, 5.4, 1.8), add(m.pos, mul(sub(missile(3, b + 0.2).pos, m.pos), 0.9)), 86, 0.1);
    },
  },
  { // Blown back to the far wall
    start: 115.5, blend: 0.2,
    at: (b) => {
      const p = new FlowTrack([[115.4, 26, 14, -24], [115.7, 22, 10, -52], [116.2, 5, 0, -86], [116.6, 1, -2, -92], [117, 0, -2, -92]], 0).v3(b);
      return cam(p, [mix(14, 0, smooth(115.6, 116.3, b)), mix(12, 1, smooth(115.6, 116.3, b)), 0], mix(80, 68, smooth(115.7, 116.5, b)));
    },
  },
  { // Dolly zoom: 60 m of Keeper stays put while the room runs away
    start: 116.55, blend: 0.2,
    at: (b) => {
      const z = mix(-92, -45, smoother(116.5, 119.6, b));
      const half = 64 * (1 + 0.02 * Math.sin(b * 5));
      return cam([mix(1, -1.5, smooth(116.5, 119.5, b)), mix(-2, 1, smooth(116.5, 119.6, b)), z], [0, 1.5, 0], 2 * Math.atan(half / -z) * D);
    },
  },
  { // Into the left eye
    start: 119.62, blend: 0.16,
    at: (b, w) => {
      const e = eyeWorld(w);
      const k = clamp((b - 119.5) / 0.5);
      const a: V3 = [-1.5, 1.5, -45];
      const kk = k * k * k * 0.96 + k * 0.04;
      return cam([mix(a[0], e[0], kk), mix(a[1], e[1], kk), mix(a[2], e[2] - 0.5, kk)], [mix(0, e[0], smooth(0, 0.5, k)), mix(1.5, e[1], smooth(0, 0.5, k)), e[2] + 4], mix(107, 62, smooth(0.25, 1, k)));
    },
  },
  { // Out of the Keeper's eye: hunting us
    start: 120.0, blend: 0,
    at: (b, w) => {
      const e = eyeWorld(w);
      const s = shipPose(w - 0.12).pos, q = shipPose(w - 0.3).pos;
      const snap = [120.0, 121, 122, 123].reduce((a, k) => a + (b > k ? 9 * spring((b - k) * BAR, 1.6, 7) * (1 - smooth(k + 0.62, k + 0.95, b)) : 0), 0);
      const look: V3 = [mix(q[0], s[0], 0.6), mix(q[1], s[1], 0.6), mix(q[2], s[2], 0.6)];
      return cam([e[0] * 0.4, e[1], e[2] - 5], look, 62 - snap * 1.7, noise1(b * 1.4, 41) * 0.07);
    },
  },
  { // Down to the surface, skimming behind the ship
    start: 123.75, blend: 0.55,
    at: (b, w) => {
      const s = shipPose(w - 0.07);
      const v = norm(shipVel(w - 0.12));
      const f: V3 = norm([v[0], v[1] * 0.35, v[2]]);
      const p = add(s.pos, add(mul(f, -13), [0, mix(3.2, 4.2, smooth(126, 127, b)), 0]));
      const k = smoother(126.7, 127.3, b);
      const t = add(s.pos, mul(f, 14));
      return cam(p, [mix(t[0], 3, k), mix(t[1] + 1, 10, k), mix(t[2], -4, k)], mix(90, 76, k), clamp(-v[0] * 0.0 + noise1(b, 43) * 0.05, -0.2, 0.2));
    },
  },
  { // The fourth missile leaves through walls and we go with it. Handled in portal space.
    start: 128.72, blend: 0.3,
    at: (b) => foldCam(b),
  },
  { // Frozen explosion: 270 degrees around it, weaving
    start: 133.93, blend: 0.22,
    at: (b) => {
      // From the missile's tail, round the Keeper's back, over its shoulder, and out to the front.
      const k = mix(smooth(133.7, 138.1, b), clamp((b - 133.7) / 4.4), 0.6);
      const p = ORBIT.v3(k);
      const c: V3 = [-24, 6, -28];
      return cam(p, [c[0] + 3 * Math.sin(k * 6), c[1] + 2 * Math.sin(k * 9), c[2]], mix(78, 72, k), 0.16 * Math.sin(k * 7));
    },
  },
  { // Time slams back; the blast throws us across the room
    start: 138.0, blend: 0.14,
    at: (b) => {
      const x = Math.max(0, b - 138);
      const k = 1 - Math.exp(-x * 3.2);
      const a = foldEnd();
      const p: V3 = [mix(a[0], -11, k), mix(a[1], -3, k), mix(a[2], -91, k)];
      const shake = Math.exp(-x * 7) * 0.9;
      return cam(add(p, [Math.sin(x * 71) * shake, Math.sin(x * 83) * shake, 0]), [mix(-20, -3, k), mix(3, 1, k), mix(-10, 0, k)], mix(92, 68, smooth(138.2, 139.8, b)), Math.sin(x * 5) * 0.4 * Math.exp(-x * 2.2));
    },
  },
  { // The storm is over. One slow push while the renderer is taken away.
    start: 139.7, blend: 0.5,
    at: (b) => {
      const k = smoother(139, 148.4, b);
      return cam([mix(-12, 5, k), mix(-1, 5.5, k), mix(-91, -80, k)], [mix(-3, 0, k), mix(9, 3, k), 0], mix(68, 57, k), 0.03 * Math.sin(b * 0.8));
    },
  },
  { // One missile
    start: 148.6, blend: 0.6,
    at: (b) => {
      const bb = Math.min(b, 149.985);
      const c = missile(6, bb - 0.06);
      const m = missile(6, bb);
      const p = behind(c, mix(6.5, 4.6, smooth(148.5, 149.8, b)), mix(6.5, 1.1, smoother(148.5, 149.5, b)), mix(1.8, 0.4, smooth(148.4, 149.7, b)));
      return cam(p, [m.pos[0], m.pos[1] * 0.4, m.pos[2] + 12], mix(66, 76, smooth(149, 150, b)));
    },
  },
  { // Blown back onto the ship's tail, high over the canopy, then down into the seat. Never through the hull:
    // it leaves the frame at the bottom before the cockpit comes up around us.
    start: 150.02, blend: 0.2,
    at: (b, w) => {
      const s = shipPose(w);
      const back = mix(15, 0, smoother(150.55, SEAT_FROM + 0.14, b));
      const up = mix(mix(4.6, 2.1, smoother(150.55, 151.1, b)), 0, smoother(SEAT_FROM - 0.12, 151.42, b));
      const x = Math.max(0, b - 150);
      const shake = Math.exp(-x * 6) * 0.6;
      const p = add(s.pos, add(mul(s.basis.f, -back), add(mul(s.basis.u, up), [Math.sin(x * 77) * shake, Math.sin(x * 91) * shake, 0])));
      const c = cam(p, add(s.pos, [0, 1.5, 34]), mix(78, 80, smooth(150.4, 151.4, b)));
      return { ...c, basis: slerpB(c.basis, s.basis, smoother(150.9, 151.45, b)) };
    },
  },
];
/** Where the orbit ends, so the blast starts from the same place. */
function foldEnd(): V3 {
  return shots[13].at(138, 0).pos;
}

/** Number of portals the camera has crossed at song bar b (camera follows the missile with a lag). */
const LAG = 0.1;
export const cameraSpace = (b: number): number => (b < 128.7 || b > 134 ? 0 : PORTALS.filter((p) => b >= p.pass + camDelay(p)).length);
const camDelay = (p: Portal): number => LAG + p.radius * 0; // the camera is on the missile's own path, LAG bars behind
function foldCam(b: number): CamShot {
  const bb = clamp(b, 128.62, 133.93);
  const c = missile(5, bb - LAG); // the camera sits exactly on the path, so it goes through the same hole
  const m = missile(5, bb);
  // Look at the missile, in the space the camera is in.
  let ahead: V3 = m.pos;
  if (m.space > c.space) ahead = throughPortal(PORTALS[c.space], m).pos;
  const up = 1.1 * Math.min(1, ...PORTALS.map((p) => Math.abs(bb - LAG - p.pass) * 6));
  const pos = add(c.pos, [0, up, 0]);
  return cam(pos, add(ahead, mul(c.basis.f, 10)), 92);
}

function rawCamera(b: number): CamShot {
  const w = worldBar(b);
  let i = 0;
  while (i + 1 < shots.length && b >= shots[i + 1].start - shots[i + 1].blend / 2) i++;
  const s = shots[i];
  const cur = s.at(b, w);
  if (i === 0 || s.blend === 0) return cur;
  const k = smoother(s.start - s.blend / 2, s.start + s.blend / 2, b);
  if (k >= 1) return cur;
  const p = shots[i - 1].at(b, w);
  return {
    pos: [mix(p.pos[0], cur.pos[0], k), mix(p.pos[1], cur.pos[1], k), mix(p.pos[2], cur.pos[2], k)],
    basis: slerpB(p.basis, cur.basis, k),
    fov: mix(p.fov, cur.fov, k),
  };
}
// ---- Horizon ----------------------------------------------------------------------------------------
// The shots above say where to look; aiming straight down or whipping round makes "up" flip. So the up
// vector is worked out once at load: it is carried along with the view, through portals too, and eases
// back to the shot's own horizon at no more than ROLL_MAX. The camera stays a pure function of time.
const ROLL_MAX = (150 * Math.PI) / 180; // rad/s, under the brief's 180 degrees
const ROLL_ACC = (900 * Math.PI) / 180;
const UP_FROM = 95;
const UP_STEP = 1 / 360; // bars, 240 a second
const UP_COUNT = Math.round((152.3 - UP_FROM) / UP_STEP);
const EYE_ENTRY = 120; // through the pupil: a new place, so a new horizon
const upTrack = (() => {
  const out = new Float32Array(UP_COUNT * 3);
  let up: V3 = [0, 1, 0];
  let rate = 0;
  let space = 0;
  const dt = UP_STEP * BAR;
  for (let i = 0; i < UP_COUNT; i++) {
    const b = UP_FROM + i * UP_STEP;
    const { f, u: want } = rawCamera(b).basis;
    const s = cameraSpace(b);
    if (i === 0 || (b >= EYE_ENTRY && b - UP_STEP < EYE_ENTRY)) {
      up = want;
      rate = 0;
    } else if (s > space) up = xform(PORTALS[space].b.basis, xform(invB(PORTALS[space].a.basis), up));
    space = s;
    const along = up[0] * f[0] + up[1] * f[1] + up[2] * f[2];
    const carry = norm(sub(up, mul(f, along)));
    const side = cross(f, carry);
    const off = Math.atan2(want[0] * side[0] + want[1] * side[1] + want[2] * side[2], want[0] * carry[0] + want[1] * carry[1] + want[2] * carry[2]);
    rate += clamp(clamp(off * 7, -ROLL_MAX, ROLL_MAX) - rate, -ROLL_ACC * dt, ROLL_ACC * dt);
    up = norm(add(mul(carry, Math.cos(rate * dt)), mul(side, Math.sin(rate * dt))));
    out.set(up, i * 3);
  }
  return out;
})();
export function camera(b: number): CamShot {
  const c = rawCamera(b);
  // In the seat the view belongs to the ship.
  const free = smooth(104.8, 104.95, b) * (1 - smooth(151.15, 151.36, b));
  if (free <= 0) return c;
  const x = clamp((b - UP_FROM) / UP_STEP, 0, UP_COUNT - 1.001);
  const i = Math.floor(x);
  const b0 = UP_FROM + i * UP_STEP, b1 = b0 + UP_STEP;
  // Never blend across a portal or the pupil.
  const cut = cameraSpace(b0) !== cameraSpace(b1) || (b0 < EYE_ENTRY && b1 >= EYE_ENTRY);
  const after = cameraSpace(b) === cameraSpace(b1) && (b >= EYE_ENTRY) === (b1 >= EYE_ENTRY);
  const k = cut ? (after ? 1 : 0) : x - i;
  const { f, u } = c.basis;
  const at = (n: number): number => mix(u[n], mix(upTrack[i * 3 + n], upTrack[i * 3 + 3 + n], k), free);
  const r = norm(cross([at(0), at(1), at(2)], f));
  return { ...c, basis: { r, u: cross(f, r), f } };
}
/** True while the camera sits in the pilot's seat. */
export const inCockpit = (b: number): boolean => b < 105.0 || b > SEAT_FROM;
export { TAU, cross, hash, step01 };
