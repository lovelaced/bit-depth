// Where everything is, as pure functions of time: world time, our ship, the portals, our missiles.
// `b` is song time in bars, `w` is world time in bars. They part only during bullet time.
import { markers } from '../../score/markers.ts';
import { BAR } from '../../timeline.ts';
import { add, clamp, invB, lookAt, mix, mul, mulB, noise1, norm, smooth, smoother, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { ARENA_R } from './cells.ts';
import { EaseTrack, FlowTrack } from './tracks.ts';

export interface Pose {
  pos: V3;
  basis: Basis;
}

// ---- World time -----------------------------------------------------------------------------------
interface Slow {
  from: number;
  to: number; // time snaps back here
  caught: number; // world and song agree again
  tau: number; // how fast the world stops, in bars
  creep: number; // what is left of its speed
}
const CAUGHT: Record<number, number> = { 113: 114, 126.75: 127.5, 138: 139.5, 150: 150.5 };
const SLOWS: readonly Slow[] = [
  ...markers('slow').map((m) => ({ from: m.bar, to: m.bar + m.dur, tau: 0.05, creep: 0.04 })),
  ...markers('freeze').map((m) => ({ from: m.bar, to: m.bar + m.dur, tau: 0.13, creep: 0.01 })),
].map((s) => ({ ...s, caught: CAUGHT[s.to] ?? s.to + 0.5 })).sort((a, b) => a.from - b.from);
const crawl = (s: Slow, b: number): number => s.from + s.tau * (1 - Math.exp(-(b - s.from) / s.tau)) + s.creep * (b - s.from);
/** Song bars to world bars. The world nearly stops, then slams back into step on the marker's last beat. */
export function worldBar(b: number): number {
  for (const s of SLOWS) {
    if (b < s.from) return b;
    if (b < s.to) return crawl(s, b);
    if (b < s.caught) {
      const a = crawl(s, s.to);
      const span = s.caught - s.to;
      const x = (b - s.to) / span;
      return a + span * x + (s.caught - a - span) * (1 - (1 - x) ** 3);
    }
  }
  return b;
}
/** The other way round. What the hero does in bullet time runs on this clock. */
export function songBar(w: number): number {
  const s = SLOWS.find((q) => w > q.from && w < q.caught);
  if (!s) return w;
  let lo = s.from, hi = s.caught;
  for (let i = 0; i < 34; i++) {
    const m = (lo + hi) / 2;
    if (worldBar(m) < w) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}
/** 1 while time crawls, 0 otherwise. */
export const slowness = (b: number): number => Math.max(0, ...SLOWS.map((s) => smooth(s.from, s.from + 0.1, b) * (b < s.to ? 1 : 0)));
/** World time in seconds for song time in seconds. Equal to song time outside the fight. */
export const arenaWorld = (t: number): number => worldBar(t / BAR) * BAR;

// ---- The way out ----------------------------------------------------------------------------------
/** Tunnel mouth behind the warship. Forward points out of the chamber. */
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
  [124, -24, -38, -52], [125, -4, -50, -50], [126, 27, -52, -40], [126.55, 45, -33, -44], [127.0, 55, -4, -47], [127.5, 52, 13, -48],
  // geometry phase
  [128.5, 34, 8, -52], [130, 10, 2, -62], [132, -9, -4, -67], [134, -17, 1, -66], [134.4, -17.4, 1, -66.2],
  [138.4, -10, -9, -74], [139.5, -9, -8, -79], [142, -7, -6, -76], [146, -2.5, -3, -67], [148, 0, 0, -60],
  // the last run, straight through the ribs and out
  [149, 0, 0, -52], [150, 0, 0, -36], [150.5, 0, -1.6, -20], [151, 0, -2.2, 14], [151.5, 0, -1.4, 52.6], [152, 0, -1.4, 86],
], 1);
/** The last keys run at about 45 m/s. handoff.ts takes over from them during bar 151. */
export const shipPos = (w: number): V3 => SHIP.v3(w);
const AIM = new EaseTrack([[104.9, 1], [105.0, 1], [108, 1], [109, 0.7], [115, 0.8], [116, 1], [123, 1], [124, 0], [126.4, 0], [127.2, 1], [152, 1]]);
export const shipVel = (w: number): V3 => mul(sub(shipPos(w + 0.02), shipPos(w - 0.02)), 1 / (0.04 * BAR));
const shipDir = (w: number): V3 => {
  const v = shipVel(w);
  const p = shipPos(w);
  const toShip: V3 = w > 147.5 ? [0, -p[1] * 0.02, 1] : norm(sub([0, mix(0, 6, smooth(107, 109, w)), 0], p));
  const a = AIM.at(w);
  const vn = norm(v);
  return norm([mix(vn[0], toShip[0], a), mix(vn[1], toShip[1], a), mix(vn[2], toShip[2], a)]);
};
/** Barrel rolls: start, end (song bars), turns. They run on song time, so in bullet time only we keep turning. */
const ROLLS: readonly (readonly [number, number, number])[] = [
  [108.62, 109.0, 1], [111.15, 111.55, -1], [112.42, 113.02, 1.5], [114.1, 114.5, -1], [122.35, 122.8, 1], [124.75, 125.15, -1], [126.2, 126.78, 1], [131.05, 131.5, -1],
  [138.55, 138.95, 1], [139.3, 139.7, -1], [140.7, 141.05, 1], [143.2, 143.6, -1],
];
function barrel(w: number): number {
  const b = songBar(w);
  let a = 0;
  for (const [t0, t1, n] of ROLLS) a += Math.PI * 2 * n * smoother(t0, t1, b);
  // The half turn at 113 is the hit. It rights itself afterward.
  return a + Math.PI * smoother(113.0, 113.7, b);
}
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
  roll += tumble[2] + hov[2] + barrel(w);
  return { pos, basis: mulB(flat, ypr(tumble[0] + hov[0], tumble[1] + hov[1], roll)) };
}
/** Every step is one hit you can see: shockwave, laser bolt, missile, the big blast, the last run. */
export const HIT_US = { bolt: worldBar(113), missile: 125.86 } as const;
export const shipDamage = (w: number): number =>
  0.2 * smooth(105, 105.05, w) + 0.2 * smooth(HIT_US.bolt, HIT_US.bolt + 0.03, w) + 0.2 * smooth(HIT_US.missile, HIT_US.missile + 0.04, w)
  + 0.25 * smooth(134.12, 134.2, w) + 0.05 * smooth(150.6, 150.7, w);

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
/** Where our missile and the great plasma ball meet on bar 134. */
export const MEET: V3 = [3, -9, -45];
export const PORTALS: readonly Portal[] = [
  { open: 128.6, close: 130.2, pass: 129.6, a: outward(P1A, START), b: facing(P1B, [0, 6, -6]), radius: 8 },
  { open: 130.4, close: 132.0, pass: 131.25, a: outward(P2A, [8, 6, -8]), b: facing(P2B, [0, 4, -20]), radius: 8 },
  { open: 132.1, close: 133.7, pass: 132.75, a: outward(P3A, [-4, 8, -20]), b: facing(P3B, MEET), radius: 8 },
];
/** Three mirror planes sweep in and fold the room shut: normal and distance at song bar b. */
const PLANES: readonly (readonly [V3, number, number])[] = [
  [norm([0.82, 0.35, 0.28]), 128, 57], [norm([-0.62, 0.62, 0.42]), 130, 52], [norm([0.15, -0.9, 0.4]), 132, 47],
];
export const foldPlanes = (b: number, w: number): { n: V3; d: number }[] => PLANES.map(([n, at, dist]) => {
  const k = (b <= at ? 0 : smoother(0, 0.85, b - at)) * (1 - smooth(134.32, 135.4, w)); // the blast on bar 138 throws the room open again
  return { n, d: k <= 0.001 ? 1000 : mix(104, dist, k) };
});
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
/** What our missiles are after, on the warship at rest. */
export const TARGETS = { wing: [25, 8.5, -6] as V3, hood: [-5, 15, -14] as V3, claw: [38, 10, -12] as V3 };
/** The double lasers catch our first missile here. */
export const SHOT_DOWN = markers('shotdown')[0].bar;
const W113 = worldBar(113), W126 = worldBar(126.75);
const MISSILES: readonly MissileDef[] = [
  { fire: 102, hit: 103, curl: 0, path: new FlowTrack([[102, ...from(102)], [102.25, 0, -0.45, -40.5], [103, 0, 0, -6]], 1) },
  // Rides at the lens, and is shot to pieces by both sides at once.
  { fire: 108, hit: SHOT_DOWN, curl: 0.5, path: new FlowTrack([[108, ...from(108)], [108.35, -6, -6, -57], [108.9, 6, -3, -50], [109.35, 13, 7, -41], [SHOT_DOWN, 9, 12, -31]], 1) },
  // Round the back, past the engines, and into the right wing.
  { fire: 110, hit: W113, curl: 0.6, path: new FlowTrack([[110, ...from(110)], [110.35, -34, 16, -38], [110.8, -40, 27, 4], [111.2, -12, 22, 46], [111.6, 26, 12, 46], [112, 60, 10, 26], [112.3, 58, 12, -6], [W113, ...TARGETS.wing]], 1) },
  { fire: 113.5, hit: 115.5, curl: 0.35, path: new FlowTrack([[113.5, ...from(113.5)], [113.9, 34, -10, -50], [114.4, 41, 6, -42], [114.9, 24, 23, -38], [115.25, 6, 22, -28], [115.5, ...TARGETS.hood]], 1) },
  { fire: W126, hit: 127.5, curl: 0.2, path: new FlowTrack([[W126, ...from(W126)], [126.75, 50, -26, -44], [127.15, 50, -4, -32], [127.5, ...TARGETS.claw]], 1) },
  { fire: 128.5, hit: 134, curl: 0.25, path: new FlowTrack([[128.5, ...START], [129, ...P1A]], 1) }, // flown on LEGS instead
  // The last one runs on song time: it keeps going while everything around it hangs still.
  { fire: 148, hit: worldBar(150), curl: 0, path: new FlowTrack([[148, ...from(148)], [148.4, 0, -0.8, -54], [149, 0, -0.6, -40], [149.6, 0, 0, -18], [150, 0, 0, -4.6]], 1) },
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
    leg(p1.pass, p1.b.pos, p2.pass, p2.a.pos, p1.b.basis.f, p2.a.basis.f, [22, 9, -24]),
    leg(p2.pass, p2.b.pos, p3.pass, p3.a.pos, p2.b.basis.f, p3.a.basis.f, [0, 0, -18]),
    leg(p3.pass, p3.b.pos, 134, MEET, p3.b.basis.f, norm(sub(MEET, P3B)), [0, 0, 0]),
  ];
})();

const missilePos = (i: number, w: number): { pos: V3; space: number } => {
  const m = MISSILES[i];
  let pos: V3;
  let space = 0;
  if (i === 5) {
    while (space < LEGS.length - 1 && w >= LEGS[space].t1) space++;
    pos = LEGS[space].path.v3(w);
  } else pos = m.path.v3(i === 6 ? songBar(w) : w);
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
  const dw = i === 6 && w > 149.4 && w < 150.5 ? 0.0006 : 0.012;
  const c = missilePos(i, w + dw);
  const d = missilePos(i, w - dw);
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
/** Where our missiles end. */
export const BLASTS: readonly Blast[] = [
  { bar: 103, pos: [0, 0, -6], size: 1.2 },
  { bar: SHOT_DOWN, pos: MISSILES[1].path.v3(SHOT_DOWN), size: 1.3 },
  { bar: W113, pos: TARGETS.wing, size: 3 },
  { bar: 115.5, pos: TARGETS.hood, size: 3.4 },
  { bar: 127.5, pos: TARGETS.claw, size: 4 },
  { bar: 134, pos: MEET, size: 7 },
  { bar: MISSILES[6].hit, pos: [0, 0, -4], size: 6 },
];
