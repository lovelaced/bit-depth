// The Palette Keeper: about 60 m of doors, panels, lamps and girders around a core of raw color.
// Every piece is a rigid plate with a bone, a place on that bone and a home on the chamber wall.
//
//   head    a hard mask with a crown of seven doors
//   shield  the viewer's left: a giant painter's palette built of wall panels, with glowing wells
//   drill   the viewer's right: a mining drill for a hand
//   chest   a cage of ribs around the core. Below it, a spine that tapers to a point.
//
// Keeper space: core at the origin, front toward -z, x to the viewer's right.
import { MeshBuilder } from '../../meshes/mesh.ts';
import type { Attr } from '../../meshes/mesh.ts';
import { TAU, add, clamp, cross, mix, mul, norm, sub, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { CROWN, EYES, OUTLINE, lids } from './face.ts';
import type { P2 } from './face.ts';
import { PEEL } from './cells.ts';
import { Rand } from './rand.ts';

export const BONE = {
  BODY: 0, HEAD: 1, JAW: 2, LIDS_L: 3, LIDS_R: 4, EYE_L: 5, EYE_R: 6, SHIELD: 7,
  ARM: 8, FOREARM: 9, DRILL: 10, RIB_L: 11, RIB_R: 12, TAIL: 13, ORBIT: 14, WORLD: 15, LIDS_L2: 16, LIDS_R2: 17,
} as const;
export const BONES = 18;

export interface Plate {
  bone: number;
  pos: V3; // on the bone
  basis: Basis;
  home: number; // wall cell it is torn from
  homeS: number;
  homeT: number;
  delay: number; // 0..1, order of arrival
  size: number;
  seed: number;
  /** Extra animation: crown doors flare, orbit plates circle. */
  kind: 'fixed' | 'crown' | 'orbit' | 'pipe' | 'cradle' | 'tail' | 'shell';
  k: number; // index within its kind
}

export const HEAD_AT: V3 = [0, 17.5, -3];
export const FACE = 9.4; // meters per face unit
export const SHIELD_AT: V3 = [-24, 1, -7];
export const SHOULDER: V3 = [15, 10, -1];
export const UPPER_ARM = 15;
export const FOREARM_LEN = 12;

// Material numbers understood by arena_plates.wgsl.
export const MAT = { PLAIN: 0, PANEL: 1, DOOR: 2, LAMP: 3, EYE: 4, WELL: 5, PIPE: 6, DARK: 7, TEETH: 8, DRILL: 9, STEEL: 10 } as const;

export interface KeeperMesh {
  vertices: ArrayBuffer;
  plateIds: Uint32Array;
  count: number;
  plates: Plate[];
}

const outerDepth = (x: number, y: number): number => {
  // How far the mask stands forward, in face units. A keel down the middle, cheeks swept back.
  const keel = 0.5 - 0.46 * Math.abs(x) - 0.16 * x * x;
  return keel - 0.1 * y * y - 0.1 * Math.max(0, -y - 0.5) + 0.06 * Math.max(0, y);
};

/** Ear clipping for small simple polygons. */
function triangulate(p: readonly P2[]): [number, number, number][] {
  const idx = p.map((_, i) => i);
  const area = p.reduce((s, a, i) => {
    const b = p[(i + 1) % p.length];
    return s + a[0] * b[1] - b[0] * a[1];
  }, 0);
  if (area < 0) idx.reverse();
  const out: [number, number, number][] = [];
  const cr = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 500) {
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cr(p[a], p[b], p[c]) <= 1e-9) continue;
      if (idx.some((q) => q !== a && q !== b && q !== c && cr(p[a], p[b], p[q]) >= 0 && cr(p[b], p[c], p[q]) >= 0 && cr(p[c], p[a], p[q]) >= 0)) continue;
      out.push([a, b, c]);
      idx.splice(i, 1);
      break;
    }
  }
  out.push([idx[0], idx[1], idx[2]]);
  return out;
}

export function buildKeeper(): KeeperMesh {
  const mb = new MeshBuilder();
  const ids: number[] = [];
  const plates: Plate[] = [];
  const rnd = new Rand(77);

  /** Add a plate. `draw` works in the plate's own space, centered on its origin. */
  const plate = (
    bone: number, pos: V3, basis: Basis, size: number, draw: (m: MeshBuilder) => void,
    over: Partial<Plate> = {},
  ): number => {
    const id = plates.length;
    const before = mb.count;
    draw(mb);
    for (let i = before; i < mb.count; i++) ids.push(id);
    plates.push({
      bone, pos, basis, size, seed: rnd.next(),
      home: PEEL[rnd.int(256)], homeS: rnd.range(0.2, 0.8), homeT: rnd.range(0.2, 0.8),
      delay: rnd.next(), kind: 'fixed', k: 0, ...over,
    });
    return id;
  };

  /** Slab with beveled edges; front is -z. */
  const slab = (m: MeshBuilder, hx: number, hy: number, hz: number, bev: number, at: Attr, edge?: Attr, taper = 1): void => {
    const e = edge ?? { ...at, albedo: (at.albedo ?? 0.6) * 1.25, mat: MAT.STEEL };
    const ring = (x: number, y: number, z: number, k: number): V3[] => [[-x * k, -y, z], [-x, y, z], [x, y, z], [x * k, -y, z]];
    const F = ring(hx - bev, hy - bev, -hz, taper);
    const M = ring(hx, hy, -hz + bev, taper);
    const B = ring(hx, hy, hz, taper);
    m.quad(F[0], F[1], F[2], F[3], at, [[0, 0], [0, 1], [1, 1], [1, 0]]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      m.quad(M[i], M[j], F[j], F[i], e);
      m.quad(B[i], B[j], M[j], M[i], { ...e, albedo: (e.albedo ?? 0.6) * 0.7 });
    }
    m.quad(B[3], B[2], B[1], B[0], { ...at, mat: MAT.DARK, albedo: 0.3 });
  };

  const panelAt = (): Attr => {
    const k = rnd.next();
    const ramp = k < 0.45 ? RAMP.STEEL : k < 0.7 ? RAMP.SLATE : k < 0.88 ? RAMP.RUST : RAMP.ROCK;
    return { ramp, mat: MAT.PANEL, albedo: rnd.range(0.45, 0.7), gloss: 0.35 };
  };

  // ---- Mask -------------------------------------------------------------------------------------
  /** Sheet of mask, given as a polygon in face units. */
  const sheet = (bone: number, poly: P2[], lift: number, thick: number, at: Attr, inset = 0.018, delay = 0.7): void => {
    const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    const pts = poly.map(([x, y]) => {
      const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
      return [x - (dx / l) * inset, y - (dy / l) * inset] as P2;
    });
    const cz = outerDepth(cx, cy) + lift;
    const front = pts.map(([x, y]) => [(x - cx) * FACE, (y - cy) * FACE, -(outerDepth(x, y) + lift - cz) * FACE] as V3);
    plate(bone, [cx * FACE, cy * FACE, -cz * FACE], ypr(0, 0), Math.max(...front.map((p) => Math.hypot(...p))), (m) => {
      const tris = triangulate(pts);
      for (const [a, b, c] of tris) {
        const uv = [a, b, c].map((i) => [pts[i][0] * 1.2 + 0.5, pts[i][1] * 1.2 + 0.5] as P2);
        m.tri(front[c], front[b], front[a], at, [uv[2], uv[1], uv[0]]);
      }
      const back = front.map((p) => [p[0] * 0.96, p[1] * 0.96, p[2] + thick * FACE] as V3);
      const area = pts.reduce((s, a, i) => s + a[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * a[1], 0);
      for (let i = 0; i < front.length; i++) {
        const j = (i + 1) % front.length;
        const [p, q] = area > 0 ? [i, j] : [j, i];
        m.quad(front[p], front[q], back[q], back[p], { ...at, mat: MAT.STEEL, albedo: (at.albedo ?? 0.6) * 0.8 });
      }
    }, { delay });
  };
  const bone = (a: number, ramp: number = RAMP.WHITE): Attr => ({ ramp, mat: MAT.PLAIN, albedo: a, gloss: 0.45 });
  const mir = (p: P2[]): P2[] => p.map(([x, y]) => [-x, y] as P2).reverse();
  // Forehead, two sheets split by a gap.
  const brow: P2[] = [[0.03, 0.66], [0.3, 0.76], [0.62, 0.84], [0.88, 0.64], [0.9, 0.82], [0.62, 1.12], [0.22, 1.18], [0.03, 1.02]];
  sheet(BONE.HEAD, brow, 0.02, 0.22, bone(0.62));
  sheet(BONE.HEAD, mir(brow), 0.02, 0.22, bone(0.66));
  // Heavy brow ridges, dropping toward the nose.
  const ridge: P2[] = [[0.06, 0.46], [0.34, 0.53], [0.64, 0.57], [0.94, 0.44], [0.93, 0.62], [0.62, 0.82], [0.3, 0.73], [0.06, 0.62]];
  sheet(BONE.HEAD, ridge, 0.17, 0.34, bone(0.8));
  sheet(BONE.HEAD, mir(ridge), 0.19, 0.34, bone(0.84));
  // Nose: a long wedge.
  sheet(BONE.HEAD, [[-0.09, 0.5], [0.0, 0.5], [0.0, -0.36], [-0.2, -0.32], [-0.13, -0.1]], 0.2, 0.34, bone(0.86), 0.004);
  sheet(BONE.HEAD, [[0.0, 0.5], [0.09, 0.5], [0.13, -0.1], [0.2, -0.32], [0.0, -0.36]], 0.2, 0.34, bone(0.58), 0.004);
  // Temples and cheeks.
  const temple: P2[] = [[0.76, 0.46], [0.95, 0.44], [0.98, 0.34], [0.86, -0.1], [0.72, 0.02], [0.78, 0.24]];
  sheet(BONE.HEAD, temple, 0.06, 0.3, bone(0.55));
  sheet(BONE.HEAD, mir(temple), 0.06, 0.3, bone(0.6));
  const cheek: P2[] = [[0.16, 0.06], [0.4, 0.1], [0.7, 0.0], [0.85, -0.12], [0.73, -0.5], [0.5, -0.4], [0.24, -0.36], [0.17, -0.12]];
  sheet(BONE.HEAD, cheek, 0.1, 0.32, bone(0.68));
  sheet(BONE.HEAD, mir(cheek), 0.1, 0.32, bone(0.72));
  // Upper lip.
  sheet(BONE.HEAD, [[-0.5, -0.42], [-0.22, -0.38], [0.22, -0.38], [0.5, -0.42], [0.46, -0.6], [0.2, -0.57], [0, -0.6], [-0.2, -0.57], [-0.46, -0.6]], 0.1, 0.3, bone(0.6));
  // Jaw and chin (their own bone, they drop).
  const jawSide: P2[] = [[0.56, -0.5], [0.72, -0.56], [0.44, -1.04], [0.34, -0.8], [0.46, -0.66]];
  sheet(BONE.JAW, jawSide, 0.08, 0.3, bone(0.56));
  sheet(BONE.JAW, mir(jawSide), 0.08, 0.3, bone(0.6));
  sheet(BONE.JAW, [[-0.44, -0.67], [-0.15, -0.7], [0.15, -0.7], [0.44, -0.67], [0.33, -0.86], [0.42, -1.04], [0.2, -1.22], [-0.2, -1.22], [-0.42, -1.04], [-0.33, -0.86]], 0.12, 0.34, bone(0.74));
  // Skull: a dark block behind the mask so nothing shows through.
  plate(BONE.HEAD, [0, 0.8, 1.5], ypr(0, 0), 9, (m) => {
    const ring = (s: number, z: number): V3[] => OUTLINE.map(([x, y]) => [x * FACE * s, y * FACE * s * 0.96, z] as V3);
    m.loft([ring(0.8, -1.2), ring(0.93, 1.5), ring(0.66, 6)].map((r) => [...r].reverse()), { ramp: RAMP.SLATE, mat: MAT.DARK, albedo: 0.16 });
  }, { delay: 0.45 });
  // Teeth: girders of a grate, on both jaws.
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.1;
    const z = -(outerDepth(x, -0.62) + 0.0) * FACE;
    plate(BONE.HEAD, [x * FACE, -0.65 * FACE, z], ypr(0, 0), 1, (m) => slab(m, 0.36, 0.95 - Math.abs(i) * 0.08, 0.45, 0.12, { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.7, gloss: 0.6 }, undefined, 0.45), { delay: 0.8 });
    plate(BONE.JAW, [x * FACE, -0.7 * FACE, z], ypr(0, 0, Math.PI), 1, (m) => slab(m, 0.36, 0.85, 0.45, 0.12, { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.62, gloss: 0.6 }, undefined, 0.45), { delay: 0.8 });
  }
  // Eyes: a lamp each, an iris ring, a pupil, two lids.
  ([0, 1] as const).forEach((e) => {
    const E = EYES[e];
    const at: V3 = [E.center[0] * FACE, E.center[1] * FACE, -(outerDepth(E.center[0], E.center[1]) - 0.06) * FACE];
    const eb = e === 0 ? BONE.EYE_L : BONE.EYE_R;
    const R = E.iris * FACE;
    const disc = (m: MeshBuilder, r0: number, r1: number, z: number, a: Attr, n = 14) => {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
        const p = (r: number, t: number): V3 => [Math.cos(t) * r, Math.sin(t) * r, z];
        if (r0 < 0.001) m.tri([0, 0, z], p(r1, a1), p(r1, a0), a);
        else m.quad(p(r0, a0), p(r0, a1), p(r1, a1), p(r1, a0), a, [[i / n, 0], [(i + 1) / n, 0], [(i + 1) / n, 1], [i / n, 1]]);
      }
    };
    plate(eb, at, ypr(0, 0), R, (m) => {
      disc(m, E.pupil * FACE, R * 0.72, -0.5, { ramp: RAMP.SODIUM, mat: MAT.EYE, emit: 2.6, albedo: 1 });
      disc(m, R * 0.72, R, -0.42, { ramp: RAMP.TRIM, mat: MAT.EYE, emit: 1.1, albedo: 1 });
      disc(m, 0, E.pupil * FACE, -0.55, { ramp: RAMP.SLATE, mat: MAT.DARK, albedo: 0 });
      disc(m, 0, E.pupil * FACE * 0.28, -0.62, { ramp: RAMP.WHITE, mat: MAT.EYE, emit: 3, albedo: 1 }, 6);
    }, { delay: 0.92 });
    const L = lids(e, 1, 7);
    const lidPlate = (b: number, pts: P2[], up: boolean) => {
      const poly: P2[] = up
        ? [...pts, [pts[6][0] + 0.02, pts[6][1] + 0.34], [E.center[0], E.center[1] + 0.5], [pts[0][0] - 0.02, pts[0][1] + 0.34]]
        : [...[...pts].reverse(), [pts[0][0], pts[0][1] - 0.22], [E.center[0], E.center[1] - 0.36], [pts[6][0], pts[6][1] - 0.22]];
      // Lids sit just behind the brow and in front of the lamp.
      const c = E.center;
      const z0 = -(outerDepth(c[0], c[1]) + 0.045) * FACE;
      plate(b, [c[0] * FACE, c[1] * FACE, z0], ypr(0, 0), 3, (m) => {
        for (const [i, j, k] of triangulate(poly)) {
          const v = (q: number): V3 => [(poly[q][0] - c[0]) * FACE, (poly[q][1] - c[1]) * FACE, 0];
          m.tri(v(k), v(j), v(i), { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: up ? 0.42 : 0.34, gloss: 0.5 });
        }
      }, { delay: 0.9 });
    };
    lidPlate(e === 0 ? BONE.LIDS_L : BONE.LIDS_R, L.upper, true);
    lidPlate(e === 0 ? BONE.LIDS_L2 : BONE.LIDS_R2, L.lower, false);
  });

  // ---- Crown of doors ---------------------------------------------------------------------------
  CROWN.forEach((c, k) => {
    const a = (c.angle * Math.PI) / 180;
    const L = c.length * FACE * 1.12;
    const w = c.width * FACE * 0.62;
    const r0 = 0.86 * FACE;
    const mid = r0 + L / 2;
    const dir: V3 = [Math.sin(a), Math.cos(a), 0];
    const b = ypr(0, 0, a);
    plate(BONE.HEAD, [dir[0] * mid, dir[1] * mid + 1.5, 2.6], b, L / 2, (m) => {
      slab(m, w, L / 2, 0.8, 0.35, { ramp: [RAMP.RUST, RAMP.HAZARD, RAMP.STEEL, RAMP.TRIM, RAMP.STEEL, RAMP.HAZARD, RAMP.RUST][k], mat: MAT.DOOR, albedo: 0.62, gloss: 0.4 }, undefined, 0.55);
      m.box([0, L * 0.5 - 0.9, -1.05], [w * 0.55, 0.42, 0.3], { ramp: RAMP.SODIUM, mat: MAT.LAMP, emit: 2.4, albedo: 1 });
    }, { delay: 0.86 + 0.02 * k, kind: 'crown', k });
  });

  // ---- Neck, shoulders, ribs --------------------------------------------------------------------
  const block = (b: number, pos: V3, h: V3, basis: Basis, delay: number, at?: Attr): void => {
    plate(b, pos, basis, Math.max(...h), (m) => slab(m, h[0], h[1], h[2], Math.min(0.5, h[0] * 0.25), at ?? panelAt()), { delay });
  };
  block(BONE.BODY, [0, 9.5, 1], [3.0, 1.8, 2.6], ypr(0, 0), 0.4);
  block(BONE.BODY, [-7.5, 11.2, 0], [5.4, 1.9, 3.0], ypr(0, 0, 0.12), 0.38);
  block(BONE.BODY, [7.5, 11.0, 0], [5.4, 1.9, 3.0], ypr(0, 0, -0.1), 0.38);
  block(BONE.BODY, [-15.5, 11.5, 0], [4.6, 2.9, 4.0], ypr(0.2, 0, 0.32), 0.42, { ramp: RAMP.HAZARD, mat: MAT.DOOR, albedo: 0.6 });
  block(BONE.BODY, [15.5, 11.3, 0], [4.8, 3.2, 4.2], ypr(-0.2, 0, -0.3), 0.42, { ramp: RAMP.RUST, mat: MAT.PANEL, albedo: 0.65 });
  // Ribs: girder arcs from the spine around to the front, open in the middle.
  for (const side of [-1, 1] as const) {
    for (let k = 0; k < 5; k++) {
      const y = 6.4 - k * 3.3;
      const R = 10.6 - Math.abs(k - 1.6) * 1.05;
      const segs = 5;
      for (let i = 0; i < segs; i++) {
        const t0 = (0.16 + (i / segs) * 0.72) * Math.PI;
        const t1 = (0.16 + ((i + 1) / segs) * 0.72) * Math.PI;
        const p = (t: number): V3 => [side * Math.sin(t) * R, y - 1.6 * (t / Math.PI), Math.cos(t) * R * 0.8];
        const A = p(t0), B = p(t1);
        const mid = mul(add(A, B), 0.5);
        const f = norm(sub(B, A));
        const r = norm(cross([0, 1, 0], f));
        const hl = Math.hypot(...sub(B, A)) / 2;
        plate(side < 0 ? BONE.RIB_L : BONE.RIB_R, mid, { r, u: cross(f, r), f }, hl, (m) => {
          const th = mix(0.75, 0.42, i / (segs - 1));
          m.box([0, 0, 0], [th * 0.5, th * 1.7, hl * 0.96], { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.62, gloss: 0.5 });
          m.box([0, th * 1.75, 0], [th * 1.1, th * 0.3, hl * 0.96], { ramp: RAMP.RUST, mat: MAT.STEEL, albedo: 0.62, gloss: 0.4 });
          m.box([0, -th * 1.75, 0], [th * 1.1, th * 0.3, hl * 0.96], { ramp: RAMP.RUST, mat: MAT.STEEL, albedo: 0.5, gloss: 0.4 });
        }, { delay: 0.2 + 0.04 * k + 0.02 * i });
      }
    }
  }
  for (let k = 0; k < 6; k++) block(BONE.BODY, [0, 7 - k * 3.2, 9.4 - Math.abs(k - 2.2) * 0.6], [1.9, 1.3, 1.6], ypr(0, 0), 0.15 + k * 0.02);

  // ---- Tail: pelvis tapering to a hanging point -------------------------------------------------
  block(BONE.TAIL, [0, -11.4, 3], [6.4, 1.7, 4.2], ypr(0, 0), 0.3, { ramp: RAMP.RUST, mat: MAT.PANEL, albedo: 0.6 });
  for (let k = 0; k < 7; k++) {
    const w = 5.2 * Math.pow(1 - k / 7.4, 1.15);
    plate(BONE.TAIL, [0, -14.8 - k * 2.75, 3], ypr(rnd.sign() * 0.2, 0), w, (m) => slab(m, w, 1.18, w * 0.6, 0.35, panelAt(), undefined, 0.72), { delay: 0.32 + k * 0.03, kind: 'tail', k });
  }
  // Hanging girders either side of the pelvis: a ragged skirt.
  for (let k = 0; k < 8; k++) {
    const s = k - 3.5;
    const L = 5.5 - Math.abs(s) * 0.6 + rnd.range(-1, 1);
    plate(BONE.TAIL, [s * 1.75, -13 - L, 1.5 - Math.abs(s) * 0.4], ypr(0, 0, s * 0.045), L, (m) => slab(m, 0.55, L, 0.4, 0.15, { ramp: RAMP.RUST, mat: MAT.STEEL, albedo: 0.5 }, undefined, 0.5), { delay: 0.5 + k * 0.02, kind: 'tail', k: k + 2 });
  }

  // ---- Shield: the painter's palette ------------------------------------------------------------
  const notch = 0.35; // direction of the thumb notch, radians from +x (toward the body)
  const kidney = (t: number): number => {
    const d = Math.atan2(Math.sin(t - notch), Math.cos(t - notch));
    return 15.6 * (1 + 0.1 * Math.cos(2 * (t - 1.45))) - 6.4 * Math.exp(-(d * d) / 0.07);
  };
  const S = 18;
  const WELL_RAMPS = [RAMP.VEIN_A, RAMP.TRIM, RAMP.HAZARD, RAMP.ACID, RAMP.VEIN_B, RAMP.COLD, RAMP.VEIN_C];
  for (let i = 0; i < S; i++) {
    const t0 = (i / S) * TAU, t1 = ((i + 1) / S) * TAU;
    const tm = (t0 + t1) / 2;
    const dn = Math.atan2(Math.sin(tm - notch), Math.cos(tm - notch));
    const hole = Math.abs(dn) < 0.36;
    const bands = hole ? [[0.0, 1.6], [6.6, 1e9]] : [[0.0, 4.6], [4.6, 10.2], [10.2, 1e9]];
    bands.forEach(([r0, r1], j) => {
      const a = (r: number, t: number): V3 => {
        const R = Math.min(r, kidney(t));
        return [Math.cos(t) * R * 0.86, Math.sin(t) * R * 1.12, 0.012 * R * R];
      };
      const q = [a(r0, t0), a(r1, t0), a(r1, t1), a(r0, t1)];
      const c = mul(q.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 0.25);
      if (Math.hypot(...sub(q[0], q[1])) < 0.6 && Math.hypot(...sub(q[2], q[3])) < 0.6) return;
      const sh = q.map((p) => add(mul(sub(p, c), 0.965), [0, 0, (j % 2) * 0.35 + rnd.next() * 0.3] as V3));
      const at = panelAt();
      const rim = j === bands.length - 1;
      plate(BONE.SHIELD, c, ypr(0, 0), 4, (m) => {
        const F = sh, B = sh.map((p) => [p[0], p[1], p[2] + 1.1] as V3);
        const aF = rim ? { ...at, ramp: i % 2 ? RAMP.HAZARD : RAMP.STEEL, albedo: 0.62 } : at;
        m.quad(F[3], F[2], F[1], F[0], aF, [[0, 1], [1, 1], [1, 0], [0, 0]]);
        m.quad(B[0], B[1], B[2], B[3], { ...at, mat: MAT.DARK, albedo: 0.3 });
        for (let e = 0; e < 4; e++) m.quad(F[e], F[(e + 1) % 4], B[(e + 1) % 4], B[e], { ...at, mat: MAT.STEEL, albedo: 0.75 });
      }, { delay: 0.5 + 0.018 * i + 0.03 * j });
    });
  }
  WELL_RAMPS.forEach((ramp, k) => {
    const t = notch + 0.95 + (k / (WELL_RAMPS.length - 1)) * (TAU - 1.9);
    const R = kidney(t) * 0.68;
    const c: V3 = [Math.cos(t) * R * 0.86, Math.sin(t) * R * 1.12, 0.012 * R * R - 0.5];
    plate(BONE.SHIELD, c, ypr(0, 0), 2, (m) => {
      const n = 8, r = 2.15;
      for (let i = 0; i < n; i++) {
        const a0 = ((i + 0.5) / n) * TAU, a1 = ((i + 1.5) / n) * TAU;
        const p = (q: number, a: number, z: number): V3 => [Math.cos(a) * q, Math.sin(a) * q, z];
        m.tri([0, 0, -0.1], p(r, a1, -0.1), p(r, a0, -0.1), { ramp, mat: MAT.WELL, emit: 1.5, albedo: 1 });
        m.quad(p(r, a0, -0.1), p(r, a1, -0.1), p(r * 1.12, a1, -0.8), p(r * 1.12, a0, -0.8), { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.6 });
        m.quad(p(r * 1.12, a0, -0.8), p(r * 1.12, a1, -0.8), p(r * 1.38, a1, 0.4), p(r * 1.38, a0, 0.4), { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.8, gloss: 0.6 });
      }
    }, { delay: 0.86 + k * 0.015 });
  });

  // ---- Drill arm --------------------------------------------------------------------------------
  for (let k = 0; k < 3; k++) {
    const h = 2.5 - k * 0.2;
    plate(BONE.ARM, [0, 0, 2.6 + k * 4.9], ypr(0, 0, k * 0.5), h, (m) => {
      const ring = (r: number, z: number): V3[] => Array.from({ length: 6 }, (_, i) => [Math.cos((i / 6) * TAU) * r, Math.sin((i / 6) * TAU) * r, z] as V3);
      m.loft([ring(h * 0.8, -2.2), ring(h, -1.7), ring(h, 1.7), ring(h * 0.8, 2.2)], { ramp: k % 2 ? RAMP.HAZARD : RAMP.STEEL, mat: MAT.STEEL, albedo: 0.6, gloss: 0.4 });
    }, { delay: 0.55 + k * 0.05 });
  }
  plate(BONE.FOREARM, [0, 0, 0], ypr(0, 0), 3.4, (m) => m.box([0, 0, 0], [3.3, 3.3, 3.3], { ramp: RAMP.RUST, mat: MAT.PANEL, albedo: 0.6 }), { delay: 0.7 });
  for (let k = 0; k < 2; k++) {
    plate(BONE.FOREARM, [0, 0, 4.6 + k * 4.4], ypr(0, 0, 0.3 + k * 0.6), 4, (m) => {
      const r0 = 2.7 + k * 1.1;
      const ring = (r: number, z: number): V3[] => Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * TAU) * r, Math.sin((i / 8) * TAU) * r, z] as V3);
      m.loft([ring(r0 * 0.85, -2.1), ring(r0, -1.4), ring(r0 * 1.12, 1.5), ring(r0, 2.1)], { ramp: k ? RAMP.STEEL : RAMP.HAZARD, mat: MAT.STEEL, albedo: 0.62, gloss: 0.45 });
    }, { delay: 0.72 + k * 0.03 });
  }
  const DR = 6;
  for (let k = 0; k < DR; k++) {
    const len = 18 / DR;
    const r0 = 5.8 * Math.pow(1 - k / DR, 0.92) + 0.15;
    const r1 = 5.8 * Math.pow(1 - (k + 1) / DR, 0.92) + 0.05;
    plate(BONE.DRILL, [0, 0, k * len + len / 2], ypr(0, 0, k * 0.45), r0, (m) => {
      const n = 9;
      const P = (r: number, i: number, z: number, tw: number): V3 => {
        const a = (i / n) * TAU + tw;
        const q = r * (i % 3 === 0 ? 1.18 : 0.9); // three cutting edges
        return [Math.cos(a) * q, Math.sin(a) * q, z];
      };
      const A = Array.from({ length: n }, (_, i) => P(r0, i, -len / 2, 0));
      const B = Array.from({ length: n }, (_, i) => P(r1, i, len / 2, 0.45));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        m.quad(A[i], A[j], B[j], B[i], { ramp: i % 3 === 0 ? RAMP.HAZARD : RAMP.STEEL, mat: MAT.DRILL, albedo: i % 3 === 0 ? 0.8 : 0.5, gloss: 0.7 });
      }
      m.loft([[...A].reverse()], { ramp: RAMP.STEEL, mat: MAT.DARK, albedo: 0.3 }, false, true);
    }, { delay: 0.82 + k * 0.025 });
  }

  // ---- Loose plates orbiting everything ---------------------------------------------------------
  for (let k = 0; k < 110; k++) {
    const w = rnd.range(0.5, 1.7), h = rnd.range(0.6, 2.2);
    const door = k % 11 === 0;
    const lamp = k % 13 === 5;
    plate(BONE.ORBIT, [0, 0, 0], ypr(rnd.sign() * 3, rnd.sign() * 1.5, rnd.sign() * 3), Math.max(w, h), (m) => {
      if (lamp) {
        m.box([0, 0, 0], [0.9, 0.35, 0.35], { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.4 });
        m.box([0, -0.4, 0], [0.75, 0.12, 0.28], { ramp: k % 2 ? RAMP.COLD : RAMP.SODIUM, mat: MAT.LAMP, emit: 2.4, albedo: 1 });
      } else if (door) slab(m, 1.9, 2.7, 0.35, 0.2, { ramp: RAMP.HAZARD, mat: MAT.DOOR, albedo: 0.6 });
      else slab(m, w, h, 0.28, 0.14, panelAt());
    }, { delay: 0.1 + 0.8 * rnd.next(), kind: 'orbit', k });
  }

  // ---- The reactor's plumbing: glass pipes from the walls, and the cradle -----------------------
  PIPES.forEach((p, k) => {
    const f = p.dir;
    const r = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f));
    const b: Basis = { r, u: cross(f, r), f };
    const n = 9;
    const z0 = 8.2, z1 = 98;
    for (let i = 0; i < n; i++) {
      const a = mix(z0, z1, i / n), c = mix(z0, z1, (i + 1) / n);
      plate(BONE.WORLD, mul(f, (a + c) / 2), b, (c - a) / 2, (m) => {
        const h = (c - a) / 2;
        const ring = (q: number, z: number, N2: number): V3[] => Array.from({ length: N2 }, (_, j) => [Math.cos((j / N2) * TAU) * q, Math.sin((j / N2) * TAU) * q, z] as V3);
        const G = 8;
        const A = ring(0.95, -h + 0.7, G), B = ring(0.95, h - 0.7, G);
        for (let j = 0; j < G; j++) {
          const q = (j + 1) % G;
          m.quad(A[j], A[q], B[q], B[j], { ramp: p.ramp, mat: MAT.PIPE, albedo: 1, emit: 0.7, gloss: 0.9, part: k }, [[j / G, a + 0.7], [(j + 1) / G, a + 0.7], [(j + 1) / G, c - 0.7], [j / G, c - 0.7]]);
        }
        m.loft([ring(1.3, -h, 8), ring(1.3, -h + 0.8, 8)], { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.6, gloss: 0.6 });
        m.loft([ring(1.3, h - 0.8, 8), ring(1.3, h, 8)], { ramp: RAMP.STEEL, mat: MAT.STEEL, albedo: 0.6, gloss: 0.6 });
      }, { kind: 'pipe', k: k * 16 + i, delay: i / n });
    }
  });
  // Cradle: claws that hold the sphere where the pipes meet it.
  for (let k = 0; k < PIPES.length; k++) {
    const f = PIPES[k].dir;
    const r = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f));
    plate(BONE.WORLD, mul(f, 7.4), { r, u: cross(f, r), f }, 2, (m) => {
      const ring = (q: number, z: number): V3[] => Array.from({ length: 6 }, (_, j) => [Math.cos((j / 6) * TAU) * q, Math.sin((j / 6) * TAU) * q, z] as V3);
      m.loft([ring(2.2, -1.0), ring(2.0, -0.2), ring(1.3, 1.1)], { ramp: RAMP.RUST, mat: MAT.STEEL, albedo: 0.62, gloss: 0.5 });
    }, { kind: 'cradle', k });
  }

  // The reactor's shell, hidden inside the smooth sphere until it hatches.
  const RING = [RAMP.VEIN_A, RAMP.TRIM, RAMP.SODIUM, RAMP.HAZARD, RAMP.ACID, RAMP.PHOSPHOR, RAMP.VEIN_B, RAMP.COLD, RAMP.VEIN_C];
  for (let i = 0; i < 7; i++) {
    const n = [4, 8, 11, 12, 11, 8, 4][i];
    for (let j = 0; j < n; j++) {
      const la = (y: number) => ((y / 7) - 0.5) * Math.PI;
      const lo = (x: number) => ((x + (i % 2) * 0.5) / n) * TAU;
      const jit = () => rnd.sign() * 0.12;
      const P = (x: number, y: number, r: number): V3 => {
        const a = la(y), b = lo(x);
        return [Math.cos(a) * Math.cos(b) * r, Math.sin(a) * r, Math.cos(a) * Math.sin(b) * r];
      };
      const q = [[j + jit(), i + jit()], [j + 1 + jit(), i + jit()], [j + 1 + jit(), i + 1 + jit()], [j + jit(), i + 1 + jit()]];
      const c = P(j + 0.5, i + 0.5, 5.8);
      plate(BONE.WORLD, c, ypr(0, 0), 2, (m) => {
        const F = q.map(([x, y]) => sub(P(x, y, 6), c));
        const B = q.map(([x, y]) => sub(P(x, y, 5.45), c));
        m.quad(F[0], F[1], F[2], F[3], { ramp: RING[(i + Math.floor(j / 3)) % 9], mat: MAT.WELL, emit: 1.0, albedo: 1 });
        m.quad(B[3], B[2], B[1], B[0], { ramp: RAMP.SLATE, mat: MAT.STEEL, albedo: 0.35 });
        for (let e = 0; e < 4; e++) m.quad(F[e], B[e], B[(e + 1) % 4], F[(e + 1) % 4], { ramp: RAMP.WHITE, mat: MAT.STEEL, albedo: 0.9 });
      }, { kind: 'shell', k: i * 12 + j });
    }
  }

  const data = mb.build();
  return { vertices: data.vertices, plateIds: Uint32Array.from(ids), count: data.count, plates };
}

/** Color pipes, spread over the sphere but clear of the flight path along z. */
export const PIPES: readonly { dir: V3; ramp: number }[] = (() => {
  const ramps = [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.HAZARD, RAMP.VEIN_C, RAMP.ACID, RAMP.TRIM, RAMP.COLD, RAMP.VEIN_A, RAMP.PHOSPHOR, RAMP.SODIUM, RAMP.VEIN_B, RAMP.VEIN_C];
  return ramps.map((ramp, i) => {
    const a = (i / ramps.length) * TAU + 0.26;
    const z = [0.12, 0.62, -0.18, 0.45, 0.05, 0.7, -0.1, 0.35, 0.58, 0.02, 0.5, 0.25][i];
    const s = Math.sqrt(1 - z * z);
    return { dir: [Math.cos(a) * s, Math.sin(a) * s, z] as V3, ramp };
  });
})();
export { clamp };
