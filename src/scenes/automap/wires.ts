// What the ships in the fall are made of: a plain solid built on the ship's key points, the full model, the
// cockpit, and the lines along their edges. Also the reactor chamber as the last screen shows it.
import { add, cross, dot, len, mix, mul, norm, sub } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { MAT, Solid } from '../../meshes/build.ts';
import { buildCockpit } from '../../meshes/cockpit_model.ts';
import { SHIP } from '../../meshes/ship.ts';
import { MeshBuilder, VERTEX_STRIDE } from '../../meshes/mesh.ts';
import type { Attr, MeshData } from '../../meshes/mesh.ts';
import { CANOPY, COWL, FIN, GUN, HULL, SHIP_LINES, WING, onWing } from '../../meshes/ship_lines.ts';
import { cells, wallPoint } from '../arena/cells.ts';
import { PIPES } from '../arena/reactor.ts';
import { GLASS } from './nest.ts';

/** Kinds of line. The shader switches them on and off by kind. */
export const WIRE = { MAIN: 0, FINE: 1, DETAIL: 2, COCKPIT: 3, PLUME: 4, LAMP: 5, SCREEN: 6 } as const;
export interface Wires { data: Float32Array; count: number }

// ---- Solids -----------------------------------------------------------------------------------------

/** The ship as a few flat faces that fit the feature edges exactly. */
export function plainShip(): MeshData {
  const b = new Solid();
  const hull: Attr = { ramp: RAMP.HULL, mat: MAT.PLATE, albedo: 0.62, gloss: 0.45, part: 1 };
  const dark: Attr = { ...hull, albedo: 0.34, part: 2 };
  const steel: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.4, gloss: 0.6, part: 3 };
  const trim: Attr = { ramp: RAMP.TRIM, mat: MAT.PLAIN, albedo: 0.7, gloss: 0.5, part: 5 };
  const m = (p: V3, s: number): V3 => [p[0] * s, p[1], p[2]];
  // Fuselage: rings of ten points, right side then left.
  b.skin(HULL.map((h) => {
    const half = [h.keel, h.low, h.high, h.shoulder, h.deck] as const;
    return [...half.map(([x, y]): V3 => [x, y, h.z]), ...[...half].reverse().map(([x, y]): V3 => [-x, y, h.z])];
  }), (_, i) => (i === 0 || i === 8 || i === 9 ? dark : hull));
  // Spine
  const C = CANOPY;
  b.skin([[m(C.sillRear, -1), m(C.roofRear, -1), m(C.roofRear, 1), m(C.sillRear, 1)],
    [[-0.3, 0.4, C.spine[2]], m(C.spine, -1), m(C.spine, 1), [0.3, 0.4, C.spine[2]]],
    [[-0.2, 0.26, C.tail[2]], m(C.tail, -1), m(C.tail, 1), [0.2, 0.26, C.tail[2]]]], hull, false);
  for (const s of [-1, 1]) {
    // Wing, a thin wedge with a painted band
    const cut = [0, WING.band[0], WING.band[1], 1];
    b.skin(cut.map((k) => {
      const t = mix(WING.thick[0], WING.thick[1], k) / 2;
      return [onWing(s, k, 0), onWing(s, k, 0.3, t), onWing(s, k, 1), onWing(s, k, 0.3, -t)];
    }), (r) => (r === 1 ? trim : hull));
    b.cyl([s * GUN.x, GUN.y, GUN.breech], [s * GUN.x, GUN.y, GUN.front], GUN.r, GUN.r, 6, steel);
    b.cyl([s * GUN.x, GUN.y, GUN.front], [s * GUN.x, GUN.y, GUN.muzzle], GUN.barrel, GUN.barrel, 5, steel);
    const fin = (p: readonly [number, number, number, number], w: number): V3[] => [[s * p[0] - w, p[1], p[2]], [s * p[0] + w, p[1], p[2]], [s * p[0] + w, p[1], p[3]], [s * p[0] - w, p[1], p[3]]];
    b.skin([fin(FIN.root, 0.04), fin(FIN.knee, 0.03), fin(FIN.tip, 0.015)], hull);
    b.skin(COWL.map(([z, x0, x1, y1, y0]): V3[] => [[s * x0, y0, z], [s * x1, y0, z], [s * (x1 - 0.07), y1, z], [s * (x0 + 0.04), y1, z]]), (r, i) => (i < 0 && r > 0 ? { ramp: RAMP.SODIUM, albedo: 0.2, emit: 2.4, part: 9 } : hull));
  }
  return b.build();
}

const u8 = (m: MeshData): Uint8Array => new Uint8Array(m.vertices);
const f32 = (m: MeshData): Float32Array => new Float32Array(m.vertices);

/** Copy of a mesh, moved, without the triangles that `drop` names. */
export function trimmed(m: MeshData, move: V3, drop: (tri: V3[], mat: number, damage: number) => boolean): MeshData {
  const bytes = u8(m), f = f32(m);
  const out = new Uint8Array(m.count * VERTEX_STRIDE);
  const o32 = new Float32Array(out.buffer);
  let n = 0;
  for (let t = 0; t + 2 < m.count; t += 3) {
    const tri = [0, 1, 2].map((i): V3 => {
      const q = ((t + i) * VERTEX_STRIDE) / 4;
      return [f[q] + move[0], f[q + 1] + move[1], f[q + 2] + move[2]];
    });
    const o = t * VERTEX_STRIDE;
    if (drop(tri, bytes[o + 25], bytes[o + 30])) continue;
    out.set(bytes.subarray(o, o + 3 * VERTEX_STRIDE), n * VERTEX_STRIDE);
    tri.forEach((p, i) => o32.set(p, ((n + i) * VERTEX_STRIDE) / 4));
    n += 3;
  }
  return { vertices: out.buffer.slice(0, n * VERTEX_STRIDE), count: n };
}

/** Parts that only appear on a damaged ship, and see-through panes. */
const unseen = (mat: number, damage: number): boolean => damage >= 128 || mat === MAT.GLASS || mat === MAT.MAPGLASS || mat === MAT.CRACK || mat === MAT.SPARK || mat === MAT.FLAME;

/** The full model. Seat, pilot and dash are left out: the cockpit mesh takes their place. */
export const fullShip = (m: MeshData): MeshData => trimmed(m, [0, 0, 0], (tri, mat, damage) =>
  unseen(mat, damage) || tri.every((p) => Math.abs(p[0]) < 0.33 && p[1] > SHIP.eye[1] - 0.4 && p[1] < CANOPY.roofFront[1] - 0.03 && p[2] > CANOPY.sillRear[2] + 0.03 && p[2] < CANOPY.sillFront[2] + 0.5));
export const cockpit = (): MeshData => trimmed(buildCockpit(), SHIP.eye, (_, mat, damage) => unseen(mat, damage));

/** The reactor chamber around the origin: blank wall panels, the glass pipes, and the reactor, still dark. */
export function chamber(): MeshData {
  const b = new MeshBuilder();
  const quad = (p: readonly [V3, V3, V3, V3], eye: V3, at: Attr) => {
    const n = cross(sub(p[1], p[0]), sub(p[3], p[0]));
    const q = dot(n, sub(eye, p[0])) < 0 ? [p[0], p[3], p[2], p[1]] : p;
    b.tri(q[0], q[1], q[2], at);
    if (len(sub(p[2], p[3])) > 1e-6) b.tri(q[0], q[2], q[3], at);
  };
  for (const c of cells) {
    // Panels stand a little in front of the real chamber wall, so they can cover it. mat 1 marks them.
    const p = (s: number, t: number): V3 => mul(wallPoint(c.id, s, t), 0.94);
    quad([p(0, 0), p(1, 0), p(1, 1), p(0, 1)], [0, 0, 0], { ramp: RAMP.STEEL, mat: 1, albedo: 0, part: (c.id % 200) + 5 });
  }
  // The glass pipes from the walls to the reactor, with the measures the reactor scene gives them.
  PIPES.forEach(({ dir: f }, k) => {
    const r = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f));
    const u = cross(f, r);
    const tube = (r0: number, z0: number, r1: number, z1: number, part: number) => {
      const at = (j: number, q: number, z: number): V3 => {
        const a = (j / 8) * Math.PI * 2;
        return add(mul(f, z), add(mul(r, Math.cos(a) * q), mul(u, Math.sin(a) * q)));
      };
      for (let j = 0; j < 8; j++) quad([at(j, r0, z0), at(j + 1, r0, z0), at(j + 1, r1, z1), at(j, r1, z1)], at(j + 0.5, 400, (z0 + z1) / 2), { ramp: RAMP.PHOSPHOR, albedo: 0, part });
    };
    const step = (98 - 8.2) / 9;
    for (let i = 0; i < 9; i++) {
      const a = 8.2 + i * step, c = a + step;
      tube(0.95, a + 0.7, 0.95, c - 0.7, 210 + k);
      tube(1.3, a, 1.3, a + 0.8, 230);
      tube(1.3, c - 0.8, 1.3, c, 230);
    }
    tube(2.2, 6.4, 2, 7.2, 231);
    tube(2, 7.2, 1.3, 8.5, 231);
  });
  for (let i = 0; i < 24; i++) {
    const p = (k: number): V3 => [Math.cos((k / 24) * Math.PI * 2) * 6, Math.sin((k / 24) * Math.PI * 2) * 6, 0];
    b.tri(p(i + 1), p(i), [0, 0, 0], { ramp: RAMP.PHOSPHOR, mat: 2, albedo: 0, part: 1 });
  }
  return b.build();
}

// ---- Lines ------------------------------------------------------------------------------------------

/** Edges of a mesh where two faces meet at an angle, or where a face ends. */
export function featureEdges(m: MeshData, shortest: number, flat = 0.93): [V3, V3][] {
  const f = f32(m);
  const bytes = u8(m);
  const key = (p: V3): string => p.map((v) => Math.round(v * 500)).join(',');
  const seen = new Map<string, { a: V3; b: V3; n: V3[]; part: number[] }>();
  for (let t = 0; t + 2 < m.count; t += 3) {
    const p = [0, 1, 2].map((i): V3 => { const q = ((t + i) * VERTEX_STRIDE) / 4; return [f[q], f[q + 1], f[q + 2]]; });
    const n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
    for (let i = 0; i < 3; i++) {
      const a = p[i], b = p[(i + 1) % 3];
      if (len(sub(a, b)) < shortest) continue;
      const ka = key(a), kb = key(b);
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const e = seen.get(k) ?? { a, b, n: [], part: [] };
      e.n.push(n);
      e.part.push(bytes[t * VERTEX_STRIDE + 27]);
      seen.set(k, e);
    }
  }
  return [...seen.values()].filter((e) => e.n.length < 2 || e.n.some((n) => dot(n, e.n[0]) < flat)).map((e) => [e.a, e.b]);
}

/** The color a feature edge takes once the ships have more than one: canopy blue, exhausts orange, guns red, bands yellow. */
function accent(pts: readonly V3[], width: number): number {
  const c = mul(pts.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / pts.length);
  if (Math.abs(c[0]) > 2) return RAMP.TRIM;
  if (pts.every((p) => p[2] < HULL[HULL.length - 1].z - 0.05 && p[1] < 0.6)) return RAMP.SODIUM;
  if (pts.every((p) => Math.abs(p[0]) < 0.5 && p[1] > 0.25 && p[2] > CANOPY.sillRear[2] - 0.05)) return RAMP.COLD;
  if (width <= 0.5 && Math.abs(c[0]) > 1) return RAMP.HAZARD;
  return -1;
}

/** Every line a ship can show. 8 floats each: from, ramp (-1 = the ship's own), to, kind. */
export function shipWires(full: MeshData, inside: MeshData): Wires {
  const out: number[] = [];
  const put = (a: V3, b: V3, ramp: number, kind: number) => out.push(...a, ramp, ...b, kind);
  for (const l of SHIP_LINES) {
    const ramp = accent(l.pts, l.width);
    const p = l.closed ? [...l.pts, l.pts[0]] : l.pts;
    for (let i = 1; i < p.length; i++) put(p[i - 1], p[i], ramp, l.width >= 0.7 ? WIRE.MAIN : WIRE.FINE);
  }
  for (const [a, b] of featureEdges(full, 0.16)) put(a, b, -1, WIRE.DETAIL);
  for (const [a, b] of featureEdges(inside, 0.055)) put(a, b, -1, WIRE.COCKPIT);
  // The pane itself, twice, so the way down is always the clearest thing in the cockpit.
  for (const k of [1, 1.05]) {
    const c = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => add(GLASS.center, add(mul(GLASS.basis.r, x * GLASS.halfW * k), add(mul(GLASS.basis.u, y * (GLASS.halfH + GLASS.halfW * (k - 1))), mul(GLASS.basis.f, -0.014)))));
    c.forEach((p, i) => put(p, c[(i + 1) & 3], k > 1 ? -1 : RAMP.WHITE, WIRE.SCREEN));
  }
  // Exhaust: streaks from the slots. The shader moves their far ends.
  const [z, x0, x1, y1, y0] = COWL[COWL.length - 1];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = s * mix(x0, x1, i / 6), y = i % 2 ? y1 : y0;
      put([x, y, z], [s * mix(x0, x1, 0.5) + (x - s * mix(x0, x1, 0.5)) * 0.25, mix(y0, y1, 0.5), z - 1.5 - 0.5 * (i % 3)], RAMP.SODIUM, WIRE.PLUME);
    }
  }
  // Running lights at the wing tips and fins, a landing light under the nose.
  const lamp = (c: V3, r: number, ramp: number) => {
    for (const d of [[r, 0, 0], [0, r, 0], [0, 0, r], [r * 0.6, r * 0.6, 0], [r * 0.6, -r * 0.6, 0]] as V3[]) put(sub(c, d), add(c, d), ramp, WIRE.LAMP);
  };
  for (const s of [-1, 1]) {
    lamp([s * GUN.x, GUN.y, GUN.breech - 0.1], 0.13, s < 0 ? RAMP.TRIM : RAMP.ACID);
    lamp([s * FIN.tip[0], FIN.tip[1] + 0.06, FIN.tip[3] + 0.15], 0.11, RAMP.WHITE);
  }
  lamp([0, HULL[1].keel[1] + 0.1, HULL[0].z - 0.3], 0.16, RAMP.WHITE);
  const data = Float32Array.from(out);
  return { data, count: data.length / 8 };
}
