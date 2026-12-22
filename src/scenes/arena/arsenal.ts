// Everything the warship fires, worked out once at load from the shot list in score/markers.ts.
// After that, any moment of the fight can be drawn from its time alone.
import { markers } from '../../score/markers.ts';
import { TAU, add, clamp, cross, dot, hash, mix, mul, norm, smooth, sub, xform } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { cells } from './cells.ts';
import { BONE } from './hull.ts';
import { HIT_US, MEET, SHOT_DOWN, foldPlanes, missile, shipPos, shipPose, songBar, worldBar } from './stage.ts';
import { VOLLEYS, cannonMouth, gunMuzzle, onBone, tube } from './stance.ts';
import { FlowTrack } from './tracks.ts';
import { LENS_AT } from './warship.ts';

export const BOLT_SPEED = 165; // meters per bar, 110 a second
const BOLT_LEN = 8;
const HUES = [RAMP.ACID, RAMP.VEIN_A, RAMP.COLD, RAMP.SODIUM, RAMP.VEIN_C, RAMP.PHOSPHOR, RAMP.HAZARD, RAMP.VEIN_B, RAMP.TRIM];
/** Even spread over the color ring, never the same twice in a row. */
const hue = (i: number): number => HUES[(i * 4) % 9];
const len = (v: V3): number => Math.hypot(v[0], v[1], v[2]);
const side = (d: V3): [V3, V3] => {
  const r = norm(cross(Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], d));
  return [r, cross(d, r)];
};

// ---- The room as a target -------------------------------------------------------------------------
export interface WallHit {
  pos: V3; // folded back into the plain room, where the wall's texels live
  at: V3; // where it is seen
  n: V3; // into the room
  dist: number;
}
/** Distance to the wall for a direction from the center. */
const wallAt = (d: V3): { r: number; n: V3 } => {
  let best = cells[0], k = -2;
  for (const c of cells) {
    const q = dot(c.dir, d);
    if (q > k) { k = q; best = c; }
  }
  return { r: best.r / dot(d, best.n), n: mul(best.n, -1) };
};
export function roomHit(p: V3, d: V3, w: number, speed = BOLT_SPEED): WallHit {
  const inside = (s: number): { out: boolean; q: V3; at: V3; fold: V3 | null } => {
    const at = add(p, mul(d, s));
    let q = at;
    let fold: V3 | null = null;
    for (const f of foldPlanes(songBar(w + s / speed), w + s / speed)) {
      const e = dot(q, f.n) - f.d;
      if (e > 0) { q = sub(q, mul(f.n, 2 * e)); fold = f.n; }
    }
    const l = len(q);
    return { out: l > 60 && l > wallAt(mul(q, 1 / l)).r - 0.4, q, at, fold };
  };
  let s = 0;
  while (s < 260 && !inside(s).out) s += 2;
  let lo = Math.max(0, s - 2), hi = s;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (inside(m).out) hi = m; else lo = m;
  }
  const h = inside(lo);
  let n = wallAt(norm(h.q)).n;
  if (h.fold) n = sub(n, mul(h.fold, 2 * dot(n, h.fold)));
  return { pos: h.q, at: h.at, n, dist: lo };
}

// ---- What gets hit ----------------------------------------------------------------------------------
export interface Impact {
  w: number;
  pos: V3; // where it is seen
  n: V3;
  ramp: number;
  kind: 'bolt' | 'missile' | 'ball' | 'plasma' | 'ship';
  size: number;
}
export interface Stain {
  pos: V3; // on the unfolded wall
  r: number;
  w: number;
  ramp: number;
  kind: number; // 0 color, 1 scorch, 2 liquid
}
export const impacts: Impact[] = [];
export const stains: Stain[] = [];
const strike = (h: WallHit, w: number, ramp: number, kind: Impact['kind'], size: number, r: number, stain: number): void => {
  impacts.push({ w, pos: h.at, n: h.n, ramp, kind, size });
  stains.push({ pos: h.pos, r, w, ramp, kind: stain });
};

// ---- Laser bolts --------------------------------------------------------------------------------------
interface Leg {
  p: V3;
  d: V3;
  s0: number; // distance already flown when this leg begins
  length: number;
}
export interface Bolt {
  w: number;
  gun: number;
  ramp: number;
  speed: number;
  legs: Leg[];
  end: number; // world bar of its impact
  quad: boolean;
}
/** Small round doors that a shot leaves and returns through while the room is folded. */
export interface Gate { w: number; pos: V3; n: V3; ramp: number; r: number }
export const gates: Gate[] = [];
const laserIndex = new Map(markers('laser').map((m, i) => [m.bar, i]));
/** Color of a volley, for its muzzle light. */
export const volleyRamp = (bar: number): number => hue((laserIndex.get(bar) ?? 0) + 1);
export const bolts: readonly Bolt[] = VOLLEYS.flatMap((v) => {
  const ramp = volleyRamp(v.bar);
  return v.guns.map((gun): Bolt => {
    const p = gunMuzzle(gun, v.w);
    const seed = Math.round(v.bar * 64) * 8 + v.n * 4 + gun;
    // Lead the ship, then miss it by a little: quads box it in, single guns walk past it.
    let t = 0.25;
    for (let i = 0; i < 3; i++) t = len(sub(shipPos(v.w + t), p)) / BOLT_SPEED;
    let goal = shipPos(v.w + t);
    const [r, u] = side(norm(sub(goal, p)));
    const gap = v.quad ? 4.4 : 3.2 + 3 * hash(seed);
    const a = v.quad ? [2.5, 3.6, 5.6, 0.6][gun] + 0.25 * v.n : (v.n * 2.4 + gun) % TAU;
    if (v.bar === 112.25 && v.n === 1 && gun === 3) { // the one that finds our wing as time returns
      const s = shipPose(HIT_US.bolt);
      goal = add(s.pos, xform(s.basis, [1.6, -0.4, 0]));
      const d = norm(sub(goal, p)), length = len(sub(goal, p));
      impacts.push({ w: HIT_US.bolt, pos: goal, n: mul(d, -1), ramp, kind: 'ship', size: 1.4 });
      return { w: v.w, gun, ramp, speed: length / (HIT_US.bolt - v.w), legs: [{ p, d, s0: 0, length }], end: HIT_US.bolt, quad: true };
    }
    if (v.bar === 109.5) { // both sides converge on our first missile, and catch it on the marker
      const q = missile(1, Math.min(v.w + t, SHOT_DOWN - 0.001)).pos;
      goal = add(q, [(hash(seed + 1) - 0.5) * 5, (hash(seed + 2) - 0.5) * 5, (hash(seed + 3) - 0.5) * 5]);
    } else goal = add(goal, add(mul(r, Math.cos(a) * gap), mul(u, Math.sin(a) * gap)));
    const d = norm(sub(goal, p));
    const h = roomHit(p, d, v.w);
    const legs: Leg[] = [{ p, d, s0: 0, length: h.dist }];
    let end = v.w + h.dist / BOLT_SPEED;
    if (v.bar === 128.25) {
      // Out through one wall, back in through another, from behind the missile we are riding.
      gates.push({ w: end, pos: h.at, n: h.n, ramp, r: 2.6 });
      const from = roomHit([0, 0, 0], norm([-0.5 + 0.3 * hash(seed + 5), 0.05 + 0.4 * hash(seed + 6), -0.8]), end);
      const to: V3 = [52 + 10 * hash(seed + 7), 14 + 8 * hash(seed + 8), 6 + 14 * hash(seed + 9)];
      const d2 = norm(sub(to, from.at));
      const p2 = add(from.at, mul(d2, 0.5));
      const h2 = roomHit(p2, d2, end);
      gates.push({ w: end, pos: from.at, n: from.n, ramp, r: 2.6 });
      legs.push({ p: p2, d: d2, s0: h.dist, length: h2.dist });
      end += h2.dist / BOLT_SPEED;
      strike(h2, end, ramp, 'bolt', 1, 2.6, 0);
    } else strike(h, end, ramp, 'bolt', 1, 2.6, 0);
    return { w: v.w, gun, ramp, speed: BOLT_SPEED, legs, end, quad: v.quad };
  });
});
/** Head and tail of a bolt at world bar w, on whichever legs it is on. */
export function boltAt(b: Bolt, w: number, put: (tail: V3, head: V3) => void): void {
  const s = (w - b.w) * b.speed;
  if (s <= 0) return;
  for (const l of b.legs) {
    const h = clamp(s - l.s0, 0, l.length), t = clamp(s - l.s0 - BOLT_LEN, 0, l.length);
    if (h - t > 0.05) put(add(l.p, mul(l.d, t)), add(l.p, mul(l.d, h)));
  }
}

// ---- Homing missiles ------------------------------------------------------------------------------------
export interface Homer {
  w: number;
  end: number;
  ramp: number;
  path: FlowTrack;
  seed: number;
}
const ROUND = (k: number, n: number): V3 => { // points spread evenly on a sphere
  const y = 1 - (2 * ((k % n) + 0.5)) / n, a = k * 2.39996;
  const q = Math.sqrt(1 - y * y);
  return [Math.cos(a) * q, y, Math.sin(a) * q];
};
export const homers: readonly Homer[] = markers('salvo').flatMap((m, si) => Array.from({ length: m.value }, (_, k): Homer => {
  const seed = si * 100 + k;
  const h = (i: number): number => hash(seed * 11 + i);
  const swarm = m.bar === 126;
  const w0 = worldBar(m.bar + (k / m.value) * m.dur * (swarm ? 0.5 : 1));
  const t = tube(k, w0);
  const ramp = hue(si * 2 + k);
  // How long until it reaches us, and by how much it misses.
  let reach = swarm ? 126.285 + 0.02 * h(0) - w0 : m.bar === 133 ? 0.95 + 0.4 * h(0) : 0.85 + 0.55 * h(0);
  let miss = mul(ROUND(k, m.value), swarm ? 6.5 + 7 * h(1) : 3.2 + 3.4 * h(1));
  const killer = m.bar === 124 && k === 7; // this one does not miss
  if (killer) { reach = HIT_US.missile - w0; miss = [0.4, 0.6, -1.2]; }
  const wa = w0 + reach;
  const near = add(shipPos(wa), miss);
  const D = len(sub(near, t.pos));
  const fan = (k / m.value) * TAU + si;
  const [r, u] = side(norm(sub(near, t.pos)));
  const wide = (swarm ? 0.16 : 0.34) * D * (0.7 + 0.5 * h(2));
  const out = add(mul(r, Math.cos(fan) * wide), mul(u, Math.sin(fan) * wide));
  const at = (q: number, bow: number): V3 => add(add(mul(t.pos, 1 - q), mul(near, q)), mul(out, bow));
  const keys: [number, number, number, number][] = [
    [w0, ...t.pos], [w0 + reach * 0.14, ...add(add(t.pos, mul(t.basis.f, D * 0.1)), mul(out, 0.3))], [w0 + reach * 0.42, ...at(0.36, 1)], [w0 + reach * 0.74, ...at(0.7, 0.62)], [wa, ...near],
  ];
  if (killer) {
    impacts.push({ w: wa, pos: near, n: norm(sub(t.pos, near)), ramp, kind: 'ship', size: 2.6 });
    return { w: w0, end: wa, ramp, path: new FlowTrack(keys, 1), seed };
  }
  // It overshoots, tries to turn, and meets the wall.
  const vel = norm(add(norm(sub(near, at(0.7, 0.62))), mul(ROUND(k * 7 + 3, 40), 0.35)));
  const hit = roomHit(near, vel, wa, 70);
  const end = wa + Math.max(0.05, hit.dist / Math.max(150, D / reach));
  keys.push([mix(wa, end, 0.5), ...add(add(near, mul(vel, hit.dist * 0.5)), mul(ROUND(k * 5 + 1, 30), hit.dist * 0.08))], [end, ...hit.at]);
  strike(hit, end, ramp, 'missile', 2.4 + h(3), 5.5, 1);
  return { w: w0, end, ramp, path: new FlowTrack(keys, 1), seed };
}));
export const homerPos = (m: Homer, w: number): V3 => {
  const p = m.path.v3(w);
  const x = (w - m.w) / (m.end - m.w);
  const k = 1.1 * smooth(0.1, 0.3, x) * (1 - smooth(0.8, 1, x)); // the restless wiggle of something that hunts
  const a = w * 15 + m.seed * 1.7;
  return [p[0] + Math.cos(a) * k, p[1] + Math.sin(a) * k, p[2] + Math.sin(a * 0.7) * k];
};

// ---- Plasma -----------------------------------------------------------------------------------------------
export interface Ball {
  charge: number; // starts to grow
  w: number; // leaves the muzzle
  end: number;
  r: number;
  to: V3;
  seed: number;
}
export const SPLASH_DIR = norm([0.02, -0.3, -0.95]); // the first eye opens here
export const balls: readonly Ball[] = markers('plasma').map((m, i): Ball => {
  const w = worldBar(m.bar);
  const ch = markers('charge')[i];
  const size = (m.value > 0 ? m.value : 1) * 5.6;
  const from = cannonMouth(w);
  const meets = m.bar === 133.25;
  const aim = meets ? MEET : m.bar === 119 ? mul(SPLASH_DIR, 97) : add(shipPos(w + 0.5), [7, -3, 0]);
  const hit = roomHit(from, norm(sub(aim, from)), w, 90);
  const end = w + 0.75; // the sound of it bursting
  if (!meets) strike(hit, end, RAMP.VEIN_A, 'plasma', size, size * 3.4, 2);
  return { charge: worldBar(ch.bar), w, end, r: size, to: meets ? MEET : hit.at, seed: i * 3.7 };
});
export function ballAt(b: Ball, w: number): { pos: V3; r: number } | null {
  if (w < b.charge || w >= b.end) return null;
  if (w < b.w) {
    const k = smooth(b.charge, b.w, w);
    const m = cannonMouth(w);
    return { pos: add(m, mul(norm(sub(b.to, m)), b.r * 0.75 * k)), r: b.r * (0.12 + 0.88 * k ** 1.5) * (1 + 0.05 * Math.sin(w * 60) * k) };
  }
  const x = (w - b.w) / (b.end - b.w);
  const m = cannonMouth(b.w);
  const from = add(m, mul(norm(sub(b.to, m)), b.r * 0.75));
  const k = x * x * 0.35 + x * 0.65; // heavy: it leaves slowly and does not stop
  return { pos: add(mul(from, 1 - k), mul(b.to, k)), r: b.r * (1 + 0.04 * Math.sin(w * 47)) };
}

// ---- Plasma patterns: a ring, a spiral, a ring that folds, a star, two counter-rotating rings, a cross, a corridor ----
export interface Burst {
  bar: number;
  w: number;
  n: number;
  i: number;
  ends: number[];
  ramps: number[];
  axis: V3;
  r: V3;
  u: V3;
  from: V3;
}
const BALL_R = 2.1;
export const burstRadius = (b: Burst, k: number, w: number): number => BALL_R * smooth(0, 0.12, w - b.w) * (1 - smooth(150, 150.3, w)) * (b.i === 4 && k > 7 ? 1.25 : 1);
export function burstBall(b: Burst, k: number, w: number): V3 {
  const x = w - b.w;
  const th = (k / b.n) * TAU;
  const put = (a: number, R: number, z: number): V3 => add(b.from, add(mul(b.axis, z), add(mul(b.r, Math.cos(a) * R), mul(b.u, Math.sin(a) * R))));
  switch (b.i) {
    case 0: return put(th + x * 3.4, 3.5 + 45 * x, 118 * x); // a wheel that rolls over us, with our ship in its hub
    case 1: { // two spiral arms, released from the hub outward
      const a = k >> 1;
      const y = Math.max(0, x - a * 0.045);
      return put((k & 1) * Math.PI + a * 0.62 + y * 4.2, 3 + 50 * y, 46 * y);
    }
    case 2: { // flat in the room: out through one wall and back in through the opposite one
      const R = 5 + 74 * x;
      const a = th + 1.1 * Math.min(x, 1.4);
      const L = 57;
      return put(a, R > L ? R - 2 * L : R, 0);
    }
    case 3: return put(th + 0.5 + x * 1.1, (k % 2 ? 1 : 0.52) * (6 + 44 * x), 10 + 26 * x + (k % 2 ? 0 : 8)); // a five-pointed star
    case 4: return k < 8 ? put((k / 8) * TAU + x * 3.4, 4 + 52 * x, 34 * x) : put(((k + 0.5) / 8) * TAU - x * 3.0, 3 + 30 * x, 54 * x);
    case 5: return put((k % 4) * (TAU / 4) + x * 1.6, (k < 4 ? 1 : 0.55) * (5 + 46 * x), 36 * x);
    default: { // a corridor of twelve around the line of fire, for the last missile to fly down
      const y = Math.min(1, x * 3);
      return put(k * 1.05 + x * 1.2, mix(2, 8.2 + 1.2 * Math.sin(k), y) + Math.max(0, x - 1.05) * 60, (4 + k * 3.1) * Math.min(1, x * 2.2) + x * 5);
    }
  }
}
export const bursts: readonly Burst[] = markers('plasmaburst').map((m, i): Burst => {
  const w = worldBar(m.bar);
  const from = onBone(BONE.HULL, [0, 0, -12], w);
  const axis = i === 2 ? norm([0.3, 0.2, -1]) : i === 3 ? norm([0.25, 0.1, -1]) : i === 6 ? ([0, 0, -1] as V3) : norm(sub(shipPos(w + 0.6), from));
  const [r, u] = side(axis);
  const b: Burst = { bar: m.bar, w, n: m.value, i, ends: [], ramps: [], axis, r, u, from };
  for (let k = 0; k < m.value; k++) {
    const ramp = HUES[(k * (i % 2 ? 2 : 1) + i) % 9];
    b.ramps.push(ramp);
    const at = (q: number): V3 => burstBall(b, k, w + q);
    if (i === 2) {
      // Doors where it leaves and returns, and an end in the middle where all twelve meet.
      const xe = (57 - 5) / 74, x = 1.4;
      for (const e of [xe - 0.001, xe + 0.001]) gates.push({ w: w + xe, pos: at(e), n: norm(sub(from, at(e))), ramp, r: 3.6 });
      impacts.push({ w: w + x, pos: at(x), n: axis, ramp, kind: 'ball', size: 1.6 });
      b.ends.push(w + x);
      continue;
    }
    const out = (q: number): boolean => {
      let p = at(q);
      for (const f of foldPlanes(songBar(w + q), w + q)) {
        const e = dot(p, f.n) - f.d;
        if (e > 0) p = sub(p, mul(f.n, 2 * e));
      }
      const l = len(p);
      return l > 80 && l > wallAt(mul(p, 1 / l)).r - 1.2;
    };
    let x = 0.1;
    while (x < 4 && !out(x)) x += 0.01;
    b.ends.push(w + x);
    if (x < 4) strike(roomHit(at(x - 0.02), norm(sub(at(x - 0.02), at(x - 0.05))), w + x - 0.02, 60), w + x, ramp, 'ball', 2.2, 5, 0);
  }
  return b;
});

// ---- The beam ----------------------------------------------------------------------------------------------
const B = markers('beam')[0];
export const BEAM = { from: worldBar(B.bar), to: worldBar(B.bar + B.dur), points: 48 } as const;
const beamSource = (w: number): V3 => onBone(BONE.HULL, add(LENS_AT, [1.5, -5.4, -3.2]), w);
/** The burned line: a point on the wall for every 1/48 of the beam's time. It hunts the ship but lags
 *  behind, so what it burns is the ship's own path, a moment late. */
export const burn: readonly { pos: V3; at: V3; n: V3; w: number }[] = Array.from({ length: BEAM.points }, (_, i) => {
  const w = mix(BEAM.from, BEAM.to, i / (BEAM.points - 1));
  const p = beamSource(w);
  const goal = add(shipPos(w - 0.13), [0, -3.4 + 2.2 * Math.sin(w * 9), 0]);
  const h = roomHit(p, norm(sub(goal, p)), w, 1e6);
  return { pos: h.pos, at: h.at, n: h.n, w };
});
export function beamAt(w: number): { a: V3; b: V3; n: V3; k: number } | null {
  if (w < BEAM.from || w > BEAM.to + 0.06) return null;
  const x = clamp((w - BEAM.from) / (BEAM.to - BEAM.from)) * (BEAM.points - 1);
  const i = Math.min(BEAM.points - 2, Math.floor(x));
  const p = burn[i], q = burn[i + 1];
  const f = x - i;
  return { a: beamSource(w), b: add(mul(p.at, 1 - f), mul(q.at, f)), n: p.n, k: smooth(BEAM.from, BEAM.from + 0.05, w) * (1 - smooth(BEAM.to, BEAM.to + 0.06, w)) };
}

impacts.sort((a, b) => a.w - b.w);
