// Our ship: a dart of a mine fighter. A flat, chined fuselage with the canopy sunk into its spine, wings raked
// forward and down with the guns on their tips, two hooked tail fins, and engines tucked in tight behind.
// The form (sections, wing planform, gun and fin positions) lives in ship_lines.ts.
// The skin is dark structure; armor tiles sit a finger's width above it, so every seam is real.
// Damage stages (instance damage passes the threshold):
//   0.12 scorched tiles    0.30 left wing torn open, ribs showing    0.45 outer right missile hangs loose
//   0.65 left engine cowl blown off, engine dead                     0.85 windshield cracked, left fin tip gone
import { DMG, MAT, Solid, ringAt } from './build.ts';
import { add, cross, dot, len, lerp3, mul, norm, sub } from './mesh.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';
import { RAMP } from '../engine/ramps.ts';
import { CANOPY, COWL, FIN, GUN, HULL, MISSILES, WING, onWing } from './ship_lines.ts';
import type { Station } from './ship_lines.ts';

const slot = COWL[COWL.length - 1];
const EX = (slot[1] + slot[2]) / 2, EY = (slot[3] + slot[4]) / 2;
const rackAt = (s: number): V3 => {
  const [k, drop, nose] = MISSILES[1];
  const p = onWing(s, k, 0, -drop);
  return [p[0], p[1], nose];
};

export const SHIP = {
  length: 6.3,
  /** Pilot's eye in ship space. The cockpit mesh has its eye at the origin. */
  eye: [0, 0.6, 0.12] as V3,
  headlight: [0, -0.4, 2.75] as V3,
  /** Middle of each exhaust slot. */
  engines: [[-EX, EY, slot[0]], [EX, EY, slot[0]]] as readonly V3[],
  /** Nose of the outer missile under each wing. */
  racks: [rackAt(-1), rackAt(1)] as readonly V3[],
};

export const SHIP_DAMAGE = { scorch: 0.12, wing: 0.3, rack: 0.45, pod: 0.65, canopy: 0.85 };

const skin: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.2, gloss: 0.35, part: 1 };
const paint: Attr = { ramp: RAMP.HULL, mat: MAT.PLATE, albedo: 0.66, gloss: 0.5, part: 2 };
const shade: Attr = { ramp: RAMP.HULL, mat: MAT.PLATE, albedo: 0.4, gloss: 0.45, part: 3 };
const belly: Attr = { ramp: RAMP.STEEL, mat: MAT.PLATE, albedo: 0.36, gloss: 0.5, part: 4 };
const steel: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.42, gloss: 0.75, part: 5 };
const dark: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.07, gloss: 0.2, part: 6 };
const stripe: Attr = { ramp: RAMP.TRIM, mat: MAT.PLATE, albedo: 0.62, gloss: 0.55, part: 7 };
const glass: Attr = { ramp: RAMP.COLD, mat: MAT.GLASS, albedo: 0.42, gloss: 1, part: 8 };
const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });

const D = SHIP_DAMAGE;
const flip = (p: V3, s: number): V3 => [p[0] * s, p[1], p[2]];
type TileAttr = Attr | ((i: number, j: number) => Attr | null);

/** Counter for tile wear, so no two neighbors look alike. */
let cell = 0;

class Hull extends Solid {
  /**
   * Armor tiles over a flat facet A B C E (A to B is u, A to E is v), cut at the fractions `us` and `vs`.
   * Each is lifted off the skin with beveled sides. `at` may return null to leave the skin bare.
   */
  tiles(A: V3, B: V3, C: V3, E: V3, us: readonly number[], vs: readonly number[], at: TileAttr, inside: V3, gap = 0.006, lift = 0.014): this {
    let n = norm(cross(sub(C, A), sub(E, B)));
    const mid = lerp3(lerp3(A, C, 0.5), lerp3(B, E, 0.5), 0.5);
    if (dot(n, sub(mid, inside)) < 0) n = mul(n, -1);
    const P = (u: number, v: number): V3 => lerp3(lerp3(A, B, u), lerp3(E, C, u), v);
    for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
      const a = typeof at === 'function' ? at(i, j) : at;
      if (a) this.tile([P(us[i], vs[j]), P(us[i + 1], vs[j]), P(us[i + 1], vs[j + 1]), P(us[i], vs[j + 1])], n, a, gap, lift);
    }
    return this;
  }

  /** One tile: a convex outline pulled in by `gap`, lifted by `lift` along n. */
  tile(pts: readonly V3[], n: V3, at: Attr, gap = 0.006, lift = 0.014): this {
    const shrink = (g: number, up: number): V3[] => pts.map((p, i) => {
      const a = sub(pts[(i + pts.length - 1) % pts.length], p), b = sub(pts[(i + 1) % pts.length], p);
      const la = len(a), lb = len(b);
      if (la < 1e-4 || lb < 1e-4) return add(p, mul(n, up));
      const s = Math.max(len(cross(norm(a), norm(b))), 0.35);
      const k = Math.min(g / s, la * 0.4, lb * 0.4);
      return add(add(p, mul(add(norm(a), norm(b)), k)), mul(n, up));
    });
    const lo = shrink(gap, -0.004), hi = shrink(gap + lift * 0.8, lift);
    const c = mul(hi.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / hi.length);
    const inside = sub(c, mul(n, 0.4));
    // Wear is looked up in a cell of its own, far from the ordinary panel grid (see PLATE in mesh_tex.wgsl).
    const x = norm(sub(hi[1], hi[0])), y = cross(n, x);
    const loc = hi.map((p): [number, number] => { const d = sub(p, c); return [dot(d, x), dot(d, y)]; });
    const k = Math.min(1, 0.45 / Math.max(...loc.map((q) => Math.abs(q[0]))), 0.29 / Math.max(...loc.map((q) => Math.abs(q[1]))));
    const id = cell++;
    this.poly(hi, at, inside, loc.map((q) => [((id % 40) + 0.5) * 1.08 + q[0] * k, (1000.5 + Math.floor(id / 40)) * 0.765 + q[1] * k] as const));
    const side = on(at, { mat: MAT.PLAIN, albedo: (at.albedo ?? 0.6) * 0.8, line: 0.35 });
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      if (len(sub(pts[i], pts[j])) > 1e-3) this.poly([lo[i], lo[j], hi[j], hi[i]], side, inside);
    }
    return this;
  }

  /** Thin bar between two points. */
  rod(a: V3, b: V3, w: number, at: Attr, h = w): this {
    return this.beam(a, b, w, h, Math.abs(b[1] - a[1]) > 0.9 * len(sub(b, a)) ? [0, 0, 1] : [0, 1, 0], at, 0.25);
  }
}

export function buildShip(): MeshData {
  cell = 0;
  const b = new Hull();
  fuselage(b);
  canopy(b);
  for (const s of [-1, 1] as const) {
    cowl(b, s);
    wing(b, s);
    stores(b, s);
    gun(b, s);
    fin(b, s);
  }
  return b.build();
}

type Key = 'keel' | 'low' | 'high' | 'shoulder' | 'deck';
const pt = (h: Station, k: Key, s: number): V3 => [h[k][0] * s, h[k][1], h.z];

function fuselage(b: Hull): void {
  const ring = (h: Station): V3[] => [
    pt(h, 'keel', 1), pt(h, 'low', 1), pt(h, 'high', 1), pt(h, 'shoulder', 1), pt(h, 'deck', 1),
    pt(h, 'deck', -1), pt(h, 'shoulder', -1), pt(h, 'high', -1), pt(h, 'low', -1), pt(h, 'keel', -1),
  ];
  // Sides: 0 lower, 1 chine edge, 2 upper, 3 shoulder, 4 deck, 5..8 mirrored, 9 belly
  b.skin(HULL.map(ring), (r, i) => {
    if (i < 0) return r === 0 ? on(steel, { albedo: 0.6 }) : on(skin, { albedo: 0.12 });
    if (r === 0) return on(steel, { albedo: 0.4, part: 9 }); // bare nose tip
    if (i === 1 || i === 7) return on(steel, { albedo: 0.5, part: 10 });
    if (i === 4 && (r === 2 || r === 3)) return on(dark, { part: 11 }); // cockpit tub
    return skin;
  });

  for (const s of [-1, 1]) {
    const facet = (r: number, k0: Key, k1: Key, us: readonly number[], vs: readonly number[], at: TileAttr, gap?: number, lift?: number) =>
      b.tiles(pt(HULL[r], k0, s), pt(HULL[r + 1], k0, s), pt(HULL[r + 1], k1, s), pt(HULL[r], k1, s), us, vs, at,
        [0, k0 === 'keel' ? 0.15 : -0.2, (HULL[r].z + HULL[r + 1].z) / 2], gap, lift);
    const burnt = (a: Attr): Attr => (s < 0 ? on(a, { damage: DMG.scorch(D.scorch) }) : a);
    // Upper side: long clean panels that catch the light
    facet(0, 'high', 'shoulder', [0.14, 1], [0, 1], on(paint, { albedo: 0.6 }));
    facet(0, 'shoulder', 'deck', [0.14, 1], [0, 1], on(paint, { albedo: 0.72 }), 0.004, 0.008);
    facet(0, 'keel', 'low', [0.14, 1], [0, 1], on(belly, { albedo: 0.36 }));
    facet(1, 'high', 'shoulder', [0, 1], [0, 1], burnt(on(paint, { albedo: 0.68 })));
    facet(2, 'high', 'shoulder', [0, 0.18, 1], [0, 1], (i) => (i ? burnt(on(paint, { albedo: 0.7 })) : on(shade, { albedo: 0.42 })));
    facet(3, 'high', 'shoulder', [0, 1], [0, 0.55, 1], (_, j) => (j ? on(paint, { albedo: 0.62 }) : on(shade, { albedo: 0.5 })));
    // Shoulder: a narrow lighter bevel next to the deck
    facet(1, 'shoulder', 'deck', [0, 1], [0, 1], on(paint, { albedo: 0.74 }), 0.005, 0.012);
    facet(2, 'shoulder', 'deck', [0, 0.5, 1], [0, 1], (i) => on(paint, { albedo: i ? 0.66 : 0.74 }), 0.005, 0.012);
    facet(3, 'shoulder', 'deck', [0, 1], [0, 1], on(paint, { albedo: 0.6 }), 0.005, 0.012);
    // Underside: blue steel
    facet(1, 'keel', 'low', [0, 0.55, 1], [0, 1], (i) => on(belly, { albedo: i ? 0.4 : 0.32 }));
    facet(2, 'keel', 'low', [0, 0.5, 1], [0, 0.6, 1], (i, j) => (i === 0 && j === 0 ? null : on(belly, { albedo: 0.34 + 0.05 * ((i + j) % 2) })));
    facet(3, 'keel', 'low', [0, 1], [0, 1], belly);
    facet(5, 'keel', 'low', [0, 0.3, 0.72, 1], [0, 1], (i) => on(belly, { albedo: [0.38, 0.3, 0.42][i] }));

    // Cheek intake: the spade ends in a slanted mouth with real slats
    const q = (k: Key, r: number): V3 => pt(HULL[r], k, s);
    const n0 = mul(norm([s * 0.75, 0.25, -0.75]), 0.012);
    for (let i = 0; i < 6; i++) {
      const u = 0.1 + i * 0.16;
      b.rod(add(lerp3(q('high', 4), q('high', 5), u), n0), add(lerp3(q('shoulder', 4), q('shoulder', 5), u), n0), 0.022, on(steel, { albedo: 0.6, part: 12 }), 0.05);
    }
    // Rear flank above the wing: a heat exchanger between two armor plates
    facet(5, 'high', 'shoulder', [0, 0.16, 0.66, 1], [0, 1], (i) => (i === 1 ? null : i === 0 ? on(paint, { albedo: 0.62 }) : on(shade, { albedo: 0.46 })));
    for (let i = 0; i < 9; i++) {
      const u = 0.18 + (0.46 * (i + 0.5)) / 9;
      const lo = lerp3(q('high', 5), q('high', 6), u), hi = lerp3(q('shoulder', 5), q('shoulder', 6), u);
      b.rod(add(lo, [s * 0.012, 0, 0]), add(hi, [s * 0.012, 0, 0]), 0.026, on(steel, { albedo: 0.5, part: 13 }), 0.035);
    }
    // Slim twin barrels sunk into the lower cheek
    const x = s * 0.62, y = -0.385;
    b.lathe([x, y, 0], [0, 0, 1], [[0.55, 0.03], [0.72, 0.075], [1.35, 0.075], [1.42, 0.05]], 6, on(steel, { albedo: 0.34, part: 14 }));
    for (const dx of [-0.028, 0.028]) {
      b.cyl([x + dx, y, 1.38], [x + dx, y, 2.02], 0.019, 0.017, 6, on(steel, { albedo: 0.5, part: 15 }));
      b.poly(ringAt([x + dx, y, 2.022], [0, 0, 1], 0.011, 6, 0.5), on(dark, { part: 15 }), [x + dx, y, 1.5]);
    }
    b.rod([x - 0.05, y, 1.78], [x + 0.05, y, 1.78], 0.03, on(steel, { albedo: 0.6, part: 15 }), 0.055);
  }

  // Deck: one broad stripe from the nose to the windshield. Belly plates below.
  const across = (r: number, k: Key, us: readonly number[], at: (i: number) => Attr, gap?: number, lift?: number) =>
    b.tiles(pt(HULL[r], k, -1), pt(HULL[r + 1], k, -1), pt(HULL[r + 1], k, 1), pt(HULL[r], k, 1), us, [0, 1], at, [0, k === 'deck' ? -1 : 1, HULL[r].z], gap, lift);
  across(1, 'deck', [0, 0.4, 0.97], (i) => on(stripe, { albedo: i ? 0.66 : 0.58 }), 0.005, 0.012);
  across(0, 'deck', [0.14, 1], () => on(stripe, { albedo: 0.7 }), 0.003, 0.01);
  const plate = (i: number): Attr => on(belly, { albedo: 0.31 + 0.07 * (i % 2) });
  across(1, 'keel', [0, 0.5, 1], plate);
  across(2, 'keel', [0, 0.35, 1], plate);
  across(3, 'keel', [0, 1], plate);
  across(5, 'keel', [0, 0.25, 0.6, 1], plate);

  // Chin: two lamps in a slim fairing
  const fair = (z: number, w: number, y0: number, y1: number): V3[] => [[-w, y1, z], [-w * 0.8, y0, z], [w * 0.8, y0, z], [w, y1, z]];
  b.skin([fair(1.65, 0.1, -0.44, -0.4), fair(2.05, 0.18, -0.48, -0.36), fair(2.62, 0.16, -0.445, -0.33)], on(steel, { albedo: 0.36, part: 16 }));
  for (const s of [-1, 1]) {
    const c = (dx: number, y: number): V3 => [s * (0.075 + dx), y, 2.632];
    b.poly([c(-0.055, -0.43), c(0.05, -0.43), c(0.062, -0.35), c(-0.055, -0.35)], { ramp: RAMP.WHITE, albedo: 0.6, emit: 4, part: 17 }, [0, -0.39, 2]);
  }
  b.rod([-0.17, -0.337, 2.64], [0.17, -0.337, 2.64], 0.02, on(steel, { albedo: 0.6, part: 16 }), 0.06);

  // Tail face: a plate between the exhausts with two small vents
  b.tile([[-0.27, -0.22, -2.58], [0.27, -0.22, -2.58], [0.4, -0.02, -2.58], [-0.4, -0.02, -2.58]], [0, 0, -1], on(shade, { albedo: 0.34 }));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.rod([s * 0.1, -0.17 + i * 0.045, -2.606], [s * 0.27, -0.17 + i * 0.045, -2.606], 0.015, on(steel, { albedo: 0.55 }));
}

function canopy(b: Hull): void {
  const C = CANOPY;
  const p = (k: keyof typeof CANOPY, s: number): V3 => flip(C[k], s);
  const cpt: V3 = [0, 0.5, 0.2];
  const frame = on(steel, { albedo: 0.46, part: 20 });
  for (const s of [-1, 1]) {
    b.rod(p('foot', s), p('sillFront', s), 0.045, frame);
    b.rod(p('sillFront', s), p('sillRear', s), 0.045, frame);
    b.rod(p('foot', s), p('roofFront', s), 0.034, frame);
    b.rod(p('sillFront', s), p('roofFront', s), 0.03, frame);
    b.rod(p('roofFront', s), p('roofRear', s), 0.034, frame);
    b.rod(p('sillRear', s), p('roofRear', s), 0.036, frame);
    b.poly([p('foot', s), p('sillFront', s), p('roofFront', s)], glass, cpt);
    b.poly([p('sillFront', s), p('sillRear', s), p('roofRear', s), p('roofFront', s)], glass, cpt);
  }
  b.rod(p('foot', -1), p('foot', 1), 0.05, frame);
  b.rod(p('roofFront', -1), p('roofFront', 1), 0.036, frame);
  b.rod(p('roofRear', -1), p('roofRear', 1), 0.04, frame);
  const front = [p('foot', -1), p('foot', 1), p('roofFront', 1), p('roofFront', -1)];
  b.poly(front, on(glass, { albedo: 0.5 }), cpt);
  b.poly([p('roofFront', -1), p('roofFront', 1), p('roofRear', 1), p('roofRear', -1)], on(glass, { albedo: 0.3 }), cpt);

  // Cracks in the windshield
  const crack: Attr = { ramp: RAMP.WHITE, albedo: 1, gloss: 0, emit: 0.4, part: 21, damage: DMG.appear(D.canopy) };
  const pane = (u: number, v: number): V3 => add(lerp3(lerp3(front[3], front[2], u), lerp3(front[0], front[1], u), v), [0, 0.012, 0.01]);
  const hit: readonly [number, number] = [0.62, 0.36];
  for (const [u, v] of [[0.03, 0.12], [0.97, 0.03], [0.96, 0.66], [0.5, 0.97], [0.06, 0.62], [0.66, 0.0]] as const) {
    const a = pane(...hit), m = pane(hit[0] + (u - hit[0]) * 0.55, hit[1] + (v - hit[1]) * 0.5 + 0.05), e = pane(u, v), w: V3 = [0.006, 0.003, 0.003];
    b.sheet([sub(a, w), add(a, w), add(m, w), sub(m, w)], crack);
    b.sheet([sub(m, w), add(m, w), e], crack);
  }

  // Pilot, seat and instruments
  const cloth: Attr = { ramp: RAMP.RUST, mat: MAT.FABRIC, albedo: 0.45, part: 22 };
  const suit = on(stripe, { mat: MAT.PLAIN, albedo: 0.5, part: 23 });
  b.bbox([0, 0.5, -0.17], [0.16, 0.2, 0.05], 0.03, cloth);
  b.bbox([0, 0.67, -0.16], [0.07, 0.07, 0.04], 0.02, cloth);
  b.bbox([0, 0.45, 0.02], [0.17, 0.07, 0.09], 0.04, suit);
  for (const s of [-1, 1]) b.rod([s * 0.17, 0.44, 0.05], [s * 0.12, 0.42, 0.4], 0.05, on(suit, { albedo: 0.42 }));
  b.ball([0, 0.6, 0.04], [0.088, 0.098, 0.105], 8, 5, { ramp: RAMP.HULL, albedo: 0.85, gloss: 0.9, part: 24 });
  b.poly([[-0.06, 0.63, 0.142], [0.06, 0.63, 0.142], [0.05, 0.565, 0.146], [-0.05, 0.565, 0.146]], { ramp: RAMP.SODIUM, albedo: 0.35, gloss: 1, emit: 0.5, part: 25 }, [0, 0.6, 0]);
  const dash = (z: number, w: number, y0: number, y1: number): V3[] => [[-w, y0, z], [-w * 0.8, y1, z], [w * 0.8, y1, z], [w, y0, z]];
  b.skin([dash(0.5, 0.3, 0.36, 0.48), dash(0.9, 0.23, 0.3, 0.38)], on(dark, { albedo: 0.12, part: 26 }));
  b.poly([[-0.2, 0.47, 0.494], [0.2, 0.47, 0.494], [0.22, 0.4, 0.494], [-0.22, 0.4, 0.494]], { ramp: RAMP.PHOSPHOR, albedo: 0.3, emit: 1.6, part: 27 }, [0, 0.44, 0.7]);

  // Bulkhead and spine: the canopy line runs unbroken to the tail
  const sec = (low: V3, top: V3): V3[] => [flip(low, -1), flip(top, -1), top, low];
  const rings = [sec(C.sillRear, C.roofRear), sec([0.36, 0.36, -0.95], C.spine), sec([0.2, 0.24, -2.56], C.tail)];
  b.skin(rings, (_, i) => (i < 0 ? on(skin, { albedo: 0.2 }) : skin));
  for (let r = 0; r < 2; r++) {
    const A = rings[r], B = rings[r + 1];
    const mid: V3 = [0, 0.2, (A[1][2] + B[1][2]) / 2];
    b.tiles(A[1], B[1], B[2], A[2], r ? [0, 0.3, 0.72, 1] : [0.05, 1], [0, 1], (i) => on(stripe, { albedo: 0.6 + 0.07 * (i % 2) }), mid, 0.005, 0.012);
    for (const [i, j] of [[0, 1], [3, 2]]) {
      b.tiles(A[i], B[i], B[j], A[j], r ? [0, 0.35, 1] : [0.06, 1], [0, 1], (k) => (r && k ? on(shade, { albedo: 0.44 }) : on(paint, { albedo: 0.64 })), mid, 0.006, 0.012);
    }
  }
  // Blade antenna and a position light
  const blade = (w: number, y: number, z0: number, z1: number): V3[] => [[-w, y, z0], [w, y, z0], [w, y, z1], [-w, y, z1]];
  b.skin([blade(0.012, 0.65, -1.02, -1.3), blade(0.006, 0.86, -1.24, -1.36)], on(steel, { albedo: 0.5, part: 28 }));
  b.bbox([0, 0.585, -1.72], [0.03, 0.022, 0.06], 0.012, { ramp: RAMP.TRIM, albedo: 0.4, emit: 3.2, part: 29 });
}

function cowl(b: Hull, s: -1 | 1): void {
  const left = s < 0;
  const sec = (c: readonly number[], i = 0): V3[] => {
    const [z, xi, xo, yt, yb] = c;
    const e = i * 0.4;
    return ([[xi + i, yb + i], [xi + i, yt - 0.07 - e], [xi + 0.07 + e, yt - i], [xo - 0.12 - e, yt - i], [xo - i, yt - 0.11 - e], [xo + 0.01 - i, yb + i]] as const)
      .map(([x, y]): V3 => [s * x, y, z]);
  };
  const moved = (k: number, dz: number, inset: number): V3[] => sec([COWL[k][0] + dz, ...COWL[k].slice(1)], inset);
  const rings = COWL.map((c) => sec(c));
  const gone = (r: number): Partial<Attr> => (left && r >= 1 ? { damage: DMG.vanish(D.pod) } : {});
  b.skin(rings, (r) => on(skin, { part: 30, ...gone(r) }), false, false);
  // Armor over the top and both sides. The last bay is bare, heat-stained metal.
  for (let r = 0; r < 3; r++) {
    const A = rings[r], B = rings[r + 1], last = r === 2;
    const mid: V3 = [s * 0.45, 0.4, (COWL[r][0] + COWL[r + 1][0]) / 2];
    const a = (k: number, x: Partial<Attr> = {}): Attr => on(last ? on(steel, { mat: MAT.PLATE, albedo: k * 0.62 }) : on(paint, { albedo: k }), { part: 31, ...gone(r), ...x });
    const burnt = !left && r === 1 ? { damage: DMG.scorch(D.wing) } : {};
    b.tiles(A[2], B[2], B[3], A[3], last ? [0, 0.45, 0.8, 1] : [0, 1], [0, 1], (i) => a(last ? [0.75, 0.62, 0.5][i] : 0.72, burnt), mid);
    b.tiles(A[3], B[3], B[4], A[4], [0, 1], [0, 1], a(0.66), mid, 0.005, 0.012);
    b.tiles(A[4], B[4], B[5], A[5], r === 1 ? [0, 0.5, 1] : [0, 1], [0, 1], (i) => a(i ? 0.5 : 0.58), mid);
    b.tiles(A[1], B[1], B[2], A[2], [0, 1], [0, 1], a(0.62), mid, 0.005, 0.012);
  }
  // Intake mouth
  const zi = COWL[0][0], c0: V3 = [s * 0.455, 0.5, zi];
  const lip0 = rings[0], lip1 = moved(0, 0.03, 0.03), deep = moved(0, -0.2, 0.05);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    b.poly([lip0[i], lip0[j], lip1[j], lip1[i]], on(steel, { albedo: 0.62, part: 32 }), [c0[0], c0[1], zi - 0.6]);
    b.poly([lip1[i], lip1[j], deep[j], deep[i]], on(dark, { albedo: 0.12, part: 33 }), lerp3(c0, lerp3(lip1[i], lip1[j], 0.5), 3));
  }
  b.poly(deep, on(dark, { albedo: 0.05, part: 33 }), [c0[0], c0[1], -2]);
  for (let i = 0; i < 4; i++) {
    const x = s * (0.33 + i * 0.08);
    b.rod([x, 0.43, zi - 0.03], [x, 0.575, zi - 0.03], 0.012, on(steel, { albedo: 0.55, part: 33 }), 0.05);
  }

  // Exhaust: a flat slot, white hot inside, split by two vanes
  const back = rings[3], z = COWL[3][0];
  const e0 = moved(3, -0.05, 0.012), e1 = moved(3, -0.05, 0.036), e2 = moved(3, 0.26, 0.055);
  const cx = s * EX;
  const nz = (x: Partial<Attr>): Attr => on(steel, { part: 45, ...gone(3), ...x });
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    b.poly([back[i], back[j], e0[j], e0[i]], nz({ albedo: 0.55 }), [cx, EY, z + 0.02]);
    b.poly([e0[i], e0[j], e1[j], e1[i]], nz({ albedo: 0.7 }), [cx, EY, z + 1]);
    b.poly([e1[i], e1[j], e2[j], e2[i]], { ramp: RAMP.COLD, albedo: 0.2, emit: 1.3, part: 46, ...gone(3) }, lerp3([cx, EY, z + 0.1], lerp3(e1[i], e2[j], 0.5), 3));
  }
  b.poly(e2, { ramp: RAMP.COLD, mat: MAT.NOZZLE, albedo: 0.2, emit: 3.4, part: 46, ...gone(3) }, [cx, EY, z + 1], e2.map((p) => [(p[0] - cx) / 0.3, (p[1] - EY) / 0.16] as const));
  for (const dx of [-0.09, 0.09]) b.rod([cx + dx, EY - 0.1, z], [cx + dx, EY + 0.1, z], 0.014, nz({ albedo: 0.35 }), 0.12);

  if (!left) return;
  // What is left of the engine: a burnt core in bent hoops, hoses trailing
  const ap = { damage: DMG.appear(D.pod) };
  const o: V3 = [s * 0.45, 0.42, 0], Z: V3 = [0, 0, 1];
  b.lathe(o, Z, [[-1.06, 0.17], [-1.5, 0.15], [-1.95, 0.15], [-2.35, 0.08]], 6, on(steel, { ...ap, ramp: RAMP.RUST, albedo: 0.34, part: 47 }));
  b.lathe(o, Z, [[-1.62, 0.155], [-1.64, 0.19], [-1.7, 0.19], [-1.72, 0.155]], 6, on(steel, { ...ap, albedo: 0.5, part: 47 }), false, false);
  b.poly(ringAt([o[0], o[1], -2.36], Z, 0.075, 6, 0.5), { ramp: RAMP.SODIUM, albedo: 0.3, emit: 2.6, part: 48, ...ap }, o);
  b.poly(rings[1], on(dark, { ...ap, part: 47 }), o);
  [[-1.25, 0], [-1.68, 0.05], [-2.12, 0.13]].forEach(([hz, bend], k) => {
    const t = (hz - COWL[1][0]) / (COWL[3][0] - COWL[1][0]);
    const hoop = rings[1].map((p, i): V3 => {
      const q = lerp3(p, rings[3][i], t);
      return [q[0] + s * bend * (i > 2 ? 1 : 0.2), q[1] + bend * (i === 2 || i === 3 ? 0.9 : 0), hz - bend * i * 0.2];
    });
    for (let i = 0; i < (k === 2 ? 4 : 5); i++) b.rod(hoop[i], hoop[i + 1], 0.03, on(steel, { ...ap, albedo: 0.42, part: 49 }), 0.045);
  });
  for (const [x, y, w] of [[0.32, 0.5, 0.1], [0.58, 0.46, -0.08], [0.5, 0.3, 0.16]]) {
    b.hose([[s * x, y, -1.1], [s * (x + 0.03), y + 0.03, -1.6], [s * (x + w * 0.4), y - 0.02, -2.2], [s * (x + w), y - 0.12, -2.75]], 0.018, 5, on(steel, { ...ap, ramp: RAMP.TRIM, albedo: 0.42, part: 50 }));
  }
}

const EDGE = 0.012; // half thickness of the wing's leading and trailing edges
const halfThick = (k: number): number => (WING.thick[0] + (WING.thick[1] - WING.thick[0]) * k) / 2;

function wing(b: Hull, s: -1 | 1): void {
  const left = s < 0;
  const [b0, b1] = WING.band;
  // Section, from the leading edge over the top and back underneath
  const sec = (k: number): V3[] => {
    const t = halfThick(k);
    return ([[0, EDGE], [0.15, t], [0.78, t * 0.92], [1, EDGE], [1, -EDGE], [0.78, -t * 0.92], [0.15, -t], [0, -EDGE]] as const).map(([c, l]) => onWing(s, k, c, l));
  };
  const hole = { damage: DMG.vanish(D.wing) };
  b.skin([-0.12, 0.1, 0.58, b0, b1, 1].map(sec), (r, i) => {
    if (i < 0) return on(steel, { albedo: 0.4, part: 60 });
    if (i === 0 || i === 6 || i === 7) return on(steel, { albedo: i ? 0.4 : 0.58, part: 61 }); // bare metal leading edge
    return on(skin, left && r === 1 && i === 1 ? { part: 60, ...hole } : { part: 60 });
  });
  const lift = (k: number, c: number): number => {
    const t = halfThick(k);
    return c <= 0.15 ? t : c <= 0.78 ? t * (1 - (0.08 * (c - 0.15)) / 0.63) : t * 0.92 + (EDGE - t * 0.92) * ((c - 0.78) / 0.22);
  };
  const face = (k0: number, k1: number, c0: number, c1: number, us: readonly number[], vs: readonly number[], at: TileAttr, side = 1, gap?: number, up?: number) => {
    const p = (k: number, c: number): V3 => onWing(s, k, c, side * lift(k, c));
    b.tiles(p(k0, c0), p(k1, c0), p(k1, c1), p(k0, c1), us, vs, at, onWing(s, (k0 + k1) / 2, 0.5), gap, up);
  };
  const torn = (a: Attr): Attr => (left ? on(a, hole) : a);
  // Upper surface: long panels and a louvered bay, then the painted band, then the tip
  face(0.1, 0.58, 0.15, 0.4, [0, 1], [0, 1], torn(on(paint, { albedo: 0.7 })));
  face(0.1, 0.58, 0.4, 0.78, [0, 0.46, 1], [0, 1], (i) => torn(i ? on(paint, { albedo: 0.66 }) : on(shade, { albedo: 0.44 })));
  face(b0, b1, 0.15, 0.78, [0, 1], [0, 1], on(stripe, { albedo: 0.68, part: 62 }));
  face(b1, 1, 0.15, 0.78, [0, 1], [0, 0.55, 1], (_, j) => on(paint, { albedo: j ? 0.52 : 0.64 }));
  for (let i = 0; i < 5; i++) {
    const c = 0.46 + i * 0.055;
    b.beam(onWing(s, 0.15, c, lift(0.15, c) + 0.02), onWing(s, 0.29, c, lift(0.29, c) + 0.02), 0.04, 0.014, [0, 1, 0], torn(on(steel, { albedo: 0.3, part: 65 })), 0.2);
  }
  // Control surfaces along the trailing edge, with hinges
  face(0.1, 0.58, 0.8, 0.985, [0, 1], [0, 1], on(shade, { albedo: 0.5, part: 63 }), 1, 0.007, 0.01);
  face(0.6, 0.97, 0.8, 0.985, [0, 1], [0, 1], on(paint, { albedo: 0.62, part: 63 }), 1, 0.007, 0.01);
  for (const k of [0.2, 0.48, 0.68, 0.9]) b.beam(onWing(s, k, 0.74, lift(k, 0.74)), onWing(s, k, 0.87, lift(k, 0.87)), 0.03, 0.035, [0, 1, 0], on(steel, { albedo: 0.55, part: 64 }), 0.25);
  // Underside
  face(0.1, 0.58, 0.15, 0.78, [0, 1], [0, 0.5, 1], (_, j) => on(belly, { albedo: j ? 0.34 : 0.4 }), -1);
  face(b0, b1, 0.15, 0.78, [0, 1], [0, 1], on(stripe, { albedo: 0.5, part: 62 }), -1);
  face(b1, 1, 0.15, 0.78, [0, 1], [0, 1], belly, -1);
  // Fairing where the wing meets the hull
  const root = (k: number, l: number): V3[] => ([[-0.05, 0], [0.2, 1], [0.86, 0.85], [1.04, 0], [0.86, -0.85], [0.2, -1]] as const).map(([c, y]) => onWing(s, k, c, y * l));
  b.skin([root(-0.1, 0.125), root(0.085, 0.108)], on(steel, { albedo: 0.34, part: 66 }));

  if (!left) return;
  // Ribs and spars inside the torn bay
  b.poly([onWing(s, 0.1, 0.16, -0.03), onWing(s, 0.58, 0.16, -0.03), onWing(s, 0.58, 0.78, -0.03), onWing(s, 0.1, 0.78, -0.03)], on(dark, { albedo: 0.05, part: 67 }), onWing(s, 0.3, 0.5, -1));
  for (const k of [0.16, 0.28, 0.4, 0.52]) b.beam(onWing(s, k, 0.17, 0.012), onWing(s, k, 0.77, 0.012), 0.022, 0.08, [0, 1, 0], on(steel, { ramp: RAMP.RUST, albedo: 0.55, part: 68 }), 0.15);
  for (const c of [0.34, 0.6]) b.beam(onWing(s, 0.1, c, 0.004), onWing(s, 0.58, c, 0.004), 0.03, 0.05, [0, 1, 0], on(steel, { albedo: 0.4, part: 68 }), 0.15);
  b.hose([onWing(s, 0.1, 0.47, 0.03), onWing(s, 0.3, 0.44, 0.045), onWing(s, 0.58, 0.5, 0.03)], 0.014, 5, on(steel, { ramp: RAMP.VEIN_A, albedo: 0.5, part: 69 }));
  // Skin peeled back at the edge of the hole
  const peel = on(paint, { mat: MAT.PLAIN, albedo: 0.5, damage: DMG.appear(D.wing), part: 60 });
  for (const [k, c, k2, c2, up] of [[0.12, 0.2, 0.2, 0.34, 0.16], [0.5, 0.18, 0.58, 0.4, 0.2], [0.42, 0.76, 0.56, 0.7, 0.14]]) {
    b.sheet([onWing(s, k, c, lift(k, c)), onWing(s, k2, c2, lift(k2, c2)), onWing(s, (k + k2) / 2 + 0.03, (c + c2) / 2, lift(k, c) + up)], peel);
  }
}

/** Missiles on rails, tucked under the wing. */
function stores(b: Hull, s: -1 | 1): void {
  MISSILES.forEach(([k, drop, nose], i) => {
    const o = onWing(s, k, 0, -drop);
    const n = sub(onWing(s, k, 0, 1), onWing(s, k, 0, 0));
    const rail = (z: number, l: number): V3 => add([o[0], o[1], z], mul(n, l));
    b.beam(rail(nose - 0.3, 0.09), rail(nose - 1.15, 0.09), 0.045, 0.05, n, on(steel, { albedo: 0.36, part: 70 }), 0.25);
    for (const z of [nose - 0.5, nose - 0.95]) b.beam(rail(z, 0.1), rail(z, drop - halfThick(k) * 0.6), 0.03, 0.12, [0, 0, 1], on(steel, { albedo: 0.4, part: 70 }), 0.25);
    const store = (tr: (p: V3) => V3, x: Partial<Attr>): void => {
      const r = (z: number, rad: number): V3[] => ringAt([o[0], o[1], nose - z], [0, 0, 1], rad, 8, 0.5).map(tr);
      b.skin([r(0, 0.006), r(0.1, 0.04), r(0.22, 0.058)], on(stripe, { mat: MAT.PLAIN, albedo: 0.7, part: 71, ...x }), false, false);
      b.skin([r(0.22, 0.062), r(1.16, 0.062)], on(paint, { mat: MAT.PLAIN, albedo: 0.8, part: 72, ...x }), true, false);
      b.skin([r(0.34, 0.066), r(0.4, 0.066)], on(steel, { albedo: 0.2, part: 73, ...x }));
      b.skin([r(1.16, 0.062), r(1.3, 0.042)], on(steel, { albedo: 0.25, part: 73, ...x }), false, true);
      for (let f = 0; f < 4; f++) {
        const a = (f / 4 + 0.125) * Math.PI * 2, d: V3 = [Math.cos(a), Math.sin(a), 0];
        const e = (rad: number, z: number): V3 => tr(add([o[0], o[1], nose - z], mul(d, rad)));
        b.sheet([e(0.055, 0.94), e(0.15, 1.14), e(0.15, 1.27), e(0.05, 1.22)], on(steel, { albedo: 0.45, part: 74, ...x }));
      }
    };
    if (s < 0 || i === 0) return store((p) => p, {});
    store((p) => p, { damage: DMG.vanish(D.rack) });
    // Shaken loose: hangs by its tail, nose down
    const piv: V3 = [o[0], o[1] + 0.05, nose - 1], c = Math.cos(0.5), n1 = Math.sin(0.5), c2 = Math.cos(0.22), n2 = Math.sin(0.22);
    store((p) => {
      const d = sub(p, piv), y = d[1] * c - d[2] * n1, z = d[1] * n1 + d[2] * c;
      return add(piv, [d[0] * c2 + z * n2, y, z * c2 - d[0] * n2]);
    }, { damage: DMG.appear(D.rack) });
  });
}

function gun(b: Hull, s: -1 | 1): void {
  const G = GUN, m = G.muzzle;
  const o: V3 = [s * G.x, G.y, 0], Z: V3 = [0, 0, 1];
  // Housing: slim and stepped, with armor on the outer side
  b.lathe(o, Z, [[G.breech, 0.055], [G.breech + 0.1, 0.092], [-0.55, 0.112], [0.62, 0.112], [0.7, 0.1], [G.front - 0.12, 0.1], [G.front, 0.07]], 8,
    (r, i) => (i < 0 ? on(dark, { part: 80 }) : r === 2 ? on(paint, { mat: MAT.PLAIN, albedo: 0.6, part: 80 }) : on(steel, { albedo: r === 1 ? 0.36 : 0.3, part: 81 })));
  const x = o[0] + s * 0.106;
  for (const [z0, z1, a] of [[-0.5, 0.02, 0.7], [0.06, 0.58, 0.64]]) {
    b.tile([[x, o[1] - 0.07, z0], [x, o[1] - 0.07, z1], [x, o[1] + 0.07, z1], [x, o[1] + 0.07, z0]], [s, 0, 0], on(paint, { albedo: a, part: 82 }), 0.004, 0.022);
  }
  b.lathe(o, Z, [[-0.62, 0.1], [-0.6, 0.132], [-0.54, 0.132], [-0.52, 0.1]], 8, on(stripe, { mat: MAT.PLAIN, albedo: 0.66, part: 83 }), false, false);
  // Barrel in a ribbed cooling jacket, then a vented muzzle
  b.cyl(add(o, [0, 0, G.front - 0.05]), add(o, [0, 0, m - 0.3]), G.barrel, G.barrel * 0.84, 8, on(steel, { albedo: 0.52, part: 84 }));
  for (let i = 0; i < 7; i++) {
    const z = G.front + 0.06 + i * 0.085, r = 0.071 - i * 0.002;
    b.lathe(o, Z, [[z, 0.045], [z + 0.006, r], [z + 0.03, r], [z + 0.036, 0.045]], 8, on(steel, { albedo: 0.4, part: 85 }), false, false);
  }
  b.lathe(o, Z, [[m - 0.42, 0.045], [m - 0.38, 0.07], [m - 0.05, 0.07], [m, 0.06]], 8, on(steel, { albedo: 0.34, part: 86 }), false, false);
  const hot: Attr = { ramp: RAMP.TRIM, albedo: 0.2, emit: 0.9, part: 87 };
  b.bore(o, Z, [[m, 0.06], [m - 0.02, 0.042], [m - 0.16, 0.034]], 8, (r) => (r === 0 ? on(steel, { albedo: 0.7, part: 86 }) : hot));
  b.poly(ringAt(add(o, [0, 0, m - 0.16]), Z, 0.035, 8, 0.5), on(hot, { emit: 3 }), o);
  for (let i = 0; i < 4; i++) for (const z of [m - 0.3, m - 0.18]) {
    const a = (i / 4) * Math.PI * 2, d: V3 = [Math.cos(a), Math.sin(a), 0], t: V3 = [-d[1] * 0.014, d[0] * 0.014, 0];
    const c = add(add(o, mul(d, 0.0675)), [0, 0, z]);
    const v = (k: number, dz: number): V3 => add(add(c, mul(t, k)), [0, 0, dz]);
    b.poly([v(1, -0.035), v(-1, -0.035), v(-1, 0.035), v(1, 0.035)], on(dark, { part: 86, line: 0.3 }), add(o, [0, 0, z]));
  }
  // Bracket to the wing, power feed, running light: red on the left, green on the right
  const k = onWing(s, 0.93, 0.42);
  b.beam([k[0], k[1], k[2] + 0.4], [k[0], k[1], k[2] - 0.42], 0.12, 0.15, [0, 1, 0], on(steel, { albedo: 0.36, part: 88 }), 0.3);
  b.hose([onWing(s, 0.8, 0.02), add(onWing(s, 0.94, -0.06), [0, 0.06, 0.05]), add(o, [-s * 0.06, 0.09, 0.62]), add(o, [-s * 0.02, 0.08, 0.86])], 0.015, 5, on(steel, { ramp: RAMP.SLATE, albedo: 0.2, part: 89 }));
  b.bbox(add(o, [s * 0.125, 0, -0.86]), [0.022, 0.028, 0.13], 0.012, { ramp: s < 0 ? RAMP.TRIM : RAMP.ACID, albedo: 0.4, emit: 3.6, part: 90 });
}

function fin(b: Hull, s: -1 | 1): void {
  const F = FIN, left = s < 0;
  const along = (a: readonly number[], c: readonly number[], t: number): number[] => a.map((v, i) => v + (c[i] - v) * t);
  // Cuts from root to tip: [x, y, front z, rear z], half thickness, direction of thickness.
  // The last bay is painted; on the left it can be shot off.
  type Cut = { p: readonly number[]; t: number; n: V3 };
  const K: Cut[] = [
    { p: along(F.root, F.knee, -0.12), t: 0.05, n: [0.74, -0.67, 0] }, { p: F.knee, t: 0.038, n: [0.93, -0.2, 0] },
    { p: along(F.knee, F.tip, 0.55), t: 0.028, n: [0.95, 0.31, 0] }, { p: F.tip, t: 0.014, n: [0.95, 0.31, 0] },
  ];
  const at = ({ p, t, n }: Cut, c: number, l: number): V3 => [s * (p[0] + n[0] * t * l), p[1] + n[1] * t * l, p[2] + (p[3] - p[2]) * c];
  const R = K.map((q) => ([[0, 0.2], [0.16, 1], [0.8, 0.9], [1, 0.2], [1, -0.2], [0.8, -0.9], [0.16, -1], [0, -0.2]] as const).map(([c, l]) => at(q, c, l)));
  const lost = left ? { damage: DMG.vanish(D.canopy) } : {};
  const edge = (i: number): boolean => i === 0 || i >= 6;
  b.skin([R[0], R[1], R[2]], (_, i) => (i < 0 ? on(dark, { part: 91 }) : edge(i) ? on(steel, { albedo: 0.5, part: 91 }) : on(skin, { part: 91 })));
  b.skin([R[2], R[3]], (_, i) => (i < 0 ? on(stripe, { part: 93, ...lost }) : edge(i) ? on(steel, { albedo: 0.5, part: 93, ...lost }) : on(skin, { part: 93, ...lost })));
  for (const side of [1, -1]) {
    const face = (a: number, c0: number, c1: number, us: readonly number[], t: Attr, up = 0.01) => {
      const A = K[a], B = K[a + 1], l = (c: number) => side * (c > 0.9 ? 0.25 : c > 0.5 ? 0.9 : 1);
      b.tiles(at(A, c0, l(c0)), at(B, c0, l(c0)), at(B, c1, l(c1)), at(A, c1, l(c1)), us, [0, 1], t, lerp3(at(A, 0.5, 0), at(B, 0.5, 0), 0.5), 0.005, up);
    };
    face(0, 0.16, 0.8, [0.14, 0.56, 1], on(paint, { albedo: side > 0 ? 0.68 : 0.56, part: 92 }));
    face(1, 0.16, 0.8, [0, 1], on(paint, { albedo: side > 0 ? 0.62 : 0.54, part: 92 }));
    face(2, 0.16, 0.8, [0, 1], on(stripe, { albedo: 0.66, part: 93, ...lost }), 0.01);
    face(0, 0.82, 0.985, [0.2, 1], on(shade, { albedo: 0.46, part: 94 }), 0.008); // rudder
  }
  const r0 = along(F.root, F.knee, 0.02);
  b.beam([s * r0[0], r0[1] - 0.02, r0[2] + 0.06], [s * r0[0], r0[1] - 0.02, r0[3] - 0.03], 0.11, 0.1, [s * 0.68, 0.73, 0], on(steel, { albedo: 0.38, part: 95 }), 0.35);
  if (left) { // a torn stump
    const torn = on(steel, { albedo: 0.4, damage: DMG.appear(D.canopy), part: 95 });
    for (const [c0, c1, h] of [[0.1, 0.3, 0.13], [0.34, 0.5, 0.05], [0.55, 0.84, 0.17]]) {
      const p = at(K[2], c0, 0), q = at(K[2], c1, 0);
      b.sheet([p, q, [p[0] + s * 0.02, p[1] + h, (p[2] + q[2]) / 2]], torn);
    }
  }
}

/** Engine plume from a flat slot, unit length along -z from the origin. Scale x and y by about 0.45, z by throttle. */
export function buildPlume(): MeshData {
  const b = new Solid();
  const n = 10;
  const jet = (w: readonly number[], h: readonly number[], z: readonly number[], ramp: number, emit: number, part: number) => {
    const at: Attr = { ramp, mat: MAT.FLAME, albedo: 0, emit, part, line: 0 };
    const rings = z.map((zz, k) => Array.from({ length: n }, (_, i): V3 => {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      return [Math.cos(a) * w[k], Math.sin(a) * h[k], -zz];
    }));
    for (let k = 0; k + 1 < z.length; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = rings[k], B = rings[k + 1];
      b.poly([A[i], A[j], B[j], B[i]], at, [0, 0, -(z[k] + z[k + 1]) / 2], [[i, z[k]], [i + 1, z[k]], [i + 1, z[k + 1]], [i, z[k + 1]]]);
    }
  };
  jet([0.66, 0.72, 0.42, 0.02], [0.3, 0.34, 0.2, 0.01], [0, 0.2, 0.62, 1], RAMP.COLD, 1.7, 1);
  jet([0.5, 0.42, 0.02], [0.2, 0.16, 0.01], [0, 0.22, 0.55], RAMP.WHITE, 2.4, 2);
  return b.build();
}
