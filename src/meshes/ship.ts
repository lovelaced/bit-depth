// Our ship: a mining tug that somebody bolted missiles to. About 5 m long, nose along +z.
// Damage stages (instance damage passes the threshold):
//   0.12 scorched plates   0.30 left wing panel gone   0.45 right missile rack bent
//   0.65 left engine pod blown open, ribs showing      0.85 canopy cracked, left fin tip gone
import { DMG, MAT, Solid, oct, octagon, ringAt } from './build.ts';
import { add, lerp3, sub } from './mesh.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';
import { RAMP } from '../engine/ramps.ts';

export const SHIP = {
  length: 5.4,
  /** Pilot's eye in ship space. The cockpit mesh has its eye at the origin. */
  eye: [0, 1.0, 0.45] as V3,
  headlight: [0, -0.12, 2.45] as V3,
  engines: [[-1.78, 0, -2.5], [1.78, 0, -2.5]] as readonly V3[],
  racks: [[-1.02, -0.66, 0.95], [1.02, -0.66, 0.95]] as readonly V3[],
};

export const SHIP_DAMAGE = { scorch: 0.12, wing: 0.3, rack: 0.45, pod: 0.65, canopy: 0.85 };

const hull: Attr = { ramp: RAMP.HULL, mat: MAT.PLATE, albedo: 0.62, gloss: 0.45, part: 1 };
const hullDark: Attr = { ramp: RAMP.HULL, mat: MAT.PLATE, albedo: 0.36, gloss: 0.4, part: 2 };
const steel: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.34, gloss: 0.6, part: 3 };
const dark: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.09, gloss: 0.2, part: 4 };
const trim: Attr = { ramp: RAMP.TRIM, mat: MAT.PLAIN, albedo: 0.7, gloss: 0.5, part: 5 };
const vent: Attr = { ramp: RAMP.STEEL, mat: MAT.VENT, albedo: 0.4, gloss: 0.4, part: 6 };
const hazard: Attr = { ramp: RAMP.HAZARD, mat: MAT.HAZARD, albedo: 0.62, gloss: 0.3, part: 7 };
const glass: Attr = { ramp: RAMP.COLD, mat: MAT.GLASS, albedo: 0.5, gloss: 1, part: 8 };

const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });

export function buildShip(): MeshData {
  const b = new Solid();
  const D = SHIP_DAMAGE;

  // ---- Body: a blunt wedge that is widest at the shoulders ----
  const R = [
    oct(0, 0.06, -2.2, 0.6, 0.46, 0.2),
    oct(0, 0.06, -1.72, 0.9, 0.7, 0.3),
    oct(0, 0.05, -0.3, 1.0, 0.76, 0.34),
    oct(0, -0.02, 0.85, 0.92, 0.62, 0.3),
    oct(0, -0.14, 1.75, 0.68, 0.42, 0.2),
    oct(0, -0.18, 2.12, 0.52, 0.32, 0.14),
  ];
  // Sides: 0 bottom right, 1 right, 2 top right, 3 top, 4 top left, 5 left, 6 bottom left, 7 bottom
  b.skin(R, (r, i) => {
    if (i < 0) return r === 0 ? vent : on(hullDark, { albedo: 0.22 });
    if (i === 3 && (r === 1 || r === 2)) return on(dark, { part: 9 }); // cockpit tub floor
    if (i === 7 || i === 0 || i === 6) return hullDark;
    if (r === 1 && i === 5) return on(hull, { damage: DMG.scorch(D.scorch) });
    if (r === 2 && i === 4) return on(hull, { damage: DMG.scorch(D.scorch + 0.1) });
    return r === 2 || r === 4 ? on(hull, { albedo: 0.7 }) : hull;
  });
  // Armor slabs over the shoulders give the plates real thickness.
  for (const s of [-1, 1]) {
    const c: V3 = [s * 0.5, 0.3, -0.6];
    const slab = (z0: number, z1: number, y0: number, y1: number, a: Attr) => {
      const q = (x: number, y: number, z: number): V3 => [s * x, y, z];
      const lo = [q(0.72, y0, z0), q(1.03, y0 - 0.32, z0), q(1.02, y1 - 0.32, z1), q(0.68, y1, z1)];
      const hi = lo.map((p): V3 => [p[0] + s * 0.05, p[1] + 0.06, p[2]]);
      b.poly(hi, a, c);
      for (let i = 0; i < 4; i++) b.poly([lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]], on(a, { albedo: 0.4 }), [s * 0.8, 0.45, (z0 + z1) / 2]);
    };
    slab(-1.6, -0.85, 0.76, 0.82, s < 0 ? on(hull, { albedo: 0.66, damage: DMG.scorch(D.scorch) }) : on(hull, { albedo: 0.66 }));
    slab(-0.78, 0.0, 0.83, 0.8, on(trim, { mat: MAT.PLATE }));
    slab(0.07, 0.75, 0.78, 0.62, on(hull, { albedo: 0.66 }));
  }

  // ---- Canopy: four heavy frames, see-through panels, a seat and a pilot ----
  const front: V3[] = [[-0.3, 0.5, 1.22], [0.3, 0.5, 1.22]];
  const sill: V3[] = [[-0.6, 0.74, -0.36], [0.6, 0.74, -0.36], [0.54, 0.6, 0.86], [-0.54, 0.6, 0.86]];
  const roof: V3[] = [[-0.34, 1.3, -0.36], [0.34, 1.3, -0.36], [0.3, 1.2, 0.42], [-0.3, 1.2, 0.42]];
  const frame = on(steel, { albedo: 0.5, part: 10 });
  const cpt: V3 = [0, 0.8, 0.2];
  const bar = (p: V3, q: V3, w = 0.09) => b.beam(p, q, w, w, [0, 1, 0.01], frame, 0.25);
  bar(roof[0], roof[3]);
  bar(roof[1], roof[2]);
  bar(roof[2], roof[3], 0.1);
  bar(roof[3], front[0], 0.08);
  bar(roof[2], front[1], 0.08);
  bar(roof[3], sill[3], 0.08);
  bar(roof[2], sill[2], 0.08);
  bar(sill[0], sill[3], 0.1);
  bar(sill[1], sill[2], 0.1);
  bar(sill[3], front[0], 0.1);
  bar(sill[2], front[1], 0.1);
  bar(front[0], front[1], 0.11);
  bar([-0.36, 1.27, 0.02], [-0.58, 0.68, 0.2], 0.05);
  bar([0.36, 1.27, 0.02], [0.58, 0.68, 0.2], 0.05);
  b.poly(roof, on(glass, { albedo: 0.3 }), cpt);
  b.poly([roof[2], roof[3], front[0], front[1]], glass, cpt);
  b.poly([roof[1], roof[2], sill[2], sill[1]], glass, cpt);
  b.poly([roof[0], roof[3], sill[3], sill[0]], glass, cpt);
  b.poly([roof[2], sill[2], front[1]], glass, cpt);
  b.poly([roof[3], sill[3], front[0]], glass, cpt);
  // Cracks run across the windshield late in the fight.
  const crack: Attr = { ramp: RAMP.WHITE, albedo: 1, gloss: 0, emit: 0.35, part: 11, damage: DMG.appear(D.canopy) };
  const onPane = (u: number, v: number): V3 => add(lerp3(lerp3(roof[3], roof[2], u), lerp3(front[0], front[1], u), v), [0, 0.02, 0.02]);
  const star: [number, number] = [0.62, 0.35];
  for (const [u, v] of [[0.05, 0.1], [0.98, 0.02], [0.95, 0.7], [0.5, 0.98], [0.1, 0.6], [0.7, 0.0]] as const) {
    const p = onPane(...star);
    const q = onPane(star[0] + (u - star[0]) * 0.55, star[1] + (v - star[1]) * 0.5 + 0.05);
    const e = onPane(u, v);
    const w: V3 = [0.012, 0.004, 0.006];
    b.sheet([sub(p, w), add(p, w), add(q, w), sub(q, w)], crack);
    b.sheet([sub(q, w), add(q, w), e], crack);
  }
  // Seat and pilot
  b.bbox([0, 0.86, -0.02], [0.2, 0.05, 0.2], 0.02, { ramp: RAMP.RUST, mat: MAT.FABRIC, albedo: 0.4, part: 12 });
  b.bbox([0, 1.02, -0.24], [0.21, 0.24, 0.06], 0.03, { ramp: RAMP.RUST, mat: MAT.FABRIC, albedo: 0.5, part: 12 });
  b.ball([0, 1.1, -0.04], [0.11, 0.12, 0.12], 8, 5, { ramp: RAMP.WHITE, albedo: 0.7, gloss: 0.7, part: 13 });
  b.poly([[-0.07, 1.13, 0.08], [0.07, 1.13, 0.08], [0.06, 1.06, 0.09], [-0.06, 1.06, 0.09]], { ramp: RAMP.SODIUM, albedo: 0.3, gloss: 1, emit: 0.3, part: 13 }, [0, 1.1, -0.04]);
  b.bbox([0, 0.93, 0.0], [0.16, 0.08, 0.1], 0.03, on(trim, { albedo: 0.5, part: 13 }));
  b.bbox([0, 0.72, 0.62], [0.3, 0.1, 0.14], 0.03, on(dark, { albedo: 0.15, part: 14 }));
  b.poly([[-0.2, 0.8, 0.47], [0.2, 0.8, 0.47], [0.2, 0.72, 0.47], [-0.2, 0.72, 0.47]], { ramp: RAMP.PHOSPHOR, albedo: 0.3, emit: 1.1, part: 14 }, [0, 0.76, 0.6]);

  // ---- Dorsal spine behind the canopy ----
  const spine = [
    [[-0.4, 0.74, -0.36], [-0.4, 1.3, -0.36], [0.4, 1.3, -0.36], [0.4, 0.74, -0.36]],
    [[-0.42, 0.74, -0.8], [-0.36, 1.18, -0.8], [0.36, 1.18, -0.8], [0.42, 0.74, -0.8]],
    [[-0.3, 0.7, -1.95], [-0.22, 0.86, -1.95], [0.22, 0.86, -1.95], [0.3, 0.7, -1.95]],
  ] as V3[][];
  b.skin(spine, (r, i) => (i === 1 ? (r === 1 ? on(hull, { mat: MAT.CHEVRON, albedo: 0.68 }) : hull) : i === 0 || i === 2 ? (r === 1 ? vent : hull) : hull));

  // Winch drum on the right, mast on the left: the ship is not symmetrical, because it works for a living.
  b.cyl([0.52, 0.94, -1.5], [0.52, 0.94, -0.95], 0.19, 0.19, 8, on(steel, { mat: MAT.VENT, albedo: 0.5, part: 15 }));
  b.cyl([0.52, 0.94, -1.56], [0.52, 0.94, -1.5], 0.25, 0.25, 8, on(hazard, { mat: MAT.PLAIN, albedo: 0.55, part: 16 }));
  b.cyl([0.52, 0.94, -0.95], [0.52, 0.94, -0.89], 0.25, 0.25, 8, on(hazard, { mat: MAT.PLAIN, albedo: 0.55, part: 16 }));
  b.beam([-0.6, 0.7, -1.2], [-0.66, 1.72, -1.42], 0.075, 0.09, [0, 0, 1], on(steel, { part: 17 }), 0.2, 0.6);
  b.beam([-0.66, 1.28, -1.33], [-0.5, 0.86, -0.92], 0.04, 0.04, [0, 1, 0], on(steel, { part: 17 }));
  b.bbox([-0.66, 1.76, -1.42], [0.07, 0.06, 0.09], 0.02, { ramp: RAMP.TRIM, albedo: 0.4, emit: 2.4, part: 18 });
  b.beam([-0.88, 1.5, -1.38], [-0.44, 1.5, -1.38], 0.03, 0.05, [0, 1, 0], on(steel, { part: 17 }));

  // ---- Nose: tow fork around a big headlight ----
  b.lathe([0, -0.12, 2.0], [0, 0, 1], [[0, 0.34], [0.34, 0.37], [0.42, 0.33]], 10, on(steel, { albedo: 0.42, part: 19 }), false, false);
  b.bore([0, -0.12, 2.0], [0, 0, 1], [[0.42, 0.33], [0.34, 0.31]], 10, on(steel, { albedo: 0.7, part: 19 }));
  b.poly(ringAt([0, -0.12, 2.36], [0, 0, 1], 0.31, 10, 0.5), { ramp: RAMP.WHITE, albedo: 0.6, emit: 3.6, part: 20 }, [0, -0.12, 2]);
  for (const s of [-1, 1]) {
    b.beam([s * 0.56, -0.42, 1.2], [s * 0.5, -0.46, 2.35], 0.26, 0.26, [0, 1, 0], on(hullDark, { part: 21, albedo: 0.42 }), 0.22);
    b.beam([s * 0.5, -0.46, 2.35], [s * 0.36, -0.42, 2.95], 0.24, 0.22, [0, 1, 0], on(hazard, { part: 22 }), 0.22, 0.6);
    b.beam([s * 0.5, -0.36, 1.7], [s * 0.42, 0.1, 1.5], 0.1, 0.1, [0, 0, 1], on(steel, { part: 21 }));
  }
  b.beam([-0.46, -0.5, 2.45], [0.46, -0.5, 2.45], 0.14, 0.14, [0, 1, 0], on(steel, { part: 21, albedo: 0.4 }));

  // ---- Keel and skids ----
  b.bbox([0, -0.74, -0.5], [0.36, 0.12, 1.1], 0.06, on(hullDark, { part: 23 }));
  for (const s of [-1, 1]) {
    b.beam([s * 0.52, -0.94, -1.5], [s * 0.52, -0.94, 0.9], 0.09, 0.07, [0, 1, 0], on(steel, { part: 24 }));
    for (const z of [-1.2, 0.5]) b.beam([s * 0.4, -0.66, z], [s * 0.52, -0.94, z], 0.08, 0.08, [0, 0, 1], on(steel, { part: 24 }));
  }

  for (const s of [-1, 1] as const) wingAndPod(b, s);
  return b.build();
}

function wingAndPod(b: Solid, s: -1 | 1): void {
  const D = SHIP_DAMAGE;
  const left = s < 0;
  const v = (x: number, y: number, z: number): V3 => [s * x, y, z];
  const px = 1.78;
  const pc: V3 = [s * px, 0, 0];

  // Inner wing: a thick slab from shoulder to pod.
  const A = [v(0.85, 0.3, 0.35), v(0.85, 0.3, -1.6), v(0.85, -0.12, -1.6), v(0.85, -0.12, 0.35)];
  const B = [v(1.4, 0.24, 0.05), v(1.4, 0.24, -1.45), v(1.4, -0.14, -1.45), v(1.4, -0.14, 0.05)];
  const mid: V3 = v(1.1, 0.05, -0.7);
  b.poly([A[2], A[3], B[3], B[2]], on(hullDark, { part: 30 }), mid);
  b.poly([A[0], A[3], B[3], B[0]], on(hazard, { part: 31 }), mid);
  b.poly([A[1], A[2], B[2], B[1]], on(vent, { part: 31 }), mid);
  const top = on(hull, { albedo: 0.68, part: 32 });
  if (left) {
    const m0 = lerp3(A[0], A[1], 0.35), m1 = lerp3(B[0], B[1], 0.35), m2 = lerp3(A[0], A[1], 0.9), m3 = lerp3(B[0], B[1], 0.9);
    b.poly([A[0], B[0], m1, m0], top, mid);
    b.poly([A[1], B[1], m3, m2], top, mid);
    b.poly([m0, m1, m3, m2], on(top, { damage: DMG.vanish(D.wing) }), mid);
    const sink: V3 = [0, -0.22, 0];
    const f = [m0, m1, m3, m2].map((p) => add(p, sink));
    b.poly(f, on(dark, { part: 33, albedo: 0.06 }), add(mid, [0, -0.5, 0]));
    for (let k = 0; k < 4; k++) {
      const t = 0.12 + k * 0.25;
      b.beam(add(lerp3(m0, m2, t), [0, -0.1, 0]), add(lerp3(m1, m3, t), [0, -0.1, 0]), 0.05, 0.14, [0, 1, 0], on(steel, { ramp: RAMP.RUST, albedo: 0.5, part: 34 }));
    }
    b.beam(add(lerp3(m0, m1, 0.4), [0, -0.13, 0]), add(lerp3(m2, m3, 0.55), [0, -0.13, 0]), 0.05, 0.05, [0, 1, 0], { ramp: RAMP.VEIN_A, albedo: 0.5, part: 35 });
  } else {
    b.poly([A[0], B[0], B[1], A[1]], top, mid);
    b.poly([v(0.98, 0.31, -0.2), v(1.3, 0.275, -0.35), v(1.3, 0.275, -0.85), v(0.98, 0.31, -0.75)], on(vent, { part: 36 }), mid);
  }

  // Pod: a barrel with a proud orange band, cooling ribs and a flared nozzle.
  const n = 8;
  const shell = on(hull, { albedo: 0.58, part: 40 });
  const prof: [number, number][] = [[1.12, 0.46], [1.0, 0.58], [0.55, 0.64], [-0.45, 0.66], [-1.0, 0.64], [-1.55, 0.58]];
  // With phase 0.5, face i spans angles i+0.5 .. i+1.5 eighths. Which faces look outward and up:
  b.lathe(pc, [0, 0, 1], prof, n, (r, i) => {
    const a = ((i + 1) / n) * Math.PI * 2;
    const y = Math.sin(a);
    const base = y < -0.5 ? on(hullDark, { part: 40 }) : shell;
    if (left && r >= 3 && y > -0.4) return on(base, { damage: DMG.vanish(D.pod) });
    if (left && r === 2) return on(base, { damage: DMG.scorch(D.pod) });
    if (!left && r === 3 && y > 0.5) return on(base, { damage: DMG.scorch(D.wing) });
    return base;
  }, false, true);
  b.lathe([pc[0], pc[1], 0.3], [0, 0, 1], [[0, 0.64], [0.03, 0.71], [0.2, 0.71], [0.23, 0.64]], n, on(trim, { part: 41, albedo: 0.75 }), false, false);
  // Intake
  b.bore([pc[0], 0, 0], [0, 0, 1], [[1.12, 0.46], [0.84, 0.4]], n, on(steel, { part: 42, albedo: 0.24 }));
  b.skin([ringAt([pc[0], 0, 0.84], [0, 0, 1], 0.41, n, 0.5), ringAt([pc[0], 0, 0.82], [0, 0, 1], 0.41, n, 0.5)], on(vent, { part: 42, albedo: 0.35 }));
  b.cyl([pc[0], 0, 0.8], [pc[0], 0, 1.16], 0.18, 0.02, 6, on(steel, { part: 43, albedo: 0.5 }));
  for (let k = 0; k < 4; k++) {
    const z = -0.62 - k * 0.2;
    const at = on(steel, { part: 44, albedo: k % 2 ? 0.3 : 0.42 });
    b.lathe([pc[0], 0, z], [0, 0, 1], [[0, 0.63], [0.02, 0.73], [0.07, 0.73], [0.09, 0.63]], n, left && k > 0 ? on(at, { damage: DMG.vanish(D.pod) }) : at, false, false);
  }
  // Nozzle
  const bell: [number, number][] = [[-1.5, 0.5], [-1.62, 0.46], [-1.98, 0.52], [-2.5, 0.66]];
  const nz = on(steel, { part: 45, albedo: 0.38 });
  const gone = left ? { damage: DMG.vanish(D.pod) } : {};
  b.lathe(pc, [0, 0, 1], bell, n, (r) => on(nz, { ...gone, albedo: r === 2 ? 0.46 : 0.3 }), false, false);
  b.bore(pc, [0, 0, 1], [[-2.5, 0.66], [-2.44, 0.58], [-2.0, 0.42]], n, (r) =>
    r === 0 ? on(nz, { ...gone, albedo: 0.6 }) : { ramp: RAMP.COLD, albedo: 0.2, emit: 0.55, part: 46, ...gone });
  const disc = ringAt([pc[0], 0, -2.02], [0, 0, 1], 0.44, n, 0.5);
  b.poly(disc, { ramp: RAMP.COLD, mat: MAT.NOZZLE, albedo: 0.2, emit: 2.6, part: 46, ...gone }, [pc[0], 0, 0], disc.map((p) => [(p[0] - pc[0]) / 0.44, p[1] / 0.44] as const));

  if (left) {
    // What is left of the engine: core, bent ribs, trailing pipes.
    const ap = { damage: DMG.appear(D.pod) };
    b.lathe(pc, [0, 0, 1], [[-0.5, 0.36], [-1.2, 0.33], [-1.75, 0.2]], 6, on(steel, { ...ap, ramp: RAMP.RUST, albedo: 0.34, part: 47 }));
    const cinder: Attr = { ramp: RAMP.SODIUM, albedo: 0.3, emit: 1.6, part: 48, ...ap };
    b.poly(ringAt([pc[0], 0, -1.76], [0, 0, 1], 0.17, 6, 0.5), cinder, [pc[0], 0, 0]);
    [[-0.7, 0.6, 0.0], [-1.05, 0.58, 0.05], [-1.42, 0.5, 0.12]].forEach(([z, r, tilt], k) => {
      const ring = ringAt([pc[0] - tilt, tilt * 0.6, z], [tilt, 0.1 * k, 1], r, n, 0.5);
      const stop = k === 2 ? 5 : k === 1 ? 6 : 7;
      for (let i = 0; i < stop; i++) b.beam(ring[i], ring[(i + 1) % n], 0.07, 0.05, [0, 0, 1], on(steel, { ...ap, albedo: 0.36, part: 49 }));
    });
    for (const a of [0.8, 2.4, 4.1]) {
      const p = (z: number, r: number): V3 => [pc[0] + Math.cos(a) * r, Math.sin(a) * r, z];
      b.hose([p(-0.5, 0.45), p(-1.1, 0.47), p(-1.6, 0.4), p(-2.05, 0.62)], 0.035, 4, on(steel, { ...ap, ramp: RAMP.TRIM, albedo: 0.4, part: 50 }));
    }
  }

  // Outer stub wing with a drooping fin.
  const root = [v(2.36, 0.12, -0.2), v(2.36, 0.12, -1.5), v(2.36, -0.1, -1.5), v(2.36, -0.1, -0.2)];
  const tip = [v(2.98, -0.1, -0.85), v(2.98, -0.1, -1.7), v(2.98, -0.2, -1.7), v(2.98, -0.2, -0.85)];
  b.skin([root, tip], (_, i) => (i < 0 ? hullDark : i === 0 ? on(hull, { albedo: 0.7, part: 51 }) : i === 3 ? on(trim, { part: 52 }) : hullDark), false, true);
  const fin = (z0: number, z1: number, y: number, k: number): V3[] => [v(2.94, y, z0), v(2.94, y, z1), v(3.06 + k, y, z1), v(3.06 + k, y, z0)];
  const low = left ? { damage: DMG.vanish(D.canopy) } : {};
  b.skin([fin(-0.95, -2.05, 0.34, -0.03), fin(-0.72, -1.95, -0.12, 0)], (_, i) => (i < 0 ? on(trim, { part: 54 }) : on(hull, { part: 53, albedo: 0.6 })));
  b.skin([fin(-0.72, -1.95, -0.12, 0), fin(-1.15, -1.9, -0.72, -0.02)], (_, i) => (i < 0 ? on(trim, { part: 54, ...low }) : on(hull, { part: 53, albedo: 0.5, ...low })));
  // Running lights: orange-red on the left, acid green on the right.
  const run: Attr = { ramp: left ? RAMP.TRIM : RAMP.ACID, albedo: 0.4, emit: 3, part: 55 };
  b.bbox(v(3.0, 0.38, -1.5), [0.075, 0.05, 0.2], 0.02, run);
  b.bbox(v(2.99, -0.13, -0.68), [0.06, 0.05, 0.05], 0.02, run);

  // Missile rack: four tubes under the inner wing.
  const rack = (tr: (p: V3) => V3, extra: Partial<Attr>) => {
    const box = (c: V3, h: V3, a: Attr) => {
      const R2 = [-h[2], h[2]].map((z) => octagon(h[0], h[1], 0.05).map(([x, y]) => tr([c[0] + x, c[1] + y, c[2] + z])));
      b.skin(R2, on(a, extra));
    };
    box([s * 1.02, -0.62, 0.1], [0.3, 0.26, 0.72], on(hullDark, { albedo: 0.42, part: 60 }));
    box([s * 1.02, -0.3, 0.0], [0.09, 0.2, 0.4], on(steel, { part: 61 }));
    for (const dx of [-0.135, 0.135]) {
      for (const dy of [-0.115, 0.115]) {
        const c: V3 = [s * 1.02 + dx, -0.62 + dy, 0];
        const ring = (z: number, r: number) => ringAt([c[0], c[1], z], [0, 0, 1], r, 6, 0).map(tr);
        b.skin([ring(0.8, 0.105), ring(0.825, 0.105)], on(dark, { ...extra, part: 62 }));
        b.skin([ring(0.82, 0.075), ring(0.92, 0.065), ring(1.06, 0.01)], on(trim, { ...extra, part: 63, albedo: 0.8 }), false, false);
      }
    }
    box([s * 1.02, -0.62, 0.62], [0.315, 0.275, 0.05], on(hazard, { part: 64 }));
  };
  if (left) rack((p) => p, {});
  else {
    rack((p) => p, { damage: DMG.vanish(D.rack) });
    const piv: V3 = [1.02, -0.3, -0.4];
    const c = Math.cos(0.42), sn = Math.sin(0.42), c2 = Math.cos(0.3), s2 = Math.sin(0.3);
    rack((p) => {
      const d = sub(p, piv);
      const y = d[1] * c - d[2] * sn, z = d[1] * sn + d[2] * c;
      return add(piv, [d[0] * c2 + z * s2, y, z * c2 - d[0] * s2]);
    }, { damage: DMG.appear(D.rack) });
  }
}

/** Engine plume, unit length along -z from the origin, radius 1. Scale by nozzle radius and throttle. */
export function buildPlume(): MeshData {
  const b = new Solid();
  const cone = (r0: number, r1: number, z1: number, ramp: number, emit: number, part: number) => {
    const n = 8;
    const at: Attr = { ramp, mat: MAT.FLAME, albedo: 0, emit, part, line: 0 };
    const P = [[0, r0], [-z1 * 0.35, r1], [-z1, 0.02]] as const;
    for (let k = 0; k < 2; k++) {
      const A = ringAt([0, 0, P[k][0]], [0, 0, 1], P[k][1], n, 0.5);
      const B = ringAt([0, 0, P[k + 1][0]], [0, 0, 1], P[k + 1][1], n, 0.5);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const t0 = -P[k][0] / z1, t1 = -P[k + 1][0] / z1;
        b.poly([A[i], A[j], B[j], B[i]], at, [0, 0, (P[k][0] + P[k + 1][0]) / 2], [[i, t0], [i + 1, t0], [i + 1, t1], [i, t1]]);
      }
    }
  };
  cone(0.8, 0.95, 1, RAMP.COLD, 1.5, 1);
  return b.build();
}
