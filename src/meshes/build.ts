// Solid-building helpers on top of MeshBuilder. Faces are oriented away from a known inside point,
// so winding can never be wrong, and uv is in meters on a grid shared by every coplanar face.
import { MeshBuilder, add, cross, dot, lerp3, mul, norm, sub } from './mesh.ts';
import type { Attr, V3 } from './mesh.ts';

/** Material ids. 1..199 select layer (id - 1) of the shared materials array; the rest are drawn in the mesh shader. */
export const MAT = {
  PLAIN: 0,
  PLATE: 200, // panel lines, rivets, wear
  VENT: 201,
  HAZARD: 202,
  GLASS: 203, // stippled see-through
  WOOD: 204,
  FABRIC: 205,
  ROCKY: 206,
  NOZZLE: 207,
  ENAMEL: 208,
  KEYS: 209,
  BOOKS: 210,
  TREAD: 211,
  FLAME: 212,
  DRILL: 213, // spiral cutter
  CHEVRON: 214, // center stripe: |uv.x| < 0.13 is painted
  // cockpit only
  PANEL: 220,
  SWITCHES: 221,
  GAUGE: 222,
  DIGITS: 223,
  MAPGLASS: 224,
  LAMP: 225,
  CRACK: 226,
  CABLE: 227,
  SPARK: 228,
  KEYSLOT: 229,
} as const;

/** How a face reacts to instance damage 0..1. Pass the result as Attr.damage. */
export const DMG = {
  /** Blackens once damage passes t. */
  scorch: (t: number): number => (1 + Math.round(t * 62)) / 255,
  /** Disappears once damage passes t. */
  vanish: (t: number): number => (64 + Math.round(t * 63)) / 255,
  /** Appears once damage passes t. */
  appear: (t: number): number => (128 + Math.round(t * 63)) / 255,
};

export type AttrFn = (ring: number, side: number) => Attr | null;

export class Solid extends MeshBuilder {
  /** Convex flat polygon facing away from `inside`. */
  poly(pts: readonly V3[], at: Attr, inside: V3, uv?: readonly (readonly [number, number])[]): this {
    let n: V3 = [0, 0, 0];
    for (let i = 1; i + 1 < pts.length; i++) n = add(n, cross(sub(pts[i], pts[0]), sub(pts[i + 1], pts[0])));
    n = norm(n);
    const c = mul(pts.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / pts.length);
    const flip = dot(n, sub(c, inside)) < 0;
    const P = flip ? [...pts].reverse() : pts;
    const U = uv ? (flip ? [...uv].reverse() : uv) : P.map((p) => planar(p, n));
    for (let i = 1; i + 1 < P.length; i++) this.tri(P[0], P[i], P[i + 1], at, [U[0], U[i], U[i + 1]]);
    return this;
  }

  /** Visible from both sides. */
  sheet(pts: readonly V3[], at: Attr, uv?: readonly (readonly [number, number])[]): this {
    const n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    this.poly(pts, at, add(pts[0], n), uv);
    this.poly(pts, at, sub(pts[0], n), uv);
    return this;
  }

  /** Closed solid through rings of equal length. `at` may vary per face; null leaves a hole. */
  skin(rings: readonly (readonly V3[])[], at: Attr | AttrFn, capA = true, capB = true): this {
    const f: AttrFn = typeof at === 'function' ? at : () => at;
    const mid = rings.map((r) => mul(r.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / r.length));
    for (let r = 0; r + 1 < rings.length; r++) {
      const A = rings[r];
      const B = rings[r + 1];
      const inside = lerp3(mid[r], mid[r + 1], 0.5);
      for (let i = 0; i < A.length; i++) {
        const j = (i + 1) % A.length;
        const a = f(r, i);
        if (a) this.poly([A[i], A[j], B[j], B[i]], a, inside);
      }
    }
    const last = rings.length - 1;
    const ca = capA ? f(0, -1) : null;
    const cb = capB ? f(last, -1) : null;
    if (ca) this.poly(rings[0], ca, lerp3(mid[0], mid[1], 0.5));
    if (cb) this.poly(rings[last], cb, lerp3(mid[last], mid[last - 1], 0.5));
    return this;
  }

  /** Box with chamfered edges along its length, from a to b. w = across, h = along `up`. Full sizes. */
  beam(a: V3, b: V3, w: number, h: number, up: V3, at: Attr, bevel = 0.2, endScale = 1): this {
    const f = norm(sub(b, a));
    const r = norm(cross(up, f));
    const u = cross(f, r);
    const k = Math.min(w, h) * bevel;
    const ring = (c: V3, s: number): V3[] => octagon(w / 2 * s, h / 2 * s, k * s).map(([x, y]) => add(c, add(mul(r, x), mul(u, y))));
    return this.skin([ring(a, 1), ring(b, endScale)], at);
  }

  /** Beveled box: every edge chamfered. */
  bbox(c: V3, h: V3, bevel: number, at: Attr, inner?: Attr): this {
    const k = Math.min(bevel, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9);
    const ring = (z: number, s: number): V3[] => octagon(h[0] - s, h[1] - s, k).map(([x, y]) => [c[0] + x, c[1] + y, c[2] + z]);
    return this.skin([ring(-h[2], k), ring(-h[2] + k, 0), ring(h[2] - k, 0), ring(h[2], k)], (r, i) => (i < 0 && inner ? inner : at) ?? at);
  }

  /** Cylinder or cone with n sides. */
  cyl(a: V3, b: V3, ra: number, rb: number, n: number, at: Attr | AttrFn, capA = true, capB = true, phase = 0.5): this {
    return this.skin([ringAt(a, sub(b, a), ra, n, phase), ringAt(b, sub(b, a), rb, n, phase)], at, capA, capB);
  }

  /** Lathe along an axis: profile of [distance along axis, radius]. */
  lathe(o: V3, axis: V3, prof: readonly (readonly [number, number])[], n: number, at: Attr | AttrFn, capA = true, capB = true, phase = 0.5): this {
    const d = norm(axis);
    return this.skin(prof.map(([z, r]) => ringAt(add(o, mul(d, z)), d, Math.max(r, 1e-4), n, phase)), at, capA, capB);
  }

  /** Inside of a tube: the same profile as lathe, facing the axis. */
  bore(o: V3, axis: V3, prof: readonly (readonly [number, number])[], n: number, at: Attr | AttrFn, phase = 0.5): this {
    const d = norm(axis);
    const f: AttrFn = typeof at === 'function' ? at : () => at;
    const rings = prof.map(([z, r]) => ringAt(add(o, mul(d, z)), d, r, n, phase));
    for (let r = 0; r + 1 < rings.length; r++) {
      const mid = add(o, mul(d, (prof[r][0] + prof[r + 1][0]) / 2));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = f(r, i);
        const c = lerp3(lerp3(rings[r][i], rings[r][j], 0.5), lerp3(rings[r + 1][i], rings[r + 1][j], 0.5), 0.5);
        if (a) this.poly([rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]], a, lerp3(mid, c, 3));
      }
    }
    return this;
  }

  /** Low-poly ball. */
  ball(c: V3, r: V3, n: number, m: number, at: Attr): this {
    const rings: V3[][] = [];
    for (let i = 0; i <= m; i++) {
      const p = (i / m) * Math.PI;
      rings.push(Array.from({ length: n }, (_, k): V3 => {
        const a = ((k + 0.5) / n) * Math.PI * 2;
        const s = Math.max(Math.sin(p), 0.001);
        return [c[0] + r[0] * s * Math.cos(a), c[1] - r[1] * Math.cos(p), c[2] + r[2] * s * Math.sin(a)];
      }));
    }
    return this.skin(rings, at, false, false);
  }

  /** Hanging or curved round cable through points. */
  hose(pts: readonly V3[], r: number, n: number, at: Attr): this {
    const rings = pts.map((p, i) => ringAt(p, sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]), r, n, 0.5));
    return this.skin(rings, at);
  }
}

const planar = (p: V3, n: V3): [number, number] => {
  const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  if (a[1] >= a[0] && a[1] >= a[2]) return [p[0], p[2]];
  if (a[0] >= a[2]) return [p[2], p[1]];
  return [p[0], p[1]];
};

/** Rectangle with cut corners, half-size w x h, corner cut c. */
export const octagon = (w: number, h: number, c: number): [number, number][] => [
  [w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c], [-w + c, -h],
];
export const oct = (cx: number, cy: number, z: number, w: number, h: number, c: number): V3[] =>
  octagon(w, h, c).map(([x, y]): V3 => [cx + x, cy + y, z]);

export function ringAt(c: V3, axis: V3, r: number, n: number, phase: number): V3[] {
  const f = norm(axis);
  const ref: V3 = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const x = norm(cross(ref, f));
  const y = cross(f, x);
  return Array.from({ length: n }, (_, i): V3 => {
    const a = ((i + phase) / n) * Math.PI * 2;
    return add(c, add(mul(x, Math.cos(a) * r), mul(y, Math.sin(a) * r)));
  });
}
