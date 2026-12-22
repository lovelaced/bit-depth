// Debris, drifting furniture and the abandoned drill. All chunky, all flat shaded.
import { MAT, Solid, ringAt } from './build.ts';
import { add, mul, norm } from './mesh.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';
import { RAMP } from '../engine/ramps.ts';

const steel: Attr = { ramp: RAMP.STEEL, mat: MAT.PLATE, albedo: 0.42, gloss: 0.5, part: 1 };
const plain: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.36, gloss: 0.5, part: 2 };
const dark: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.1, gloss: 0.2, part: 3 };
const rust: Attr = { ramp: RAMP.RUST, mat: MAT.PLAIN, albedo: 0.45, gloss: 0.2, part: 4 };
const hazard: Attr = { ramp: RAMP.HAZARD, mat: MAT.HAZARD, albedo: 0.62, gloss: 0.3, part: 5 };
const wood: Attr = { ramp: RAMP.RUST, mat: MAT.WOOD, albedo: 0.55, gloss: 0.3, part: 6 };
const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });
const mk = (f: (b: Solid) => void) => (): MeshData => {
  const b = new Solid();
  f(b);
  return b.build();
};
const rnd = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// ---- Debris. Each piece is about 2 to 3 m across. ----

/** A wall panel torn off with a bent corner. */
const debrisPanel = mk((b) => {
  const z = 0.09;
  const P: V3[] = [[-1.2, -0.9, 0], [0.7, -1.0, 0], [1.25, -0.35, 0.12], [1.1, 0.95, 0], [-0.3, 1.0, 0], [-0.55, 0.62, 0.05], [-1.2, 0.75, 0]];
  const back = P.map((p): V3 => [p[0], p[1], p[2] + z]);
  const c: V3 = [0, 0, z / 2];
  const fan = (R: V3[], at: Attr, s: number) => {
    for (let i = 0; i < R.length; i++) b.poly([[0, 0, R === P ? 0 : z], R[i], R[(i + 1) % R.length]], at, [0, 0, s]);
  };
  fan(P, steel, 1);
  fan(back, on(rust, { albedo: 0.3 }), -1);
  for (let i = 0; i < P.length; i++) b.poly([P[i], P[(i + 1) % P.length], back[(i + 1) % P.length], back[i]], on(plain, { albedo: 0.7 }), c);
  b.beam([-1.0, -0.4, z + 0.05], [1.0, -0.5, z + 0.06], 0.14, 0.12, [0, 1, 0], rust);
  b.beam([-1.0, 0.35, z + 0.05], [0.95, 0.45, z + 0.06], 0.14, 0.12, [0, 1, 0], rust);
});

/** An I-beam snapped at one end. */
const debrisGirder = mk((b) => {
  const L = 1.7;
  b.bbox([0, 0.26, 0], [0.24, 0.045, L], 0.02, rust);
  b.bbox([0, -0.26, 0.12], [0.24, 0.045, L - 0.14], 0.02, rust);
  b.bbox([0, 0, 0.04], [0.045, 0.24, L - 0.08], 0.01, on(rust, { albedo: 0.34 }));
  for (const z of [-1.1, -0.1, 0.9]) b.bbox([0, 0, z], [0.2, 0.23, 0.035], 0.01, on(rust, { albedo: 0.55, part: 7 }));
  b.beam([0, 0.26, L], [0.18, 0.5, L + 0.35], 0.36, 0.06, [0, 1, 0], on(rust, { albedo: 0.6 }));
});

/** Half of a blast door, hazard edge first. */
const debrisDoor = mk((b) => {
  b.bbox([0, 0, 0], [1.1, 1.6, 0.16], 0.08, on(steel, { albedo: 0.5 }));
  b.bbox([1.04, 0, 0], [0.12, 1.5, 0.2], 0.04, hazard);
  for (const y of [-1.0, 0, 1.0]) b.bbox([-0.1, y, -0.19], [0.75, 0.16, 0.05], 0.03, on(steel, { albedo: 0.34, part: 8 }));
  b.cyl([-0.55, 0.5, -0.17], [-0.55, 0.5, -0.32], 0.26, 0.22, 8, on(plain, { albedo: 0.6, part: 9 }));
  b.bbox([-0.55, 0.5, -0.34], [0.22, 0.04, 0.03], 0.01, on(hazard, { mat: MAT.PLAIN, part: 10 }));
  b.bbox([0.3, 1.25, -0.2], [0.24, 0.1, 0.03], 0.01, { ramp: RAMP.TRIM, albedo: 0.4, emit: 1.6, part: 11 });
});

/** A lamp fitting still burning, with its bracket and cable. */
const debrisLamp = mk((b) => {
  b.bbox([0, 0, 0], [0.62, 0.2, 0.2], 0.06, on(plain, { albedo: 0.3 }));
  b.bbox([0, -0.2, 0], [0.5, 0.06, 0.13], 0.03, { ramp: RAMP.SODIUM, albedo: 0.4, emit: 3.2, part: 12 });
  for (const x of [-0.42, -0.14, 0.14, 0.42]) b.bbox([x, -0.24, 0], [0.022, 0.07, 0.19], 0.01, plain);
  b.beam([0, 0.18, 0], [0.05, 0.62, 0.1], 0.14, 0.09, [0, 0, 1], rust);
  b.hose([[0.55, 0.05, 0], [0.85, 0.14, 0.1], [1.0, -0.1, 0.18], [1.3, -0.16, 0.05], [1.38, -0.42, 0]], 0.045, 5, on(dark, { ramp: RAMP.SLATE, albedo: 0.2 }));
});

const boulder = (seed: number, r: number, squash: V3) => mk((b) => {
  const n = 7, m = 5;
  const rings: V3[][] = [];
  for (let i = 0; i <= m; i++) {
    const p = (i / m) * Math.PI;
    rings.push(Array.from({ length: n }, (_, k): V3 => {
      const a = ((k + (i % 2) * 0.5) / n) * Math.PI * 2;
      const j = i === 0 || i === m ? 0.85 : 0.72 + 0.5 * rnd(seed + i * 13 + k * 7);
      const s = Math.max(Math.sin(p), 0.002);
      return [r * j * s * Math.cos(a) * squash[0], -r * j * Math.cos(p) * squash[1], r * j * s * Math.sin(a) * squash[2]];
    }));
  }
  for (let i = 0; i < m; i++) {
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const at: Attr = { ramp: rnd(seed + i * 3 + k) > 0.8 ? RAMP.SLATE : RAMP.ROCK, mat: MAT.ROCKY, albedo: 0.42 + 0.2 * rnd(seed + i * 31 + k * 17), gloss: 0.15, part: 13 + ((i * n + k) % 9) };
      b.poly([rings[i][k], rings[i][j], rings[i + 1][k]], at, [0, 0, 0]);
      b.poly([rings[i][j], rings[i + 1][j], rings[i + 1][k]], at, [0, 0, 0]);
    }
  }
});

/** A bundle of torn pipe with one length of colored glass. */
const debrisPipes = mk((b) => {
  b.cyl([-0.3, 0, -1.4], [-0.3, 0.1, 1.2], 0.16, 0.16, 8, on(plain, { albedo: 0.4 }));
  b.cyl([0.1, 0.08, -1.0], [0.15, 0, 1.5], 0.2, 0.2, 8, { ramp: RAMP.VEIN_A, albedo: 0.4, gloss: 1.5, emit: 0.9, part: 14 });
  for (const z of [-0.95, 0.2, 1.4]) b.cyl([0.12, 0.05, z - 0.07], [0.12, 0.05, z + 0.07], 0.25, 0.25, 8, on(plain, { albedo: 0.55, part: 15 }));
  b.cyl([0.48, -0.05, -1.2], [0.42, 0.02, 0.7], 0.11, 0.11, 6, rust);
  b.bbox([0.08, 0.02, -0.5], [0.62, 0.05, 0.08], 0.02, hazard);
  b.bbox([0.08, 0.02, 0.8], [0.62, 0.05, 0.08], 0.02, hazard);
});

/** A console with its screens still lit. */
const debrisConsole = mk((b) => {
  b.skin([
    [[-0.9, -0.7, -0.4], [0.9, -0.7, -0.4], [0.9, 0.1, -0.4], [-0.9, 0.1, -0.4]],
    [[-0.9, -0.7, 0.45], [0.9, -0.7, 0.45], [0.9, 0.85, 0.45], [-0.9, 0.85, 0.45]],
  ], steel);
  const scr = (x: number, w: number, ramp: number, part: number) => {
    const p = (dx: number, t: number): V3 => [x + dx, 0.1 + 0.75 * t + 0.012, -0.4 + 0.85 * t - 0.012];
    b.poly([p(-w, 0.45), p(w, 0.45), p(w, 0.9), p(-w, 0.9)], { ramp, albedo: 0.1, emit: 1.5, part }, [x, -0.6, 0.4]);
    b.poly([p(-w, 0.12), p(w, 0.12), p(w, 0.3), p(-w, 0.3)], on(dark, { mat: MAT.TREAD, albedo: 0.5, part: part + 1 }), [x, -0.6, 0.4]);
  };
  scr(-0.45, 0.34, RAMP.PHOSPHOR, 16);
  scr(0.4, 0.38, RAMP.COLD, 18);
});

// ---- Furniture. Real sizes, a touch exaggerated. Origin near the middle so it tumbles well. ----

const table = mk((b) => {
  b.bbox([0, 0.36, 0], [0.95, 0.05, 0.6], 0.02, wood);
  b.bbox([0, 0.27, 0], [0.82, 0.05, 0.48], 0.01, on(wood, { albedo: 0.36 }));
  for (const x of [-0.8, 0.8]) for (const z of [-0.46, 0.46]) b.beam([x, 0.3, z], [x * 1.02, -0.45, z * 1.02], 0.11, 0.11, [0, 0, 1], on(wood, { albedo: 0.46, part: 7 }), 0.2, 0.7);
  b.cyl([0.3, 0.41, 0.1], [0.3, 0.58, 0.1], 0.07, 0.085, 6, { ramp: RAMP.WHITE, mat: MAT.ENAMEL, albedo: 0.7, gloss: 0.7, part: 8 });
});

const chair = mk((b) => {
  b.bbox([0, 0, 0], [0.27, 0.045, 0.27], 0.015, on(wood, { ramp: RAMP.SODIUM, albedo: 0.4 }));
  for (const x of [-0.22, 0.22]) {
    b.beam([x, 0, 0.22], [x, -0.5, 0.26], 0.065, 0.065, [0, 0, 1], on(wood, { part: 7 }));
    b.beam([x, 0, -0.22], [x, -0.5, -0.27], 0.065, 0.065, [0, 0, 1], on(wood, { part: 7 }));
    b.beam([x, 0, -0.23], [x * 0.96, 0.66, -0.33], 0.065, 0.065, [0, 0, 1], on(wood, { part: 7 }));
  }
  for (const y of [0.24, 0.42, 0.6]) b.bbox([0, y, -0.25 - y * 0.13], [0.21, 0.05, 0.018], 0.008, on(wood, { ramp: RAMP.SODIUM, albedo: 0.42, part: 8 }));
});

const floorLamp = mk((b) => {
  b.cyl([0, -0.9, 0], [0, -0.84, 0], 0.24, 0.2, 8, on(plain, { albedo: 0.3 }));
  b.cyl([0, -0.84, 0], [0, 0.5, 0], 0.028, 0.028, 6, on(plain, { ramp: RAMP.HAZARD, albedo: 0.5 }));
  b.cyl([0, 0.42, 0], [0, 0.86, 0], 0.33, 0.17, 8, { ramp: RAMP.SODIUM, mat: MAT.FABRIC, albedo: 0.5, emit: 1.3, part: 8 }, true, true);
  b.ball([0, 0.46, 0], [0.09, 0.09, 0.09], 6, 4, { ramp: RAMP.WHITE, albedo: 0.5, emit: 4, part: 9 });
});

const bookshelf = mk((b) => {
  const W = 0.62, H = 1.05, Z = 0.2;
  for (const x of [-W, W]) b.bbox([x, 0, 0], [0.04, H, Z], 0.01, wood);
  b.bbox([0, 0, Z], [W, H, 0.02], 0.005, on(wood, { albedo: 0.28, part: 9 }));
  for (let i = 0; i < 5; i++) {
    const y = -H + 0.04 + i * ((2 * H - 0.08) / 4);
    b.bbox([0, y, 0], [W, 0.03, Z], 0.008, on(wood, { part: 7 }));
    if (i < 4) {
      const y0 = y + 0.03, y1 = y + 0.46, z = -Z * 0.55;
      const n = 11;
      b.poly([[-W + 0.05, y0, z], [W - 0.05, y0, z], [W - 0.05, y1, z], [-W + 0.05, y1, z]],
        { ramp: RAMP.RUST, mat: MAT.BOOKS, albedo: 0.62, gloss: 0.3, part: 10 + i }, [0, y0, 1], [[i * 17, 0], [i * 17 + n, 0], [i * 17 + n, 1], [i * 17, 1]]);
    }
  }
});

const bathtub = mk((b) => {
  const en: Attr = { ramp: RAMP.WHITE, mat: MAT.ENAMEL, albedo: 0.72, gloss: 0.8, part: 6 };
  const oval = (y: number, rx: number, rz: number, tilt = 0): V3[] => Array.from({ length: 12 }, (_, i): V3 => {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    return [x, y + (x > 0 ? tilt * (x / rx) ** 2 : 0), Math.sin(a) * rz];
  });
  const out = [oval(-0.34, 0.58, 0.24), oval(-0.18, 0.76, 0.35), oval(0.22, 0.88, 0.42, 0.1), oval(0.27, 0.94, 0.47, 0.1), oval(0.3, 0.9, 0.44, 0.1)];
  b.skin(out, en, true, false);
  const inn = [oval(0.3, 0.9, 0.44, 0.1), oval(0.2, 0.8, 0.35, 0.1), oval(-0.2, 0.62, 0.24)];
  for (let r = 0; r < 2; r++) for (let i = 0; i < 12; i++) {
    const j = (i + 1) % 12;
    const c = mul(add(add(inn[r][i], inn[r][j]), add(inn[r + 1][i], inn[r + 1][j])), 0.25);
    b.poly([inn[r][i], inn[r][j], inn[r + 1][j], inn[r + 1][i]], on(en, { part: 7, albedo: 0.6 }), [c[0] * 3, c[1] - 0.6, c[2] * 3]);
  }
  b.poly(inn[2], on(en, { part: 7, albedo: 0.5 }), [0, -1, 0]);
  for (const x of [-0.5, 0.5]) for (const z of [-0.2, 0.2]) {
    b.beam([x, -0.28, z], [x * 1.12, -0.46, z * 1.3], 0.1, 0.1, [0, 0, 1], on(plain, { ramp: RAMP.HAZARD, albedo: 0.55, gloss: 0.9, part: 8 }), 0.3, 0.6);
    b.ball([x * 1.14, -0.49, z * 1.34], [0.065, 0.05, 0.065], 6, 4, on(plain, { ramp: RAMP.HAZARD, albedo: 0.55, gloss: 0.9, part: 8 }));
  }
  b.hose([[-0.86, 0.3, 0], [-0.86, 0.6, 0], [-0.78, 0.68, 0], [-0.64, 0.62, 0]], 0.035, 6, on(plain, { ramp: RAMP.HAZARD, albedo: 0.6, gloss: 0.9, part: 9 }));
});

const piano = mk((b) => {
  const lac: Attr = { ramp: RAMP.SLATE, mat: MAT.PLAIN, albedo: 0.16, gloss: 1.6, part: 6 };
  // Curved case, seen from above: straight bass side, waist on the treble side.
  const plan: [number, number][] = [[-0.75, -0.6], [0.75, -0.6], [0.75, -0.05], [0.6, 0.28], [0.32, 0.5], [0.18, 0.8], [-0.02, 1.12], [-0.4, 1.24], [-0.75, 1.05]];
  const lay = (y: number, k = 1): V3[] => plan.map(([x, z]) => [x * k, y, z * k]);
  const lo = lay(-0.12), hi = lay(0.2);
  const c: V3 = [-0.1, 0.05, 0.2];
  for (let i = 0; i < plan.length; i++) b.poly([lo[i], lo[(i + 1) % 9], hi[(i + 1) % 9], hi[i]], lac, c);
  const flat = (R: V3[], at: Attr, inside: V3) => { for (let i = 0; i < R.length; i++) b.poly([[-0.2, R[0][1], 0.2], R[i], R[(i + 1) % R.length]], at, inside); };
  flat(lo, lac, c);
  flat(hi, on(lac, { ramp: RAMP.HAZARD, albedo: 0.42, gloss: 1.2, part: 7 }), c); // soundboard
  for (let i = 0; i < 9; i++) b.beam([-0.62 + i * 0.13, 0.215, -0.15], [-0.62 + i * 0.09, 0.215, 1.0 - i * 0.085], 0.012, 0.012, [0, 1, 0], on(plain, { albedo: 0.8, gloss: 1, part: 8 }));
  // Lid, propped open
  const hinge = (p: readonly [number, number]): V3 => {
    const d = p[0] + 0.75;
    return [-0.75 + d * Math.cos(0.72), 0.24 + d * Math.sin(0.72), p[1]];
  };
  const lid = plan.filter((_, i) => i > 1 || i === 0).map(hinge);
  const lidTop = lid.map((p): V3 => add(p, [-0.03, 0.035, 0]));
  const lc: V3 = add(mul(lid.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / lid.length), [-0.015, 0.017, 0]);
  for (let i = 0; i < lid.length; i++) {
    const j = (i + 1) % lid.length;
    b.poly([lc, lid[i], lid[j]], lac, add(lc, [-0.5, 0.6, 0]));
    b.poly([lc, lidTop[i], lidTop[j]], lac, add(lc, [0.5, -0.6, 0]));
    b.poly([lid[i], lid[j], lidTop[j], lidTop[i]], lac, lc);
  }
  b.beam([0.5, 0.2, 0.1], [0.24, 0.98, 0.1], 0.035, 0.035, [0, 0, 1], on(plain, { ramp: RAMP.HAZARD, part: 9 }));
  // Keyboard
  b.bbox([0, 0.02, -0.74], [0.76, 0.06, 0.16], 0.02, on(lac, { part: 10 }));
  b.poly([[-0.68, 0.085, -0.87], [0.68, 0.085, -0.87], [0.68, 0.085, -0.62], [-0.68, 0.085, -0.62]],
    { ramp: RAMP.WHITE, mat: MAT.KEYS, albedo: 0.72, gloss: 0.6, part: 11 }, [0, -1, -0.7], [[0, 0], [28, 0], [28, 1], [0, 1]]);
  b.bbox([0, 0.3, -0.5], [0.4, 0.16, 0.015], 0.01, on(lac, { albedo: 0.24, part: 12 }));
  for (const [x, z] of [[-0.62, -0.5], [0.62, -0.5], [-0.42, 0.98]] as const) {
    b.beam([x, -0.12, z], [x, -0.72, z], 0.16, 0.16, [0, 0, 1], on(lac, { part: 13 }), 0.3, 0.55);
    b.ball([x, -0.76, z], [0.055, 0.055, 0.055], 6, 4, on(plain, { ramp: RAMP.HAZARD, part: 14 }));
  }
});

// ---- The drill: a crouching machine about 8 m long with one enormous cutter. Cutter points along +z. ----
const drill = mk((b) => {
  const body = on(steel, { ramp: RAMP.HAZARD, albedo: 0.4 });
  // Tracks
  for (const s of [-1, 1]) {
    const prof: [number, number][] = [[-3.4, 0.25], [-2.9, 0.85], [1.0, 0.85], [1.6, 0.35], [1.1, 0], [-2.9, 0]];
    b.skin([prof.map(([z, y]): V3 => [s * 1.05, y - 2.3, z]), prof.map(([z, y]): V3 => [s * 1.95, y - 2.3, z])],
      (_, i) => (i < 0 ? on(dark, { albedo: 0.2 }) : on(rust, { mat: MAT.TREAD, albedo: 0.42 })));
    for (let i = 0; i < 5; i++) b.cyl([s * 1.95, -1.9, -2.7 + i * 0.85], [s * 2.05, -1.9, -2.7 + i * 0.85], 0.32, 0.26, 8, on(plain, { albedo: 0.46, part: 20 }));
    b.bbox([s * 1.5, -1.32, -1.0], [0.55, 0.09, 2.3], 0.04, on(hazard, { part: 21 }));
    // Outriggers clawing at the floor
    b.beam([s * 1.2, -0.6, -2.4], [s * 2.8, -0.2, -3.0], 0.36, 0.36, [0, 1, 0], body);
    b.beam([s * 2.8, -0.15, -3.0], [s * 3.3, -2.2, -3.3], 0.3, 0.3, [0, 0, 1], on(plain, { albedo: 0.4, part: 22 }), 0.2, 0.6);
    b.beam([s * 1.1, -0.4, 0.4], [s * 2.6, 0.1, 1.1], 0.34, 0.34, [0, 1, 0], body);
    b.beam([s * 2.6, 0.15, 1.1], [s * 3.0, -2.25, 1.6], 0.28, 0.28, [0, 0, 1], on(plain, { albedo: 0.4, part: 22 }), 0.2, 0.6);
    for (const p of [[s * 3.3, -2.24, -3.3], [s * 3.0, -2.24, 1.6]] as V3[]) b.bbox(p, [0.4, 0.08, 0.4], 0.04, on(plain, { albedo: 0.3, part: 23 }));
  }
  // Hull: hunched, with an armored engine deck
  const R = (z: number, w: number, y0: number, y1: number, k: number): V3[] => [
    [-w, y0, z], [w, y0, z], [w, y1 - k, z], [w - k, y1, z], [-w + k, y1, z], [-w, y1 - k, z],
  ];
  b.skin([R(-3.7, 0.9, -1.3, 0.3, 0.3), R(-3.2, 1.25, -1.5, 0.9, 0.45), R(-1.2, 1.35, -1.5, 1.45, 0.55), R(0.4, 1.2, -1.3, 1.0, 0.5), R(1.0, 0.95, -0.95, 0.75, 0.4)],
    (r, i) => (i < 0 ? on(steel, { mat: MAT.VENT }) : i === 3 && r === 1 ? on(steel, { mat: MAT.VENT, albedo: 0.5 }) : body));
  // Cab: one dark slit, one dead eye
  b.skin([[[-1.15, 1.0, -0.9], [-0.25, 1.35, -0.9], [-0.3, 2.05, -0.7], [-1.05, 2.05, -0.7]], [[-1.1, 0.9, 0.5], [-0.25, 0.95, 0.5], [-0.32, 1.7, 0.2], [-1.0, 1.7, 0.2]]], body);
  b.poly([[-1.0, 1.32, 0.42], [-0.34, 1.32, 0.42], [-0.36, 1.6, 0.27], [-0.96, 1.6, 0.27]], { ramp: RAMP.COLD, albedo: 0.06, gloss: 1.5, part: 24 }, [-0.7, 1.4, -0.5]);
  for (const [x, y] of [[0.45, 1.35], [0.95, 1.2]]) {
    b.cyl([x, y, 0.1], [x, y, 0.55], 0.2, 0.26, 8, on(plain, { albedo: 0.4, part: 25 }));
    b.poly(ringAt([x, y, 0.56], [0, 0, 1], 0.2, 8, 0.5), { ramp: RAMP.SODIUM, albedo: 0.35, gloss: 1, emit: x < 0.5 ? 0.9 : 0, part: 26 }, [x, y, 0]);
  }
  // Exhaust stacks and tanks
  for (const x of [0.35, 0.8]) b.cyl([x, 1.2, -2.5], [x, 2.5, -2.7], 0.16, 0.16, 6, on(rust, { part: 27 }));
  b.lathe([-0.75, 1.25, -3.1], [0, 0, 1], [[0, 0.2], [0.2, 0.42], [1.4, 0.42], [1.6, 0.2]], 8, { ramp: RAMP.VEIN_A, albedo: 0.35, gloss: 1.3, emit: 0.55, part: 28 });
  for (const z of [-2.8, -2.0]) b.cyl([-0.75, 1.25, z - 0.06], [-0.75, 1.25, z + 0.06], 0.47, 0.47, 8, on(plain, { albedo: 0.5, part: 29 }));
  // Neck: rams around a rotating collar
  b.lathe([0, -0.1, 0.9], [0, 0, 1], [[0, 0.95], [0.3, 1.1], [0.55, 1.1], [0.7, 0.9], [1.1, 0.8]], 10, on(plain, { albedo: 0.42, part: 30 }));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    b.cyl([Math.cos(a) * 1.05, -0.1 + Math.sin(a) * 1.05, 0.6], [Math.cos(a) * 1.35, -0.1 + Math.sin(a) * 1.35, 2.05], 0.12, 0.12, 6, on(plain, { albedo: 0.65, gloss: 1, part: 31 }));
  }
  // Cutter head: a stepped cone of toothed rings
  const o: V3 = [0, -0.1, 0];
  const cone: [number, number][] = [[2.0, 1.35], [2.15, 1.75], [2.6, 1.7], [3.4, 1.15], [4.2, 0.6], [4.9, 0.12]];
  const n = 12;
  b.poly(ringAt(add(o, [0, 0, cone[0][0]]), [0, 0, 1], cone[0][1], n, 0.5), on(plain, { albedo: 0.24, part: 34 }), [0, -0.1, 4]);
  b.poly(ringAt(add(o, [0, 0, cone[5][0]]), [0, 0, 1], cone[5][1], n, 0.5), on(plain, { albedo: 0.6, part: 34 }), [0, -0.1, 2]);
  for (let k = 0; k + 1 < cone.length; k++) {
    const A = ringAt(add(o, [0, 0, cone[k][0]]), [0, 0, 1], cone[k][1], n, 0.5);
    const B = ringAt(add(o, [0, 0, cone[k + 1][0]]), [0, 0, 1], cone[k + 1][1], n, 0.5);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const z0 = (cone[k][0] - 2) / 2.9, z1 = (cone[k + 1][0] - 2) / 2.9;
      b.poly([A[i], A[j], B[j], B[i]], { ramp: RAMP.STEEL, mat: MAT.DRILL, albedo: 0.55, gloss: 0.9, part: 32 }, [0, -0.1, (cone[k][0] + cone[k + 1][0]) / 2],
        [[i / n, z0], [(i + 1) / n, z0], [(i + 1) / n, z1], [i / n, z1]]);
    }
    if (k > 0) for (let i = 0; i < 9 - k; i++) { // teeth
      const a = (i / (9 - k)) * Math.PI * 2 + k * 0.7;
      const r = cone[k][1] * 0.93 - 0.03;
      const p: V3 = [Math.cos(a) * r, -0.1 + Math.sin(a) * r, cone[k][0] + 0.12];
      const dir = norm([Math.cos(a) * 0.8 - Math.sin(a) * 0.5, Math.sin(a) * 0.8 + Math.cos(a) * 0.5, 0.9]);
      b.beam(p, add(p, mul(dir, 0.5)), 0.26, 0.22, [0, 0, 1], on(plain, { ramp: RAMP.HAZARD, albedo: 0.6, gloss: 1, part: 33 }), 0.2, 0.25);
    }
  }
});

/** Everything loose, by name. `size` is the rough largest dimension in meters. */
export const PROPS: Record<string, { build: () => MeshData; size: number }> = {
  debris_panel: { build: debrisPanel, size: 2.5 },
  debris_girder: { build: debrisGirder, size: 3.6 },
  debris_door: { build: debrisDoor, size: 3.3 },
  debris_lamp: { build: debrisLamp, size: 2 },
  debris_pipes: { build: debrisPipes, size: 2.9 },
  debris_console: { build: debrisConsole, size: 1.9 },
  debris_rock_a: { build: boulder(3, 1.1, [1, 0.8, 1.15]), size: 2.4 },
  debris_rock_b: { build: boulder(41, 0.9, [0.7, 1, 1.5]), size: 2.5 },
  debris_rock_c: { build: boulder(77, 0.6, [1.2, 0.7, 0.9]), size: 1.4 },
  table: { build: table, size: 1.9 },
  chair: { build: chair, size: 1.2 },
  floor_lamp: { build: floorLamp, size: 1.8 },
  bookshelf: { build: bookshelf, size: 2.1 },
  bathtub: { build: bathtub, size: 1.9 },
  piano: { build: piano, size: 2.2 },
  drill: { build: drill, size: 8.8 },
};
export const DEBRIS_NAMES = Object.keys(PROPS).filter((k) => k.startsWith('debris_'));
export const FURNITURE_NAMES = ['table', 'chair', 'floor_lamp', 'bookshelf', 'bathtub', 'piano'] as const;
