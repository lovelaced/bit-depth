// The mine as the map draws it, and the same mine folded into our ship.
// Built once from the segment graph. Every joint is a real portal, every edge an edge of a real segment.
//
// Map space: meters, x right, y up, z away from the viewer.
import { IDENT, add, clamp, cross, dot, invB, lookAt, mix, mul, mulB, norm, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import type { MineWorld } from '../../world/route.ts';
import type { Quad, Seg } from '../../world/mine.ts';
import { GUN, HULL, SHIP_LINES } from '../../meshes/ship_lines.ts';
import { OVER_FAR, heroPose, overview } from './nest.ts';
import { quatOf } from './quat.ts';

/** HULL: an edge of the ship made of the route. ENGINE, GUN, LAMP, MISSILE: side passages. */
export const RUN = { HULL: 0, ENGINE: 1, GUN: 2, LAMP: 3, MISSILE: 4 } as const;

/** A piece of the route that stays in one piece while the map unfolds. */
export interface Run {
  kind: number;
  joint: number; // first joint
  n: number; // tubes in this run, so n + 1 joints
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
}

export interface Chart {
  runs: Run[];
  tubes: Tube[];
  joints: number;
  /** Raw layout and ship: positions (3 per joint) and orientations (4 per joint). */
  rawP: Float64Array;
  rawQ: Float64Array;
  shipP: Float64Array;
  shipQ: Float64Array;
  /** Ship space, around the ship's long axis, 3 per joint: angle, radius, z. Angles run on without jumps. */
  round: Float64Array;
  /** The cable the mine winds into on the way, 2 per joint: angle, z. Every run is one straight strand. */
  strand: Float64Array;
  /** Place along the route, 0 to 1, per joint. */
  along: Float32Array;
  /** Portal corners in the portal plane, 8 per joint. */
  quad: Float32Array;
  /** Cross-section scale in the ship. */
  section: Float32Array;
  /** Frame of every segment in raw map space, by segment id. */
  frames: { pos: V3; basis: Basis }[];
  /** Rotation from the mine's own axes into map space. */
  tilt: Basis;
  /** Middle of the mine in map space. */
  center: V3;
  /** The folded ship on the map: map = at + basis * (ship space) * scale. */
  ship: { at: V3; basis: Basis; scale: number };
}

/** Height of the ship's long axis, and its two ends. */
export const AXLE_Y = -0.1;
export const TAIL = -2.9;
export const NOSE = 3.5;

const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const lengthOf = (p: readonly V3[]): number => p.reduce((s, q, i) => (i ? s + dist(p[i - 1], q) : 0), 0);

/** n + 1 points along a polyline. Every corner stays a corner, so n has to be at least its number of edges. */
function along(c: readonly V3[], n: number): V3[] {
  const edges = c.length - 1;
  const len = Array.from({ length: edges }, (_, i) => dist(c[i], c[i + 1]));
  const total = len.reduce((a, b) => a + b, 0);
  const share = len.map((l) => Math.max(1, Math.floor((l / total) * n)));
  for (let left = n - share.reduce((a, b) => a + b, 0); left !== 0; left -= Math.sign(left)) {
    let best = 0;
    let score = -Infinity;
    for (let i = 0; i < edges; i++) {
      const q = left > 0 ? len[i] / share[i] : share[i] > 1 ? -len[i] / share[i] : -Infinity;
      if (q > score) { score = q; best = i; }
    }
    share[best] += Math.sign(left);
  }
  const out: V3[] = [c[0]];
  for (let i = 0; i < edges; i++) for (let k = 1; k <= share[i]; k++) out.push(lerp(c[i], c[i + 1], k / share[i]));
  return out;
}

interface Chain { ids: number[]; kind: number; pts: readonly V3[]; closed: boolean; scale: number }

/**
 * The ship's main edges as one long tour. The access doors sit early on the route, so it starts where the
 * camera looks in bar 92: along the near side of the hull, around that wing, over its gun. After that each
 * edge starts near the point where the last one ended.
 */
function tour(): { pts: V3[]; closed: boolean }[] {
  const slots = (p: readonly V3[]): boolean => p.every((q) => q[2] < HULL[HULL.length - 1].z - 0.05 && q[1] < 0.6);
  const left = SHIP_LINES.filter((l) => l.width >= 0.7 && !(l.closed && slots(l.pts)))
    .map((l) => ({ pts: l.closed ? [...l.pts, l.pts[0]] : [...l.pts], closed: l.closed }))
    .filter((l) => lengthOf(l.pts) > 0.9);
  const middle = (l: { pts: V3[] }): number => l.pts.reduce((s, p) => s + p[0], 0) / l.pts.length;
  const first = left.filter((l) => lengthOf(l.pts) > 4.5 && Math.max(...l.pts.map((p) => p[0])) > 0.9 && Math.max(...l.pts.map((p) => p[1])) < 0.6)
    .sort((a, b) => middle(a) - middle(b));
  const out: { pts: V3[]; closed: boolean }[] = [];
  let at: V3 = [0, 0, 4];
  while (left.length) {
    let best = left[0];
    let flip = false;
    let near = Infinity;
    for (const l of first.length ? [first.shift()!] : left) {
      for (const f of [false, true]) {
        const d = dist(at, f ? l.pts[l.pts.length - 1] : l.pts[0]);
        if (d < near) { near = d; best = l; flip = f; }
      }
    }
    left.splice(left.indexOf(best), 1);
    if (flip) best.pts.reverse();
    out.push(best);
    at = best.pts[best.pts.length - 1];
  }
  return out;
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

  // Turn the layout so the viewer looks down on it, as on a plan, and center it.
  const center: V3 = [0, 0, 0];
  const tilt = invB(ypr(0.2, -0.95));
  const mid = [0, 0, 0];
  for (const id of w.inbound) for (let k = 0; k < 3; k++) mid[k] += frames[id].pos[k] / w.inbound.length;
  const c = xform(tilt, [mid[0], mid[1], mid[2]]);
  const all = frames.map((f) => {
    const p = xform(tilt, f.pos);
    return { pos: [p[0] - c[0] + center[0], p[1] - c[1] + center[1], p[2] - c[2] + center[2]] as V3, basis: mulB(tilt, f.basis) };
  });

  // ---- Who becomes what. The route is cut at bends and wraps the hull; side passages become the machinery. ----
  const edges = tour();
  const total = edges.reduce((a, e) => a + lengthOf(e.pts), 0);
  const route = w.inbound;
  // At this size the corridors keep their real length when the mine unrolls.
  const length = route.slice(1).reduce((a, id) => a + mine.segs[id].len, 0);
  const scale = length / total;
  const free = route.length;
  const count = edges.map((e) => Math.max(e.pts.length - 1, Math.floor((lengthOf(e.pts) / total) * free)));
  for (let rest = free - count.reduce((a, b) => a + b, 0); rest !== 0; rest -= Math.sign(rest)) {
    let best = 0;
    let score = -Infinity;
    edges.forEach((e, i) => {
      const q = rest > 0 ? lengthOf(e.pts) / count[i] : count[i] > e.pts.length - 1 ? -lengthOf(e.pts) / count[i] : -Infinity;
      if (q > score) { score = q; best = i; }
    });
    count[best] += Math.sign(rest);
  }
  const chains: Chain[] = [];
  let at = 0;
  edges.forEach((e, i) => {
    chains.push({ ids: route.slice(at, at + count[i]), kind: RUN.HULL, pts: along(e.pts, count[i]), closed: e.closed, scale: 0.46 });
    at += count[i];
  });

  // 18 side passages of three segments: 8 for the exhausts, 4 for the guns, 4 for the missiles, 2 for the landing light.
  const branches = route.filter((id) => mine.segs[id].side >= 0).map((id) => {
    const list: number[] = [];
    for (let s = mine.segs[id].side; s >= 0; s = mine.segs[s].next) list.push(s);
    return list;
  });
  const ring = (o: V3, r: number, n: number): V3[] => Array.from({ length: n + 1 }, (_, i) => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    return [o[0] + Math.cos(a) * r, o[1] + Math.sin(a) * r, o[2]];
  });
  const tail = HULL[HULL.length - 1].z;
  const slots = SHIP_LINES.filter((l) => l.closed && l.pts.length === 4 && l.pts.every((q) => q[2] < tail - 0.05 && q[1] < 0.6));
  const racks = SHIP_LINES.filter((l) => !l.closed && l.pts.length === 2 && l.width < 0.7 && Math.abs(l.pts[0][0]) > 1 && Math.abs(l.pts[0][0]) < 2);
  const parts: { kind: number; pts: V3[]; closed: boolean; n: number; scale: number }[] = [
    ...slots.map((l) => ({ kind: RUN.ENGINE, pts: along([...l.pts, l.pts[0]], 12), closed: true, n: 4, scale: 0.3 })),
    ...[-1, 1].map((s) => ({ kind: RUN.GUN, pts: ring([s * GUN.x, GUN.y, GUN.front], GUN.r * 1.7, 6), closed: true, n: 2, scale: 0.24 })),
    ...racks.map((l) => ({ kind: RUN.MISSILE, pts: along(l.pts, 6), closed: false, n: 2, scale: 0.4 })),
    { kind: RUN.LAMP, pts: ring([0, HULL[1].keel[1] + 0.1, HULL[0].z - 0.42], 0.24, 6), closed: true, n: 2, scale: 0.22 },
  ];
  let b = 0;
  for (const p of parts) {
    for (let k = 0; k < p.n && b < branches.length; k++, b++) {
      const m = branches[b].length;
      const from = k * 3;
      const pts = m === 3 ? p.pts.slice(from, from + 4) : along(p.pts.slice(from, from + 4), Math.max(3, m));
      chains.push({ ids: branches[b], kind: p.kind, pts, closed: p.closed, scale: p.scale });
    }
  }

  // The folded ship stands so that our first look at it needs only a small turn from the overview.
  // It folds up right where the overview is looking.
  const hero = heroPose(91.4);
  const over = overview(90.9);
  const hub = add(center, add(over.pos, mul(over.basis.f, OVER_FAR)));
  const basis = mulB(mulB(over.basis, ypr(0.3, -0.12, 0.25)), invB(hero.basis));

  // ---- Joints ----
  const joints = chains.reduce((a, q) => a + q.ids.length + 1, 0);
  const F = (n: number) => new Float64Array(joints * n);
  const out: Chart = {
    runs: [], tubes: [], joints, rawP: F(3), rawQ: F(4), shipP: F(3), shipQ: F(4), round: F(3), strand: F(2), along: new Float32Array(joints),
    quad: new Float32Array(joints * 8), section: new Float32Array(joints), frames: all, tilt, center, ship: { at: hub, basis, scale },
  };
  // The pillar hall is cut into wedges 21 m wide. The map draws the corridor we fly around the pillar instead.
  const hall = new Set(mine.pillar);
  const LANE: Quad = [[-3.5, -3.5], [3.5, -3.5], [3.5, 3.5], [-3.5, 3.5]];
  const setQuad = (j: number, id: number, q: Quad) => (hall.has(id) ? LANE : q).forEach((p, i) => out.quad.set(p, j * 8 + i * 2));
  // The yard is a pit 45 m wide. In the ship it is a corridor like the others.
  const yard = 0.17;
  let j0 = 0;
  for (const { ids, kind, pts, closed, scale: section } of chains) {
    const n = ids.length;
    const run = out.runs.length;
    out.runs.push({ kind, joint: j0, n });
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
        door: s.access ? s.doorRamp : -1,
      });
    });
    // Forward along the edge, ceiling away from the middle of the hull.
    for (let i = 0; i <= n; i++) {
      const p = pts[i];
      const prev = pts[i - 1] ?? (closed && pts.length > n ? p : p), next = pts[i + 1] ?? p;
      const away: V3 = [p[0], p[1] - AXLE_Y, 0];
      let fwd = norm(sub(next, prev));
      if (!Number.isFinite(fwd[0]) || Math.hypot(...fwd) < 0.5) fwd = [0, 0, 1];
      let up = sub(away, mul(fwd, dot(away, fwd)));
      if (Math.hypot(...up) < 0.05) up = cross(fwd, [1, 0, 0]);
      const q = lookAt([0, 0, 0], fwd, norm(up));
      const m = xform(basis, mul(p, scale));
      out.shipP.set(add(hub, m), (j0 + i) * 3);
      out.shipQ.set(quatOf(mulB(basis, q)), (j0 + i) * 4);
      const pit = Math.max(...Array.from(out.quad.subarray((j0 + i) * 8, (j0 + i) * 8 + 8), Math.abs)) > 12;
      out.section[j0 + i] = pit ? yard : section;
    }
    // The same points around the ship's long axis.
    let last = 0;
    for (let i = 0; i <= n; i++) {
      const p = pts[i];
      let a = Math.atan2(p[1] - AXLE_Y, p[0]);
      if (i) a -= Math.PI * 2 * Math.round((a - last) / (Math.PI * 2));
      last = a;
      out.round.set([a, Math.hypot(p[0], p[1] - AXLE_Y), p[2]], (j0 + i) * 3);
      const s = mine.segs[ids[Math.min(i, n - 1)]];
      out.along[j0 + i] = clamp(all[s.id] ? (kind === RUN.HULL ? route.indexOf(s.id) : route.findIndex((id) => mine.segs[id].side === ids[0])) / route.length : 0);
    }
    j0 += n + 1;
  }
  strands(out);
  return out;
}

/** Give every run its strand: side by side around the axis in the order of the hull edges they will become. */
function strands(c: Chart): void {
  const TAU = Math.PI * 2;
  const mid = (r: Run, k: number): number => { let s = 0; for (let j = r.joint; j <= r.joint + r.n; j++) s += c.round[j * 3 + k]; return s / (r.n + 1); };
  const wrap = (a: number): number => a - TAU * Math.floor(a / TAU);
  for (const main of [true, false]) {
    const runs = c.runs.filter((r) => (r.kind === RUN.HULL) === main).map((r) => ({ r, a: wrap(mid(r, 0)) })).sort((p, q) => p.a - q.a);
    // Turn the even spacing so that, on average, nobody has far to go.
    let x = 0, y = 0;
    runs.forEach(({ a }, i) => { x += Math.cos(a - (i / runs.length) * TAU); y += Math.sin(a - (i / runs.length) * TAU); });
    const turn = Math.atan2(y, x);
    runs.forEach(({ r }, i) => {
      const own = mid(r, 0);
      let a = turn + ((i + (main ? 0 : 0.5)) / runs.length) * TAU;
      a -= TAU * Math.round((a - own) / TAU);
      const len: number[] = [0];
      for (let j = r.joint; j < r.joint + r.n; j++) {
        const p = j * 3;
        len.push(len[len.length - 1] + Math.hypot(c.shipP[p + 3] - c.shipP[p], c.shipP[p + 4] - c.shipP[p + 1], c.shipP[p + 5] - c.shipP[p + 2]) / c.ship.scale);
      }
      const L = len[len.length - 1];
      const way = c.round[(r.joint + r.n) * 3 + 2] >= c.round[r.joint * 3 + 2] ? 1 : -1;
      const z = Math.min(Math.max(mid(r, 2), TAIL + L / 2), NOSE - L / 2);
      for (let i = 0; i <= r.n; i++) c.strand.set([a, z + way * (len[i] - L / 2)], (r.joint + i) * 2);
    });
  }
}
