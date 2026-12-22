// What the miners left behind: drills, floodlights, a loader, ore carts, drums.
// Every mesh stands on its own origin (floor level) and faces +z, except the drill, whose origin is DRILL_LIFT up.
import type { MeshLayer } from '../../engine/meshlayer.ts';
import { RAMP } from '../../engine/ramps.ts';
import { MAT, Solid, ringAt } from '../../meshes/build.ts';
import { VERTEX_STRIDE, add } from '../../meshes/mesh.ts';
import type { Attr, MeshData, V3 } from '../../meshes/mesh.ts';
import { PROPS } from '../../meshes/props.ts';
import { hash } from '../util.ts';

export const DRILL_LIFT = 2.35;
/** Distance from the drill's origin to the tip of its cutter. */
export const DRILL_REACH = 4.9;

const steel: Attr = { ramp: RAMP.STEEL, mat: MAT.PLATE, albedo: 0.42, gloss: 0.5, part: 1 };
const plain: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.36, gloss: 0.5, part: 2 };
const dark: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.09, gloss: 0.2, part: 3 };
const rust: Attr = { ramp: RAMP.RUST, mat: MAT.PLAIN, albedo: 0.45, gloss: 0.2, part: 4 };
const paint: Attr = { ramp: RAMP.HAZARD, mat: MAT.PLATE, albedo: 0.42, gloss: 0.4, part: 5 };
const stripes: Attr = { ramp: RAMP.HAZARD, mat: MAT.HAZARD, albedo: 0.62, gloss: 0.3, part: 6 };
const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });

/** Hard-edged blob of darkness on the floor under a machine. */
const shadow = (b: Solid, pts: readonly (readonly [number, number])[]): void => {
  b.poly(pts.map(([x, z]): V3 => [x, 0.03, z]), { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.012, gloss: 0, part: 90, line: 0 }, [0, -1, 0]);
};

/** The drill comes as one mesh. Its cutter (parts 32-34) becomes a mesh of its own, so it can turn. */
function drillPart(cutter: boolean): MeshData {
  const src = PROPS.drill.build();
  const u8 = new Uint8Array(src.vertices);
  const keep: Uint8Array[] = [];
  const tri = VERTEX_STRIDE * 3;
  for (let o = 0; o < src.count * VERTEX_STRIDE; o += tri) {
    const part = u8[o + 27];
    if ((part >= 32 && part <= 34) === cutter) keep.push(u8.subarray(o, o + tri));
  }
  const out = new Uint8Array(keep.length * tri);
  keep.forEach((k, i) => out.set(k, i * tri));
  return { vertices: out.buffer as ArrayBuffer, count: keep.length * 3 };
}

/** Twin work lamps on a tripod, 3.4 m tall. The light comes out along +z. */
function flood(): MeshData {
  const b = new Solid();
  for (const a of [0.5, 2.6, 4.7]) {
    const x = Math.cos(a), z = Math.sin(a);
    b.beam([x * 0.12, 1.75, z * 0.12], [x * 1.05, 0.06, z * 1.05], 0.1, 0.1, [0, 1, 0], on(plain, { albedo: 0.5 }));
    b.bbox([x * 1.05, 0.05, z * 1.05], [0.14, 0.05, 0.14], 0.02, dark);
  }
  b.cyl([0, 1.55, 0], [0, 2.75, 0], 0.09, 0.07, 6, plain);
  b.bbox([0, 1.72, 0], [0.18, 0.12, 0.18], 0.04, stripes);
  b.beam([-0.95, 2.75, 0], [0.95, 2.75, 0], 0.12, 0.12, [0, 1, 0], rust);
  for (const x of [-0.52, 0.52]) {
    b.bbox([x, 3.08, 0], [0.44, 0.3, 0.16], 0.06, on(plain, { albedo: 0.26, part: 7 }));
    b.bbox([x, 3.08, 0.17], [0.37, 0.23, 0.03], 0.02, { ramp: RAMP.SODIUM, albedo: 0.5, emit: 3.6, part: 8 });
    for (const k of [-0.2, 0, 0.2]) b.bbox([x + k, 3.08, 0.22], [0.018, 0.25, 0.02], 0.008, dark);
    for (const k of [0.1, 0.22]) b.bbox([x, 3.08, -0.16 - k * 0.5], [0.34, 0.24, 0.02], 0.01, on(plain, { albedo: 0.2 }));
  }
  b.hose([[0.06, 2.6, -0.06], [0.3, 1.6, -0.3], [0.5, 0.5, -0.7], [0.9, 0.05, -1.2], [1.9, 0.05, -1.4]], 0.045, 5, on(dark, { ramp: RAMP.SLATE, albedo: 0.18 }));
  shadow(b, [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]);
  return b.build();
}

/** A tipped-over-full ore cart on flanged wheels: 3 m long, heaped with raw color. */
function cart(): MeshData {
  const b = new Solid();
  const ring = (y: number, x: number, z: number): V3[] => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]];
  b.skin([ring(0.55, 0.62, 1.0), ring(0.8, 0.8, 1.25), ring(1.75, 1.0, 1.5)], (r, i) => (i < 0 && r > 0 ? on(dark, { albedo: 0.05 }) : on(rust, { mat: MAT.PLATE, albedo: 0.5 })));
  for (const s of [-1, 1]) {
    b.beam([s * 1.02, 1.76, -1.55], [s * 1.02, 1.76, 1.55], 0.13, 0.16, [0, 1, 0], plain);
    b.beam([-1.05, 1.76, s * 1.52], [1.05, 1.76, s * 1.52], 0.13, 0.16, [0, 1, 0], plain);
    for (const z of [-0.8, 0, 0.8]) b.beam([s * 0.84, 0.75, z], [s * 1.06, 1.7, z * 1.15], 0.1, 0.14, [0, 0, 1], on(rust, { albedo: 0.34, part: 9 }));
    for (const z of [-0.72, 0.72]) {
      b.cyl([s * 0.55, 0.34, z], [s * 0.72, 0.34, z], 0.34, 0.34, 10, on(plain, { albedo: 0.3, part: 10 }));
      b.cyl([s * 0.72, 0.34, z], [s * 0.77, 0.34, z], 0.27, 0.2, 10, on(plain, { albedo: 0.6, part: 11 }));
    }
    b.bbox([0, 1.2, s * 1.42], [0.5, 0.16, 0.03], 0.02, stripes);
  }
  b.beam([0, 0.5, -1.7], [0, 0.5, 1.7], 0.24, 0.2, [0, 1, 0], dark);
  // The heap. Cut crystals, dull: this color is still asleep.
  const ramps = [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C];
  for (let i = 0; i < 22; i++) {
    const h = (k: number): number => hash(i * 17 + k * 5 + 3);
    const x = (h(1) - 0.5) * 1.5, z = (h(2) - 0.5) * 2.4;
    const top = 1.72 + 0.55 * (1 - Math.hypot(x / 1.0, z / 1.6));
    const r = 0.2 + 0.2 * h(3);
    const lean: V3 = [(h(4) - 0.5) * 0.5, 0.42 + 0.5 * h(5), (h(6) - 0.5) * 0.5];
    const base: V3 = [x, top - 0.25, z];
    const tip = add(base, [lean[0], lean[1] + 0.12, lean[2]]);
    const R = ringAt(base, lean, r, 5, h(7)), M = ringAt(add(base, [lean[0] * 0.55, lean[1] * 0.55, lean[2] * 0.55]), lean, r * 0.9, 5, h(7));
    for (let k = 0; k < 5; k++) {
      const j = (k + 1) % 5;
      const at: Attr = { ramp: ramps[i % 3], albedo: 0.35 + 0.35 * h(8 + k), gloss: 0.9, emit: 0.05 + 0.13 * h(20 + k), part: 12 + ((i * 5 + k) % 40) };
      b.poly([R[k], R[j], M[j], M[k]], at, base);
      b.poly([M[k], M[j], tip], at, base);
    }
  }
  shadow(b, [[-1.1, -1.7], [1.1, -1.7], [1.1, 1.7], [-1.1, 1.7]]);
  return b.build();
}

/** Five drums, one on its side. */
function drums(): MeshData {
  const b = new Solid();
  const drum = (a: V3, c: V3, at: Attr, part: number): void => {
    const p = (t: number): V3 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
    b.cyl(a, c, 0.36, 0.36, 10, on(at, { part }));
    for (const t of [0.02, 0.34, 0.66, 0.98]) b.cyl(p(t - 0.025), p(t + 0.025), 0.39, 0.39, 10, on(at, { albedo: (at.albedo ?? 0.4) * 1.25, part: part + 1 }));
    b.cyl(p(0.98), p(1.012), 0.3, 0.3, 10, on(dark, { part: part + 2 }));
  };
  const blue: Attr = { ramp: RAMP.SLATE, albedo: 0.4, gloss: 0.4 };
  const org: Attr = { ramp: RAMP.RUST, albedo: 0.55, gloss: 0.4 };
  const yel: Attr = { ramp: RAMP.HAZARD, albedo: 0.42, gloss: 0.4 };
  drum([-0.45, 0, 0], [-0.45, 1.1, 0], org, 10);
  drum([0.36, 0, 0.12], [0.36, 1.1, 0.12], blue, 13);
  drum([-0.05, 0, -0.74], [-0.05, 1.1, -0.74], yel, 16);
  drum([0.0, 1.13, -0.28], [0.0, 2.23, -0.28], org, 19);
  drum([-1.3, 0.38, 0.5], [-0.5, 0.38, 1.3], blue, 22);
  shadow(b, [[-1.5, -1.2], [0.9, -1.2], [0.9, 0.7], [-0.4, 1.5], [-1.7, 0.6]]);
  return b.build();
}

/** A low, wide mine loader with an empty bucket: about 6.4 m long. */
function loader(): MeshData {
  const b = new Solid();
  for (const s of [-1, 1]) for (const z of [-1.75, 1.15]) {
    b.cyl([s * 0.95, 0.85, z], [s * 1.6, 0.85, z], 0.85, 0.85, 12, (_, i) => (i < 0 ? on(dark, { albedo: 0.14 }) : on(dark, { mat: MAT.TREAD, albedo: 0.2, part: 10 })));
    b.cyl([s * 1.6, 0.85, z], [s * 1.66, 0.85, z], 0.46, 0.4, 8, on(paint, { mat: MAT.PLAIN, albedo: 0.5, part: 11 }));
    b.cyl([s * 1.66, 0.85, z], [s * 1.72, 0.85, z], 0.18, 0.16, 6, on(plain, { albedo: 0.6, part: 12 }));
  }
  const R = (z: number, w: number, y0: number, y1: number, k: number): V3[] => [[-w, y0, z], [w, y0, z], [w, y1 - k, z], [w - k, y1, z], [-w + k, y1, z], [-w, y1 - k, z]];
  b.skin([R(-3.1, 1.0, 0.75, 1.55, 0.2), R(-2.8, 1.15, 0.6, 1.95, 0.25), R(-0.7, 1.15, 0.6, 2.05, 0.25), R(-0.45, 1.05, 0.6, 1.7, 0.2)],
    (r, i) => (i < 0 ? on(steel, { mat: MAT.VENT, albedo: 0.4 }) : r === 1 && i === 3 ? on(steel, { mat: MAT.VENT, albedo: 0.5 }) : paint));
  b.skin([R(-0.3, 0.85, 0.65, 1.6, 0.15), R(2.1, 0.8, 0.65, 1.35, 0.15)], paint);
  // Cab with a cage, one pane still whole
  b.skin([[[-0.95, 1.9, -1.5], [0.05, 1.9, -1.5], [0.05, 1.9, -0.45], [-0.95, 1.9, -0.45]], [[-0.9, 2.95, -1.4], [0.0, 2.95, -1.4], [0.0, 2.95, -0.6], [-0.9, 2.95, -0.6]]], (_, i) => (i < 0 ? on(paint, { albedo: 0.5 }) : on(dark, { albedo: 0.07, gloss: 1.4, ramp: RAMP.COLD })));
  for (const [x, z] of [[-0.97, -1.52], [0.07, -1.52], [0.07, -0.43], [-0.97, -0.43]]) b.beam([x, 1.85, z], [x * 0.93, 3.02, z * 0.95], 0.1, 0.1, [0, 0, 1], paint);
  b.bbox([-0.45, 3.04, -1.0], [0.6, 0.06, 0.6], 0.03, stripes);
  b.cyl([-0.45, 3.1, -1.0], [-0.45, 3.32, -1.0], 0.12, 0.1, 8, { ramp: RAMP.SODIUM, albedo: 0.4, emit: 2.2, part: 13 });
  // Arms and bucket
  for (const s of [-1, 1]) {
    b.beam([s * 0.62, 1.55, 0.4], [s * 0.62, 1.05, 2.9], 0.2, 0.34, [0, 1, 0], on(paint, { albedo: 0.5 }));
    b.cyl([s * 0.62, 1.05, 0.9], [s * 0.62, 0.95, 2.5], 0.09, 0.07, 6, on(plain, { albedo: 0.7, gloss: 1 }));
  }
  const cut = (x: number): V3[] => [[x, 0.12, 2.75], [x, 0.06, 4.1], [x, 0.22, 4.1], [x, 0.35, 3.05], [x, 1.15, 2.8], [x, 1.25, 2.6], [x, 0.6, 2.55]];
  b.skin([cut(-1.45), cut(1.45)], on(rust, { mat: MAT.PLATE, albedo: 0.42 }));
  for (const x of [-1.45, 1.45]) b.poly([[x, 0.12, 2.75], [x, 0.1, 4.0], [x, 0.95, 3.3], [x, 1.2, 2.75]], on(rust, { albedo: 0.5, part: 14 }), [0, 0.6, 3]);
  for (const x of [-1.45, 1.45]) b.poly([[x * 0.985, 0.12, 2.75], [x * 0.985, 0.1, 4.0], [x * 0.985, 0.95, 3.3], [x * 0.985, 1.2, 2.75]], on(rust, { albedo: 0.3, part: 14 }), [x * 2, 0.6, 3]);
  for (let i = 0; i < 7; i++) b.beam([-1.26 + i * 0.42, 0.13, 4.0], [-1.26 + i * 0.42, 0.1, 4.45], 0.18, 0.12, [0, 1, 0], on(plain, { albedo: 0.6, part: 15 }), 0.2, 0.5);
  // Headlights: one dead
  for (const [x, e] of [[-0.55, 2.6], [0.55, 0]] as const) b.cyl([x, 1.5, 2.08], [x, 1.5, 2.2], 0.17, 0.17, 8, (_, i) => (i < 0 ? { ramp: RAMP.SODIUM, albedo: 0.3, gloss: 1, emit: e, part: 16 } : dark));
  shadow(b, [[-1.7, -3.1], [1.7, -3.1], [1.7, 2.4], [1.5, 4.2], [-1.5, 4.2], [-1.7, 2.4]]);
  return b.build();
}

/** Crates, one of them open. */
function crates(): MeshData {
  const b = new Solid();
  const box = (c: V3, h: number, at: Attr): void => {
    b.bbox(c, [h, h, h], 0.03, at);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.bbox([c[0] + sx * h, c[1], c[2] + sz * h], [0.07, h + 0.03, 0.07], 0.02, on(plain, { albedo: 0.3, part: 20 }));
    for (const s of [-1, 1]) {
      b.bbox([c[0], c[1] + s * h, c[2] - h], [h, 0.07, 0.05], 0.02, on(plain, { albedo: 0.3, part: 21 }));
      b.bbox([c[0] + s * h, c[1] + h, c[2]], [0.05, 0.07, h], 0.02, on(plain, { albedo: 0.3, part: 21 }));
    }
  };
  const wood: Attr = { ramp: RAMP.RUST, mat: MAT.WOOD, albedo: 0.42, gloss: 0.2, part: 22 };
  box([-0.7, 0.62, 0], 0.6, wood);
  box([0.72, 0.62, 0.15], 0.6, on(wood, { ramp: RAMP.ROCK, part: 23 }));
  box([-0.2, 1.75, 0.05], 0.5, on(steel, { albedo: 0.36, part: 24 }));
  shadow(b, [[-1.5, -0.8], [1.5, -0.8], [1.5, 0.95], [-1.5, 0.95]]);
  return b.build();
}

/** Register everything above. Call before the layer is built. */
export function registerMachines(l: MeshLayer): void {
  l.add('drill_body', drillPart(false), 8);
  l.add('drill_cutter', drillPart(true), 8);
  l.add('flood', flood(), 10);
  l.add('cart', cart(), 10);
  l.add('drums', drums(), 10);
  l.add('loader', loader(), 4);
  l.add('crates', crates(), 8);
}
