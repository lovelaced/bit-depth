// Shipyard tools for the warship: bones, materials, and armor plates cut from polygons.
// Ship space: the core at the origin, bow toward -z, x to the right of someone facing the bow.
import { MeshBuilder } from '../../meshes/mesh.ts';
import type { Attr } from '../../meshes/mesh.ts';
import { add, cross, dot, mul, norm, sub, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { PEEL } from './cells.ts';
import { Rand } from './rand.ts';

/** GUN + 2i is the housing of gun i (it aims), GUN + 2i + 1 its spinning barrels. Guns 0, 1 left, 2, 3 right. */
export const BONE = {
  HULL: 0, PROW: 1, CANNON: 2, POD: 3, LENS: 4, LID_T: 5, LID_B: 6, WING_L: 7, CLAW_L: 8, WING_R: 9, CLAW_R: 10, SPUR_R: 11,
  GUN: 12, FIN: 20, ORBIT: 21, WORLD: 22,
} as const;
export const BONES = 23;

/** Numbers understood by arena_plates.wgsl. */
export const MAT = { PLAIN: 0, ARMOR: 1, HAZARD: 2, LAMP: 3, LENS: 4, WELL: 5, PIPE: 6, DARK: 7, VENT: 8, WINDOWS: 9, STEEL: 10, ENGINE: 11, TUBE: 12 } as const;

export interface Plate {
  bone: number;
  pos: V3; // on the bone
  basis: Basis;
  home: number; // wall cell it is torn from
  homeS: number;
  homeT: number;
  size: number;
  seed: number;
  kind: 'armor' | 'slat' | 'gill' | 'petal' | 'pipe' | 'cradle' | 'shell' | 'frame';
  /** The module it belongs to: arrives, and is shot off, as one. */
  mod: string;
  k: number; // index within its kind
  side: number; // -1 left, 1 right, 0 middle
  /** Bar on which this part locks into place, and the way its module comes in. */
  lock: number;
  from: V3;
  /** Hinge for parts that open: a point relative to pos, and the axis they turn about. */
  hinge?: V3;
  axis?: V3;
}

export interface WarshipMesh {
  vertices: ArrayBuffer;
  plateIds: Uint32Array;
  count: number;
  plates: Plate[];
}

type Opt = Partial<Plate> & { gap?: number; bevel?: number; edge?: Attr };

export class Yard {
  readonly mb = new MeshBuilder();
  readonly plates: Plate[] = [];
  readonly rnd = new Rand(77);
  private ids: number[] = [];
  /** Defaults for every part added next: set once per module. */
  module: Partial<Plate> = {};

  /** Add a part. `draw` works in the part's own space. */
  part(bone: number, pos: V3, basis: Basis, size: number, draw: (m: MeshBuilder) => void, over: Partial<Plate> = {}): number {
    const id = this.plates.length;
    const before = this.mb.count;
    draw(this.mb);
    for (let i = before; i < this.mb.count; i++) this.ids.push(id);
    this.plates.push({
      bone, pos, basis, size, seed: this.rnd.next(),
      home: PEEL[this.rnd.int(256)], homeS: this.rnd.range(0.2, 0.8), homeT: this.rnd.range(0.2, 0.8),
      kind: 'armor', mod: '', k: 0, side: Math.abs(pos[0]) < 0.5 ? 0 : Math.sign(pos[0]), lock: 105, from: [0, 0, 1], ...this.module, ...over,
    });
    return id;
  }

  /** A thick plate with a beveled rim. `pts` is its outer face, `inside` a point on the ship's side of it. */
  armor(bone: number, pts: readonly V3[], th: number, inside: V3, at: Attr, o: Opt = {}): number {
    const c = mul(pts.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / pts.length);
    const newell = (q: readonly V3[]): V3 => {
      let n: V3 = [0, 0, 0];
      for (let i = 0; i < q.length; i++) n = add(n, cross(sub(q[i], c), sub(q[(i + 1) % q.length], c)));
      return norm(n);
    };
    const P = dot(newell(pts), sub(c, inside)) < 0 ? [...pts].reverse() : [...pts];
    const n = newell(P);
    const e = sub(P[1], P[0]), e2 = sub(P[2], P[1]);
    const u = norm(Math.hypot(...e) > Math.hypot(...e2) ? e : e2);
    const v = cross(n, u);
    const gap = o.gap ?? 0.16, bev = o.bevel ?? 0.38;
    const size = Math.max(...P.map((p) => Math.hypot(...sub(p, c))));
    // Shrink along the edges' own normals, so gaps between neighbors are even.
    const inset = (d: number, down: number): V3[] => P.map((p, i) => {
      const a = norm(sub(p, P[(i + P.length - 1) % P.length])), b = norm(sub(P[(i + 1) % P.length], p));
      const na = cross(n, a), nb = cross(n, b); // both point inward
      const k = Math.max(0.35, 1 + dot(na, nb));
      return add(sub(p, c), add(mul(add(na, nb), Math.min(d / k, size * 0.45)), mul(n, -down)));
    });
    const edge: Attr = o.edge ?? { ...at, mat: MAT.STEEL, albedo: Math.min(1, (at.albedo ?? 0.5) * 1.35), gloss: 0.6 };
    const F = inset(gap + bev, 0), M = inset(gap, bev * 0.8), B = inset(gap + th * 0.35, th);
    const uv = (p: V3): [number, number] => [dot(p, u) + 40, dot(p, v) + 40]; // meters
    return this.part(bone, c, ypr(0, 0), size, (m) => {
      for (let i = 1; i + 1 < F.length; i++) m.tri(F[0], F[i], F[i + 1], at, [uv(F[0]), uv(F[i]), uv(F[i + 1])]);
      for (let i = 1; i + 1 < B.length; i++) m.tri(B[0], B[i + 1], B[i], { ...at, mat: MAT.DARK, albedo: 0.3 });
      for (let i = 0; i < F.length; i++) {
        const j = (i + 1) % F.length;
        m.quad(M[i], M[j], F[j], F[i], edge);
        m.quad(B[i], B[j], M[j], M[i], { ...edge, albedo: (edge.albedo ?? 0.6) * 0.55 });
      }
    }, o);
  }

  /** Armor over a loft: one plate per cell between neighboring rings. `at` may return null for an opening. */
  skin(bone: number, rings: readonly (readonly V3[])[], th: number, at: (r: number, i: number) => Attr | null, o: Opt | ((r: number, i: number) => Opt) = {}, closed = true): void {
    const mid = rings.map((q) => mul(q.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / q.length));
    for (let r = 0; r + 1 < rings.length; r++) {
      const A = rings[r], B = rings[r + 1];
      const inside = mul(add(mid[r], mid[r + 1]), 0.5);
      for (let i = 0; i < A.length - (closed ? 0 : 1); i++) {
        const j = (i + 1) % A.length;
        const a = at(r, i);
        if (!a) continue;
        const q = [A[i], A[j], B[j], B[i]].filter((p, k, all) => Math.hypot(...sub(p, all[(k + 1) % all.length])) > 0.25);
        if (q.length >= 3) this.armor(bone, q, th, inside, a, typeof o === 'function' ? o(r, i) : o);
      }
    }
  }

  /** The dark structure under the armor, as one piece. */
  frame(bone: number, rings: readonly (readonly V3[])[], shrink: number, over: Partial<Plate> = {}): void {
    const all = rings.flat();
    const c = mul(all.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / all.length);
    const R = rings.map((q) => {
      const m = mul(q.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / q.length);
      return q.map((p) => {
        const d = sub(p, m), l = Math.hypot(...d) || 1;
        return sub(add(m, mul(d, Math.max(0.2, (l - shrink) / l))), c);
      });
    });
    this.part(bone, c, ypr(0, 0), 20, (m) => m.loft(R, { ramp: RAMP.SLATE, mat: MAT.DARK, albedo: 0.32 }), { kind: 'frame', ...over });
  }

  done(): WarshipMesh {
    const d = this.mb.build();
    return { vertices: d.vertices, plateIds: Uint32Array.from(this.ids), count: d.count, plates: this.plates };
  }
}
