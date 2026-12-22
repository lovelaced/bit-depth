// The mine as the map draws it, and the same mine folded into a face.
// Built once from the segment graph. Every joint is a real portal, every edge an edge of a real segment.
//
// Map space: meters, x right, y up, z away from the viewer. It is also the reactor chamber's space, so
// the dive through the left pupil can end in the chamber without a change of coordinates.
import { IDENT, clamp, hash, invB, lookAt, mix, mulB, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import type { MineWorld } from '../../world/route.ts';
import type { Quad, Seg } from '../../world/mine.ts';
import { BROWS, CHEEKS, EYES, NOSE, OUTLINE, lids, mouth } from '../arena/face.ts';
import type { P2 } from '../arena/face.ts';
import { quatOf } from './quat.ts';

/** Meters per face unit. At this size the corridors keep their real length when the mine unrolls. */
export const FACE_UNIT = 130;
/** Straight run of the access shaft between the back of the left pupil and the chamber wall. */
export const SHAFT_SEGS = 10;
export const SHAFT_END = -92;
export const SHAFT_LEN = 130;
export const PUPIL_Z = SHAFT_END - SHAFT_LEN;

export const RUN = { YARD: 0, OUTLINE: 1, LIDS: 2, FEATURE: 3, IRIS: 4, PUPIL: 5 } as const;

/** A piece of the route that stays in one piece while the map unfolds. */
export interface Run {
  kind: number;
  eye: number; // 0, 1 or -1
  joint: number; // first joint
  n: number; // tubes in this run, so n + 1 joints
  /** 0..1, when this run starts to move. */
  delay: number;
}

export interface Tube {
  seg: Seg;
  run: number;
  a: number; // entry joint
  b: number; // exit joint
  first: boolean; // draws its entry ring as well
  /** Route distance at which the ship has seen this tube. */
  seen: number;
  /** 0 on the route, 1.. steps into a side passage. */
  depth: number;
  door: number; // ramp of an access door at its exit, or -1
  order: number; // place along the route, 0..1
}

export interface Chart {
  runs: Run[];
  tubes: Tube[];
  joints: number;
  /** Raw layout, face asleep, face awake: positions (3 per joint) and orientations (4 per joint). */
  rawP: Float64Array;
  rawQ: Float64Array;
  faceP: Float64Array;
  faceQ: Float64Array;
  wakeP: Float64Array;
  wakeQ: Float64Array;
  /** Portal corners in the portal plane, 8 per joint. */
  quad: Float32Array;
  /** Cross-section scale in the face. */
  section: Float32Array;
  /** Frame of every segment in raw map space, by segment id. */
  frames: { pos: V3; basis: Basis }[];
  /** Rotation from the mine's own axes into map space. */
  tilt: Basis;
  /** Middle of the face in map space. */
  center: V3;
  /** Which segments the way out uses, in route order (mouth first). */
  escape: number[];
}

/** Height of the face above its back plane, in face units. */
function relief(x: number, y: number): number {
  const dome = 0.34 * (1 - 0.75 * x * x - 0.4 * (y / 1.2) ** 2);
  const bridge = 0.2 * Math.exp(-((x + 0.05) ** 2) / 0.02) * clamp((0.62 - y) * 1.1) * clamp((y + 0.62) * 3.5);
  const brow = 0.07 * Math.exp(-((y - 0.62) ** 2) / 0.012);
  return dome + bridge + brow;
}
const E0 = EYES[0].center;
const SKIN = relief(E0[0], E0[1]);
export const facePoint = (x: number, y: number, lift = 0): V3 => [
  (x - E0[0]) * FACE_UNIT, (y - E0[1]) * FACE_UNIT, PUPIL_Z - (relief(x, y) - SKIN + lift) * FACE_UNIT,
];

const dist = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** n + 1 points along a polyline. Corners of the polyline stay corners as long as there are enough joints. */
function along(c: readonly P2[], n: number): P2[] {
  const edges = c.length - 1;
  const len = Array.from({ length: edges }, (_, i) => dist(c[i], c[i + 1]));
  const total = len.reduce((a, b) => a + b, 0);
  const out: P2[] = [c[0]];
  if (n < edges) {
    for (let k = 1; k <= n; k++) {
      let s = (total * k) / n;
      let i = 0;
      while (i < edges - 1 && s > len[i]) s -= len[i++];
      const u = Math.min(1, s / len[i]);
      out.push([mix(c[i][0], c[i + 1][0], u), mix(c[i][1], c[i + 1][1], u)]);
    }
    return out;
  }
  // Share the tubes out so every edge gets a whole number of them.
  const share = len.map((l) => Math.max(1, Math.floor((l / total) * n)));
  for (let left = n - share.reduce((a, b) => a + b, 0); left !== 0; left -= Math.sign(left)) {
    let best = -1;
    let score = -Infinity;
    for (let i = 0; i < edges; i++) {
      const q = left > 0 ? len[i] / share[i] : share[i] > 1 ? -len[i] / share[i] : -Infinity;
      if (q > score) { score = q; best = i; }
    }
    share[best] += Math.sign(left);
  }
  for (let i = 0; i < edges; i++) {
    for (let k = 1; k <= share[i]; k++) {
      const u = k / share[i];
      out.push([mix(c[i][0], c[i + 1][0], u), mix(c[i][1], c[i + 1][1], u)]);
    }
  }
  return out;
}
const ring = (c: P2, r: number, a0: number, a1: number, n: number): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = mix(a0, a1, i / n);
    return [c[0] + Math.sin(a) * r, c[1] + Math.cos(a) * r] as P2;
  });

interface Plan {
  kind: number;
  eye: number;
  /** Share of the route, or a fixed list of segments for a side passage. */
  n: number;
  pts(n: number, open: number): P2[];
  closed?: boolean;
  scale: number;
  lift?: number;
  delay: number;
}

export function buildChart(w: MineWorld): Chart {
  const { mine } = w;

  // ---- Where everything really is. Segments hang off each other by transforms alone. ----
  const frames: { pos: V3; basis: Basis }[] = new Array(mine.segs.length);
  const place = (id: number): { pos: V3; basis: Basis } => {
    if (frames[id]) return frames[id];
    const s = mine.segs[id];
    if (s.prev < 0) return (frames[id] = { pos: [0, 0, 0], basis: IDENT });
    const p = place(s.prev);
    const q = xform(p.basis, s.parentPos);
    return (frames[id] = { pos: [p.pos[0] + q[0], p.pos[1] + q[1], p.pos[2] + q[2]], basis: mulB(p.basis, s.parentBasis) });
  };
  mine.segs.forEach((_, i) => place(i));

  // Turn the layout so the viewer looks down on it, as on a plan, and center it on the face.
  const center = facePoint(0, -0.02);
  const tilt = invB(ypr(0.2, -0.95));
  const mid = [0, 0, 0];
  for (const id of w.inbound) for (let k = 0; k < 3; k++) mid[k] += frames[id].pos[k] / w.inbound.length;
  const c = xform(tilt, [mid[0], mid[1], mid[2]]);
  const all = frames.map((f) => {
    const p = xform(tilt, f.pos);
    return { pos: [p[0] - c[0] + center[0], p[1] - c[1] + center[1], p[2] - c[2] + center[2]] as V3, basis: mulB(tilt, f.basis) };
  });

  // ---- Who becomes what. The route is cut at doors and bends; side passages become the eyes. ----
  const crown = OUTLINE[0];
  const loop: P2[] = [...OUTLINE, crown];
  const gap = 0.05;
  loop[0] = [gap, crown[1] + gap * 0.73];
  loop[loop.length - 1] = [-gap, crown[1] + gap * 0.73];
  const lidLoop = (eye: 0 | 1) => (n: number, open: number): P2[] => {
    const h = n >> 1;
    const l = lids(eye, open, h + 1);
    const m = lids(eye, open, n - h + 1);
    // Asleep, both lids lie on one arc. Keep them half a corridor apart so they read as two.
    const part = (p: P2, side: number): P2 => [p[0], p[1] + side * 0.02 * (1 - open)];
    return [...l.upper.map((p) => part(p, 1)), ...m.lower.map((p) => part(p, -1)).reverse().slice(1)];
  };
  const shut = mouth(0);
  const plans: Plan[] = [
    { kind: RUN.OUTLINE, eye: -1, n: 76, pts: (n) => along(loop, n), scale: 1, delay: 0 },
    { kind: RUN.FEATURE, eye: -1, n: 12, pts: (n) => along([...CHEEKS[1]].reverse(), n), scale: 0.62, delay: 0.3 },
    { kind: RUN.LIDS, eye: 1, n: 12, pts: lidLoop(1), scale: 0.62, delay: 0.45, lift: 0.05 },
    { kind: RUN.LIDS, eye: 0, n: 16, pts: lidLoop(0), scale: 0.62, delay: 0.55, lift: 0.05 },
    { kind: RUN.FEATURE, eye: -1, n: 25, pts: (n) => along([...BROWS[0].slice(0, -1), ...NOSE], n), scale: 1, delay: 0.25, lift: 0.03 },
    { kind: RUN.FEATURE, eye: -1, n: 9, pts: (n) => along([...BROWS[1]].reverse(), n), scale: 1, delay: 0.35, lift: 0.03 },
    { kind: RUN.FEATURE, eye: -1, n: 20, pts: (n) => { const h = n >> 1; return [...along(shut.upper, h), ...along([...shut.lower].reverse(), n - h).slice(1)]; }, scale: 0.9, delay: 0.4, lift: 0.04 },
    { kind: RUN.FEATURE, eye: -1, n: 12, pts: (n) => along(CHEEKS[0], n), scale: 0.62, delay: 0.2 },
  ];
  // The mouth is shut: both lips lie on one line, so spread them half a corridor apart.
  const lips = plans[6];
  const lipPts = lips.pts;
  lips.pts = (n, open) => lipPts(n, open).map(([x, y], i) => [x, y + (i <= n >> 1 ? 0.022 : -0.022) * Math.sin(Math.PI * clamp((x + 0.46) / 0.88))] as P2);

  const route = w.inbound;
  const branches = route.filter((id) => mine.segs[id].side >= 0).map((id) => {
    const list: number[] = [];
    for (let s = mine.segs[id].side; s >= 0; s = mine.segs[s].next) list.push(s);
    return { parent: id, list };
  });
  // The yard is a pit 45 m wide. It becomes the small keystone in the notch of the crown.
  const chains: { ids: number[]; plan: Plan }[] = [
    { ids: [route[0]], plan: { kind: RUN.YARD, eye: -1, n: 1, pts: () => [[-gap, crown[1] + gap * 0.73], [gap, crown[1] + gap * 0.73]], scale: 0.24, delay: 0.1 } },
  ];
  const free = route.length - 1;
  const want = plans.reduce((a, p) => a + p.n, 0);
  let at = 1;
  plans.forEach((p, i) => {
    const n = i === plans.length - 1 ? route.length - at : Math.max(4, Math.round((p.n * free) / want));
    chains.push({ ids: route.slice(at, at + n), plan: p });
    at += n;
  });
  // 18 side passages of three segments: 6 and 4 for the viewer's left eye, 5 and 3 for the right.
  const rings: [number, number, number][] = [[RUN.IRIS, 0, 6], [RUN.PUPIL, 0, 4], [RUN.IRIS, 1, 5], [RUN.PUPIL, 1, 3]];
  const total = rings.reduce((a, r) => a + r[2], 0);
  let b = 0;
  for (const [kind, eye, share] of rings) {
    const n = kind === RUN.PUPIL && eye === 1 ? branches.length - b : Math.round((share * branches.length) / total);
    for (let k = 0; k < n && b < branches.length; k++, b++) {
      const e = EYES[eye as 0 | 1];
      const r = kind === RUN.IRIS ? e.iris : e.pupil;
      const A = (k / n) * Math.PI * 2, B = ((k + 1) / n) * Math.PI * 2;
      chains.push({
        ids: branches[b].list,
        plan: { kind, eye, n: 3, pts: (m) => ring(e.center, r, A, B, m), closed: true, scale: kind === RUN.IRIS ? 0.6 : 0.5, delay: 0.5 + 0.3 * hash(b + 3), lift: kind === RUN.IRIS ? 0.0 : 0.0 },
      });
    }
  }

  // ---- Joints ----
  const joints = chains.reduce((a, q) => a + q.ids.length + 1, 0);
  const F = (n: number) => new Float64Array(joints * n);
  const out: Chart = {
    runs: [], tubes: [], joints, rawP: F(3), rawQ: F(4), faceP: F(3), faceQ: F(4), wakeP: F(3), wakeQ: F(4),
    quad: new Float32Array(joints * 8), section: new Float32Array(joints), frames: all, tilt, center, escape: [...w.escape],
  };
  // The pillar hall is cut into wedges 21 m wide. The map draws the corridor we fly around the pillar instead.
  const hall = new Set(mine.pillar);
  const LANE: Quad = [[-3.5, -3.5], [3.5, -3.5], [3.5, 3.5], [-3.5, 3.5]];
  const setQuad = (j: number, id: number, q: Quad) => (hall.has(id) ? LANE : q).forEach((p, i) => out.quad.set(p, j * 8 + i * 2));
  let j0 = 0;
  for (const { ids, plan } of chains) {
    const n = ids.length;
    const run = out.runs.length;
    out.runs.push({ kind: plan.kind, eye: plan.eye, joint: j0, n, delay: plan.delay });
    const first = mine.segs[ids[0]];
    out.rawP.set(all[first.id].pos, j0 * 3);
    out.rawQ.set(quatOf(all[first.id].basis), j0 * 4);
    setQuad(j0, first.id, first.entry);
    ids.forEach((id, k) => {
      const s = mine.segs[id];
      const f = all[id];
      const x = xform(f.basis, s.exitPos);
      const j = j0 + k + 1;
      out.rawP.set([f.pos[0] + x[0], f.pos[1] + x[1], f.pos[2] + x[2]], j * 3);
      out.rawQ.set(quatOf(mulB(f.basis, s.exitBasis)), j * 4);
      setQuad(j, id, s.exit);
      let root = s;
      let depth = 0;
      while (!(root.flags & 128) && root.prev >= 0) { root = mine.segs[root.prev]; depth++; }
      out.tubes.push({
        seg: s, run, a: j - 1, b: j, first: k === 0, seen: root.s0 + (depth ? root.len * 0.5 : 0), depth,
        door: s.access ? s.doorRamp : -1, order: clamp(root.s0 / 2200),
      });
    });
    for (const [open, P, Q] of [[0, out.faceP, out.faceQ], [1, out.wakeP, out.wakeQ]] as const) {
      const pts = plan.pts(n, open);
      const v = pts.map((p) => facePoint(p[0], p[1], plan.lift ?? 0));
      v.forEach((p, i) => {
        const prev = v[i - 1] ?? (plan.closed ? mirrorTangent(pts, plan, i) : p);
        const next = v[i + 1] ?? (plan.closed ? mirrorTangent(pts, plan, i) : p);
        // Forward along the curve, ceiling toward the viewer.
        P.set(p, (j0 + i) * 3);
        Q.set(quatOf(tubeBasis(prev, next)), (j0 + i) * 4);
      });
    }
    for (let i = 0; i <= n; i++) out.section[j0 + i] = plan.scale;
    j0 += n + 1;
  }
  return out;

  /** The neighbor a ring would have if it went on past its end. */
  function mirrorTangent(pts: P2[], plan: Plan, i: number): V3 {
    const e = EYES[plan.eye as 0 | 1].center;
    const q = pts[i];
    const o = i === 0 ? pts[1] : pts[i - 1];
    const step = Math.atan2(o[0] - e[0], o[1] - e[1]) - Math.atan2(q[0] - e[0], q[1] - e[1]);
    const a = Math.atan2(q[0] - e[0], q[1] - e[1]) - step;
    const r = dist(q, e);
    return facePoint(e[0] + Math.sin(a) * r, e[1] + Math.cos(a) * r, plan.lift ?? 0);
  }
}

function tubeBasis(from: V3, to: V3): Basis {
  return lookAt(from, to, [0, 0, -1]);
}

export interface ShaftPart { seg: Seg; z0: number; z1: number; s0: number; s1: number }
/**
 * Straight part of the access shaft, as it lies behind the left pupil. Real segments, laid end to end.
 * The first few flare out to meet the ring of the pupil: s0 and s1 scale their portals.
 */
export function shaft(w: MineWorld): ShaftPart[] {
  const last = w.escape.slice(-SHAFT_SEGS);
  const len = SHAFT_LEN / last.length;
  const flare = (i: number): number => 1 + 1.25 * Math.exp(-i * 0.75);
  return last.map((id, i) => ({ seg: w.mine.segs[id], z0: PUPIL_Z + i * len, z1: PUPIL_Z + (i + 1) * len, s0: flare(i), s1: flare(i + 1) }));
}
