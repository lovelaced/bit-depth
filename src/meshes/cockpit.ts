// The cockpit, seen from the pilot's eye. The eye is the origin, +z looks through the windshield.
// Layout is composed in screen space for an 80 degree view: S(x, y, z) is the point that lands at
// normalized screen position (x, y) at depth z.
// Damage stages: 0.3 first lamps die, 0.45 star crack, 0.6 cable drops and sparks, 0.8 crack runs across.
import type { Gpu } from '../gpu/device.ts';
import { shader } from '../gpu/shader.ts';
import type { Basis } from '../engine/math.ts';
import { ypr } from '../engine/math.ts';
import { RAMP } from '../engine/ramps.ts';
import { Shared } from '../engine/shared.ts';
import { DEPTH_STATE, GBUFFER_TARGETS } from '../engine/types.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { DMG, MAT, Solid, ringAt } from './build.ts';
import { VERTEX_LAYOUT, add, cross, lerp3, mul, norm, sub } from './mesh.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';

const TX = Math.tan((40 * Math.PI) / 180);
const TY = (TX * 9) / 16;
const S = (x: number, y: number, z: number): V3 => [x * TX * z, y * TY * z, z];

const glassBasis: Basis = ypr(0, (-26 * Math.PI) / 180);
/** The map display: a 16:9 pane. basis.f points away from the pilot, into the glass. */
export const COCKPIT_GLASS = {
  center: [0, -0.214, 0.6] as V3,
  basis: glassBasis,
  halfW: 0.112,
  halfH: 0.063,
};

/** Camera pose, in cockpit space, from which the glass exactly fills a 16:9 frame. */
export function glassFillPose(fovX: number): { pos: V3; basis: Basis } {
  const g = COCKPIT_GLASS;
  const d = g.halfW / Math.tan(fovX / 2);
  return { pos: sub(g.center, mul(g.basis.f, d)), basis: g.basis };
}

export const COCKPIT_DAMAGE = { lamps: 0.3, star: 0.45, cable: 0.6, crack: 0.8 };

export function buildCockpit(): MeshData {
  const b = new Solid();
  const eye: V3 = [0, 0, 0];
  const D = COCKPIT_DAMAGE;
  const gray: Attr = { ramp: RAMP.STEEL, mat: MAT.PANEL, albedo: 0.5, gloss: 0.35, part: 1 };
  const lite: Attr = { ...gray, albedo: 0.66, part: 2 };
  const dark: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.16, gloss: 0.2, part: 3 };
  const rubber: Attr = { ramp: RAMP.SLATE, mat: MAT.CABLE, albedo: 0.16, gloss: 0.5, part: 4 };
  const sw: Attr = { ramp: RAMP.STEEL, mat: MAT.SWITCHES, albedo: 0.42, gloss: 0.3, emit: 1.0, part: 5 };
  const warn: Attr = { ramp: RAMP.HAZARD, mat: MAT.HAZARD, albedo: 0.5, gloss: 0.3, part: 6 };
  const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });
  const up: V3 = [0, 1, 0];

  /** Panel facing the pilot, with uv in meters measured along its own edges. */
  const panel = (p: readonly V3[], at: Attr) => {
    const x = norm(sub(p[1], p[0]));
    const n = norm(cross(x, sub(p[2], p[0])));
    const y = cross(n, x);
    const uv = p.map((q): [number, number] => {
      const d = sub(q, p[0]);
      return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], Math.abs(d[0] * y[0] + d[1] * y[1] + d[2] * y[2])];
    });
    const c = mul(p.reduce<V3>((s, q) => add(s, q), [0, 0, 0]), 1 / p.length);
    b.poly(p, at, lerp3(eye, c, 2), uv);
  };
  const lamp = (c: V3, r: number, ramp: number, emit: number, part: number, dies = 0) => {
    const f = norm(c);
    b.cyl(c, sub(c, mul(f, r * 0.7)), r * 1.45, r * 1.2, 6, on(dark, { albedo: 0.28 }));
    b.poly(ringAt(sub(c, mul(f, r * 0.75)), f, r, 6, 0.5), {
      ramp, mat: MAT.LAMP, albedo: 0.25, gloss: 1, emit, part, damage: dies ? DMG.scorch(dies) : 0,
    }, c);
  };
  const bolt = (c: V3, r = 0.006) => b.cyl(c, mul(c, 1 - (r * 1.1) / Math.hypot(...c)), r, r * 0.75, 6, on(lite, { mat: MAT.PLAIN, albedo: 0.72 }));

  // ---- Windshield frame ----
  for (const s of [-1, 1]) {
    const foot = S(s * 1.0, -0.72, 0.72);
    const knee = S(s * 0.93, 0.1, 0.7);
    const head = S(s * 0.7, 1.0, 0.6);
    b.beam(foot, knee, 0.07, 0.085, [0, 0, 1], gray, 0.3);
    b.beam(knee, head, 0.07, 0.085, [0, 0, 1], gray, 0.3);
    b.bbox(knee, [0.046, 0.034, 0.05], 0.012, lite);
    for (const t of [0.2, 0.5, 0.8]) bolt(add(lerp3(foot, knee, t), [-s * 0.008, 0, -0.045]));
    for (const t of [0.3, 0.62, 0.9]) bolt(add(lerp3(knee, head, t), [-s * 0.008, 0, -0.045]));
    // Conduit clipped along the pillar
    const off = (p: V3, k: number): V3 => add(p, [-s * (0.05 + k), 0, -0.03]);
    b.hose([off(foot, 0), off(lerp3(foot, knee, 0.5), 0.004), off(knee, 0.012), off(lerp3(knee, head, 0.5), 0.004), off(head, 0)], 0.009, 5, rubber);
    b.bbox(off(lerp3(foot, knee, 0.55), -0.004), [0.02, 0.012, 0.016], 0.004, lite);
    b.bbox(off(lerp3(knee, head, 0.6), -0.004), [0.02, 0.012, 0.016], 0.004, lite);

    // Side window: rear post, sill and header. Seen at wide field of view and when the ship banks.
    const rearLo: V3 = [s * 0.68, -0.2, 0.08];
    const rearHi: V3 = [s * 0.5, 0.44, 0.0];
    b.beam(rearLo, rearHi, 0.09, 0.09, [0, 0, 1], gray, 0.25);
    b.beam(add(foot, [s * 0.02, 0.01, 0]), rearLo, 0.075, 0.075, up, lite, 0.3);
    b.beam(head, rearHi, 0.07, 0.07, up, gray, 0.3);
    const strutA = lerp3(foot, rearLo, 0.52), strutB = lerp3(head, rearHi, 0.4);
    b.beam(strutA, strutB, 0.035, 0.045, [0, 0, 1], on(gray, { albedo: 0.42 }), 0.3);

    // Side wall below the sill
    panel([add(foot, [s * 0.02, -0.03, 0]), add(rearLo, [0, -0.04, 0]), [s * 0.66, -0.75, 0.05], [s * 0.6, -0.72, 0.62]], on(gray, { albedo: 0.4 }));
    // Side console: a sloped shelf of switches with a raised edge
    const c0: V3 = [s * 0.34, -0.36, 0.5], c1: V3 = [s * 0.62, -0.3, 0.5], c2: V3 = [s * 0.62, -0.38, 0.08], c3: V3 = [s * 0.34, -0.44, 0.08];
    panel([c0, c1, c2, c3], sw);
    b.beam(add(c0, [0, 0.006, 0]), add(c3, [0, 0.006, 0]), 0.03, 0.035, up, lite, 0.3);
    panel([c0, c3, [s * 0.32, -0.8, 0.1], [s * 0.32, -0.8, 0.5]], on(gray, { albedo: 0.34 }));

    // Overhead wing panel
    panel([add(head, [0, 0.02, 0]), add(rearHi, [0, 0.03, 0]), [s * 0.16, 0.5, 0.05], [s * 0.16, 0.42, 0.5]], on(gray, { albedo: 0.36 }));
  }

  // ---- Brow: a deep overhead bank ----
  const bl = S(-0.7, 0.97, 0.6), br = S(0.7, 0.97, 0.6);
  b.beam(bl, br, 0.06, 0.07, up, gray, 0.3);
  panel([add(bl, [0, 0.0, -0.04]), add(br, [0, 0.0, -0.04]), [0.3, 0.42, 0.28], [-0.3, 0.42, 0.28]], on(sw, { albedo: 0.36 }));
  b.bbox([0, 0.268, 0.545], [0.085, 0.022, 0.03], 0.008, lite);
  for (let i = 0; i < 4; i++) {
    lamp([-0.054 + i * 0.036, 0.265, 0.512], 0.0088, [RAMP.SODIUM, RAMP.PHOSPHOR, RAMP.PHOSPHOR, RAMP.TRIM][i], [1.6, 0.9, 0.9, 1.9][i], 20 + i, i === 1 ? D.lamps : i === 2 ? D.cable : 0);
  }

  // ---- Dash ----
  const lipY = -0.7;
  for (const s of [-1, 1]) {
    const a = S(s * 0.33, lipY - 0.04, 0.7), c = S(s * 1.0, lipY + 0.02, 0.72);
    b.beam(a, c, 0.05, 0.05, up, lite, 0.32);
    const lo0: V3 = [s * 0.15, -0.36, 0.5], lo1: V3 = [s * 0.46, -0.33, 0.5];
    panel([add(a, [0, -0.02, -0.02]), add(c, [0, -0.02, -0.02]), lo1, lo0], sw);
    // Hood between lip and bezel
    b.beam(a, S(s * 0.3, -0.98, 0.6), 0.05, 0.05, [0, 0, 1], gray, 0.3);
    bolt(add(lerp3(a, c, 0.12), [0, 0.004, -0.028]), 0.007);
    bolt(add(lerp3(a, c, 0.5), [0, 0.004, -0.028]), 0.007);
    bolt(add(lerp3(a, c, 0.9), [0, 0.004, -0.028]), 0.007);
    panel([lo0, lo1, [s * 0.4, -0.85, 0.42], [s * 0.15, -0.85, 0.42]], on(gray, { albedo: 0.3 }));
  }

  // Two small monitors, angled at the pilot
  const monitor = (c: V3, w: number, h: number, mat: number, ramp: number, part: number) => {
    const f = norm(c);
    const r = norm(cross(up, f));
    const u = cross(f, r);
    const q = (x: number, y: number, z: number): V3 => add(c, add(add(mul(r, x), mul(u, y)), mul(f, z)));
    const ring = (sx: number, sy: number, z: number): V3[] => [q(-sx, -sy, z), q(sx, -sy, z), q(sx, sy, z), q(-sx, sy, z)];
    b.skin([ring(w + 0.026, h + 0.024, 0.07), ring(w + 0.022, h + 0.02, -0.004), ring(w + 0.012, h + 0.01, -0.018)], (k, i) => (i < 0 ? null : on(lite, { albedo: k ? 0.72 : 0.5, part: part + 1 })));
    const o = ring(w + 0.012, h + 0.01, -0.018), n = ring(w, h, -0.006);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      b.poly([o[i], o[j], n[j], n[i]], on(dark, { albedo: 0.3, part: part + 1 }), q(0, 0, 0.3));
    }
    b.poly(n, { ramp, mat, albedo: 0.05, gloss: 1.2, emit: 1.5, part }, q(0, 0, 1), [[0, 1], [1, 1], [1, 0], [0, 0]]);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bolt(q(x * (w + 0.016), y * (h + 0.014), -0.012), 0.004);
  };
  monitor(S(-0.53, -0.82, 0.6), 0.058, 0.038, MAT.GAUGE, RAMP.PHOSPHOR, 40);
  monitor(S(0.53, -0.82, 0.6), 0.058, 0.033, MAT.DIGITS, RAMP.SODIUM, 44);

  // ---- Map display ----
  const g = COCKPIT_GLASS;
  const q = (x: number, y: number, z: number): V3 => add(g.center, add(add(mul(g.basis.r, x), mul(g.basis.u, y)), mul(g.basis.f, z)));
  const ring = (x: number, y: number, z: number, k: number): V3[] => [
    q(-x + k, -y, z), q(x - k, -y, z), q(x, -y + k, z), q(x, y - k, z), q(x - k, y, z), q(-x + k, y, z), q(-x, y - k, z), q(-x, -y + k, z),
  ];
  const W = g.halfW, H = g.halfH;
  b.skin([ring(W + 0.034, H + 0.036, 0.1, 0.02), ring(W + 0.032, H + 0.034, 0.0, 0.02), ring(W + 0.02, H + 0.022, -0.014, 0.014)],
    (k, i) => (i < 0 ? null : on(lite, { albedo: k ? 0.7 : 0.46, part: 30 })));
  // Flat bezel face, then a step down to the glass so the pane sits in a recess but nothing blocks it.
  const rect = (x: number, y: number, z: number): V3[] => [q(-x, -y, z), q(x, -y, z), q(x, y, z), q(-x, y, z)];
  const o = rect(W + 0.022, H + 0.024, -0.0135), n = rect(W + 0.004, H + 0.004, -0.0135), m = rect(W, H, 0);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.poly([o[i], o[j], n[j], n[i]], on(gray, { albedo: 0.55, part: 31 }), q(0, 0, 1));
    b.poly([n[i], n[j], m[j], m[i]], on(dark, { albedo: 0.12, part: 32 }), q(0, 0, 1));
  }
  b.poly(m, { ramp: RAMP.PHOSPHOR, mat: MAT.MAPGLASS, albedo: 0.05, gloss: 1, emit: 1, part: 33 }, q(0, 0, 1), [[0, 1], [1, 1], [1, 0], [0, 0]]);
  for (let i = 0; i < 5; i++) b.bbox(q(-0.064 + i * 0.032, -H - 0.0135, -0.016), [0.011, 0.005, 0.005], 0.002, on(lite, { mat: MAT.PLAIN, albedo: i === 3 ? 0.8 : 0.4, ramp: i === 3 ? RAMP.TRIM : RAMP.STEEL, part: 34 }));
  for (const s of [-1, 1]) {
    b.cyl(q(s * (W + 0.028), H * 0.5, 0), q(s * (W + 0.028), H * 0.5, -0.026), 0.012, 0.01, 8, on(dark, { albedo: 0.3, part: 35 }));
    b.cyl(q(s * (W + 0.028), -H * 0.5, 0), q(s * (W + 0.028), -H * 0.5, -0.026), 0.012, 0.01, 8, on(dark, { albedo: 0.3, part: 35 }));
    lamp(q(s * (W + 0.028), 0, -0.012), 0.006, s < 0 ? RAMP.PHOSPHOR : RAMP.SODIUM, 1.3, 36 + s, s < 0 ? D.lamps : 0);
  }
  // Access key slots on a hood above the display: blue, yellow, red.
  const slab = (x: number, y0: number, y1: number, z0: number, z1: number, at: Attr) =>
    b.skin([[q(-x, y0, z1), q(x, y0, z1), q(x - 0.006, y1, z1), q(-x + 0.006, y1, z1)], [q(-x, y0, z0), q(x, y0, z0), q(x - 0.004, y1 - 0.003, z0), q(-x + 0.004, y1 - 0.003, z0)]], at);
  slab(0.062, H + 0.018, H + 0.062, -0.02, 0.05, on(lite, { albedo: 0.62, part: 62 }));
  [RAMP.COLD, RAMP.HAZARD, RAMP.TRIM].forEach((ramp, i) => {
    const x = (i - 1) * 0.0375, y = H + 0.0445, z = -0.0215;
    const c = (dx: number, dy: number, dz: number): V3 => q(x + dx, y + dy, z + dz);
    b.poly([c(-0.0168, -0.0112, 0), c(0.0168, -0.0112, 0), c(0.0168, 0.0112, 0), c(-0.0168, 0.0112, 0)], on(dark, { albedo: 0.1, part: 63 }), q(0, 0, 1));
    b.poly([c(-0.0155, -0.0099, -0.0012), c(0.0155, -0.0099, -0.0012), c(0.0155, 0.0099, -0.0012), c(-0.0155, 0.0099, -0.0012)],
      { ramp, mat: MAT.KEYSLOT, albedo: 0.12, gloss: 1, emit: 2, part: 64 + i }, q(0, 0, 1), [[0, 1], [1, 1], [1, 0], [0, 0]]);
  });
  // Below the display
  panel([q(-W - 0.03, -H - 0.03, 0.01), q(W + 0.03, -H - 0.03, 0.01), [0.15, -0.8, 0.42], [-0.15, -0.8, 0.42]], on(gray, { albedo: 0.34 }));
  panel([q(-0.09, -H - 0.034, -0.012), q(0.09, -H - 0.034, -0.012), q(0.09, -H - 0.05, -0.004), q(-0.09, -H - 0.05, -0.004)], warn);

  // Lamps along the dash lip
  for (let i = 0; i < 3; i++) {
    lamp(S(-0.46 - i * 0.075, -0.625, 0.665), 0.0085, [RAMP.PHOSPHOR, RAMP.PHOSPHOR, RAMP.SODIUM][i], [0.8, 0.8, 1.5][i], 50 + i, i === 0 ? D.lamps : 0);
    lamp(S(0.46 + i * 0.075, -0.625, 0.665), 0.0085, [RAMP.COLD, RAMP.PHOSPHOR, RAMP.TRIM][i], [1.2, 0.8, 1.7][i], 53 + i, i === 1 ? D.star : 0);
  }

  // ---- Damage ----
  const pane = (x: number, y: number): V3 => S(x, y, 0.66);
  const crack = (pts: readonly (readonly [number, number])[], w: number, t: number) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pane(...pts[i]), r = pane(...pts[i + 1]);
      const d = norm(cross(sub(r, p), p));
      const w0 = w * (1 - i / pts.length), w1 = w * (1 - (i + 1) / pts.length);
      b.poly([add(p, mul(d, w0)), add(r, mul(d, w1)), sub(r, mul(d, w1)), sub(p, mul(d, w0))],
        { ramp: RAMP.WHITE, mat: MAT.CRACK, albedo: 0.9, gloss: 0, emit: 0.22, part: 60, damage: DMG.appear(t) }, mul(p, 2));
    }
  };
  const hx = 0.52, hy = 0.5;
  const spokes: [number, number][][] = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 0.698 + 0.2 * Math.sin(i * 5.1);
    const L = 0.1 + 0.07 * (0.5 + 0.5 * Math.sin(i * 3.7));
    const p = (k: number, j: number): [number, number] => [hx + Math.cos(a + j) * L * k, hy + Math.sin(a + j) * L * k * 1.7];
    spokes.push([[hx, hy], p(0.45, 0.12), p(1, -0.05)]);
  }
  for (const s of spokes) crack(s, 0.0016, D.star);
  for (let i = 0; i < spokes.length; i += 1) {
    const a = spokes[i][1], c = spokes[(i + 1) % spokes.length][1];
    if (i % 4 !== 2) crack([a, c], 0.0009, D.star);
  }
  crack([[hx, hy], [0.36, 0.62], [0.2, 0.6], [0.02, 0.78], [-0.1, 0.94]], 0.0024, D.crack);
  crack([[hx, hy], [0.62, 0.3], [0.7, 0.24], [0.74, -0.02], [0.88, -0.22]], 0.0024, D.crack);
  crack([[0.2, 0.6], [0.12, 0.46], [0.1, 0.36]], 0.0013, D.crack);
  crack([[0.7, 0.24], [0.6, 0.12], [0.6, -0.02], [0.52, -0.12]], 0.0014, D.crack);
  // A cable torn out of the brow. The shader swings part 61.
  const root: V3 = [-0.24, 0.262, 0.53];
  const drop = [0, 1, 2, 3, 4, 5].map((i): V3 => add(root, [0.012 * Math.sin(i * 1.1), -0.034 * i, -0.004 * i]));
  b.hose(drop, 0.0065, 5, on(rubber, { part: 61, damage: DMG.appear(D.cable), albedo: 0.22 }));
  const end = drop[5];
  for (let i = 0; i < 3; i++) b.beam(end, add(end, [0.008 * (i - 1), -0.018, 0.003 * i]), 0.0022, 0.0022, [0, 0, 1], { ramp: [RAMP.SODIUM, RAMP.TRIM, RAMP.COLD][i], albedo: 0.8, part: 61, damage: DMG.appear(D.cable) });
  for (let i = 0; i < 14; i++) {
    const h = 0.0028;
    const c = add(end, [0, -0.02, 0]);
    b.poly([add(c, [-h, -h, 0]), add(c, [h, -h, 0]), add(c, [h, h, 0]), add(c, [-h, h, 0])],
      { ramp: i % 3 ? RAMP.SODIUM : RAMP.WHITE, mat: MAT.SPARK, albedo: 0, emit: 4, part: 70 + i, damage: DMG.appear(D.cable) }, add(c, [0, 0, 1]));
  }
  return b.build();
}

export interface CockpitView {
  /** Eye position and orientation in the camera's space. Offset it from the camera to add sway. */
  pos: V3;
  basis: Basis;
  /** 0..1, persists through the demo. */
  damage: number;
  /** Number shown on the right monitor, or -1 for idle. */
  digits: number;
  /** Brightness of the map display. */
  glass: number;
  /** Overall power for lamps and monitors, 0..1. Drops during the blackout. */
  power: number;
  /** Lamps blink in alarm, 0..1. */
  alarm: number;
  /** Access keys held: 1 blue, 2 yellow, 4 red. */
  keys: number;
  /** 0..1 at the moment of collection. Flares the newest key held. */
  keyFlash: number;
}
export const defaultCockpitView = (): CockpitView => ({
  pos: [0, 0, 0], basis: ypr(0, 0), damage: 0, digits: -1, glass: 1, power: 1, alarm: 0, keys: 0, keyFlash: 0,
});

/** Draws the cockpit. `display` is a 960x540 rgba8unorm texture: r = brightness, g = ramp / 15. */
export class CockpitLayer implements Layer {
  private gpu: Gpu;
  private vb: GPUBuffer;
  private count: number;
  private ub: GPUBuffer;
  private u = new Float32Array(24);
  private group: GPUBindGroup;
  private layout: GPUBindGroupLayout;
  private pipe!: GPURenderPipeline;
  view: CockpitView = defaultCockpitView();
  visible = true;

  private constructor(gpu: Gpu, display: GPUTextureView) {
    this.gpu = gpu;
    const d = gpu.device;
    const m = buildCockpit();
    this.count = m.count;
    this.vb = d.createBuffer({ label: 'cockpit', size: m.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(this.vb, 0, m.vertices);
    this.ub = d.createBuffer({ label: 'cockpit view', size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.layout = d.createBindGroupLayout({
      label: 'cockpit',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    this.group = d.createBindGroup({
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer: this.ub } }, { binding: 1, resource: display }],
    });
  }

  static async create(gpu: Gpu, display: GPUTextureView): Promise<CockpitLayer> {
    const self = new CockpitLayer(gpu, display);
    const module = await shader(gpu, 'cockpit');
    self.pipe = await gpu.device.createRenderPipelineAsync({
      label: 'cockpit',
      layout: gpu.device.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), self.layout] }),
      vertex: { module, entryPoint: 'vs', buffers: [VERTEX_LAYOUT] },
      fragment: { module, entryPoint: 'fs', targets: GBUFFER_TARGETS },
      depthStencil: DEPTH_STATE,
      primitive: { cullMode: 'back', frontFace: 'cw' },
    });
    return self;
  }

  prepare(): void {
    if (!this.visible) return;
    const { u, view: v } = this;
    for (let r = 0; r < 3; r++) {
      u[r * 4] = v.basis.r[r];
      u[r * 4 + 1] = v.basis.u[r];
      u[r * 4 + 2] = v.basis.f[r];
      u[r * 4 + 3] = v.pos[r];
    }
    u[12] = v.damage;
    u[13] = v.digits;
    u[14] = v.glass;
    u[15] = v.power;
    u[16] = v.alarm;
    u[17] = v.keys;
    u[18] = v.keyFlash;
    this.gpu.queue.writeBuffer(this.ub, 0, u);
  }

  draw(pass: GPURenderPassEncoder, _f: FrameState): void {
    if (!this.visible) return;
    pass.setPipeline(this.pipe);
    pass.setBindGroup(1, this.group);
    pass.setVertexBuffer(0, this.vb);
    pass.draw(this.count);
  }
}
