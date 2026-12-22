// The cockpit, seen from the pilot's eye. The eye is the origin, +z looks through the windshield.
// Everything is kept thin and low: two raked pillars, a slim dash, and past the glass our own nose and guns.
// Layout is composed in screen space for an 80 degree view: S(x, y, z) is the point that lands at
// normalized screen position (x, y) at depth z. The canopy header sits just above that frame.
// Damage stages: 0.3 first lamps die, 0.45 star crack, 0.6 cable drops and sparks, 0.8 crack runs across.
// Part ids 61 and 70 up are animated by cockpit.wgsl.
import type { Basis } from '../engine/math.ts';
import { ypr } from '../engine/math.ts';
import { RAMP } from '../engine/ramps.ts';
import { DMG, MAT, Solid, ringAt } from './build.ts';
import { add, cross, dot, lerp3, mul, norm, sub } from './mesh.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';

const TX = Math.tan((40 * Math.PI) / 180);
const TY = (TX * 9) / 16;
const S = (x: number, y: number, z: number): V3 => [x * TX * z, y * TY * z, z];

/** The map display: a 16:9 pane. basis.f points away from the pilot, into the glass. */
export const COCKPIT_GLASS = {
  center: [0, -0.221, 0.6] as V3,
  basis: ypr(0, (-25 * Math.PI) / 180) as Basis,
  halfW: 0.1,
  halfH: 0.05625,
};

/** Camera pose, in cockpit space, from which the glass exactly fills a 16:9 frame. */
export function glassFillPose(fovX: number): { pos: V3; basis: Basis } {
  const g = COCKPIT_GLASS;
  const d = g.halfW / Math.tan(fovX / 2);
  return { pos: sub(g.center, mul(g.basis.f, d)), basis: g.basis };
}

export const COCKPIT_DAMAGE = { lamps: 0.3, star: 0.45, cable: 0.6, crack: 0.8 };

const D = COCKPIT_DAMAGE;
const eye: V3 = [0, 0, 0];
const up: V3 = [0, 1, 0];
const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });
const gray: Attr = { ramp: RAMP.STEEL, mat: MAT.PANEL, albedo: 0.46, gloss: 0.4, part: 1 };
const lite: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.66, gloss: 0.6, part: 2 };
const dark: Attr = { ramp: RAMP.STEEL, mat: MAT.PLAIN, albedo: 0.14, gloss: 0.25, part: 3 };
const rubber: Attr = { ramp: RAMP.SLATE, mat: MAT.CABLE, albedo: 0.16, gloss: 0.5, part: 4 };
const sw: Attr = { ramp: RAMP.STEEL, mat: MAT.SWITCHES, albedo: 0.36, gloss: 0.3, emit: 1, part: 5 };
const paint: Attr = { ramp: RAMP.HULL, mat: MAT.PLAIN, albedo: 0.55, gloss: 0.5, part: 6 };
const red: Attr = { ramp: RAMP.TRIM, mat: MAT.PLAIN, albedo: 0.6, gloss: 0.5, part: 7 };

class Pit extends Solid {
  /** Panel facing the pilot, with uv in meters measured along its own edges. */
  panel(p: readonly V3[], at: Attr): void {
    const x = norm(sub(p[1], p[0]));
    const y = cross(norm(cross(x, sub(p[2], p[0]))), x);
    const uv = p.map((q): [number, number] => { const d = sub(q, p[0]); return [dot(d, x), Math.abs(dot(d, y))]; });
    const c = mul(p.reduce<V3>((s, q) => add(s, q), eye), 1 / p.length);
    this.poly(p, at, lerp3(eye, c, 2), uv);
  }
  lamp(c: V3, r: number, ramp: number, emit: number, part: number, dies = 0): void {
    const f = norm(c);
    this.cyl(c, sub(c, mul(f, r * 0.5)), r * 1.35, r * 1.2, 6, on(dark, { albedo: 0.3 }));
    this.poly(ringAt(sub(c, mul(f, r * 0.55)), f, r, 6, 0.5), { ramp, mat: MAT.LAMP, albedo: 0.25, gloss: 1, emit, part, damage: dies ? DMG.scorch(dies) : 0 }, c);
  }
  bolt(c: V3, toEye: V3, r = 0.0035): void {
    this.cyl(c, add(c, mul(toEye, r * 0.9)), r, r * 0.7, 6, on(lite, { albedo: 0.72, line: 0.5 }));
  }
}

/** A flat frame of reference on an instrument: x right, y up, z away from the pilot. */
type Local = (x: number, y: number, z: number) => V3;
const local = (c: V3, r: V3, u: V3, f: V3): Local => (x, y, z) => add(c, add(add(mul(r, x), mul(u, y)), mul(f, z)));
const rect = (q: Local, x: number, y: number, z: number): V3[] => [q(-x, -y, z), q(x, -y, z), q(x, y, z), q(-x, y, z)];
const UV: readonly (readonly [number, number])[] = [[0, 1], [1, 1], [1, 0], [0, 0]];

export function buildCockpit(): MeshData {
  const b = new Pit();
  frame(b);
  dash(b);
  mapConsole(b);
  outside(b);
  damage(b);
  return b.build();
}

/** Pillars, header, roof rails, side windows. */
function frame(b: Pit): void {
  const post = on(gray, { albedo: 0.42 });
  for (const s of [-1, 1]) {
    const foot = S(s * 0.88, -0.745, 0.74), head = S(s * 1.02, 1.14, 0.53);
    const sill: V3 = [s * 0.60, -0.25, 0.04], roof: V3 = [s * 0.3, 0.36, 0.0];
    // Windshield pillar: a thin blade, edge toward the pilot, with a lit seal along the glass
    b.beam(foot, head, 0.014, 0.032, [0, 0, 1], post, 0.35);
    b.beam(add(foot, [-s * 0.009, 0, -0.008]), add(head, [-s * 0.009, 0, -0.008]), 0.004, 0.01, [0, 0, 1], on(lite, { albedo: 0.7, line: 0.5 }), 0.2);
    for (const t of [0.12, 0.36, 0.6, 0.84]) b.bolt(add(lerp3(foot, head, t), [0, 0, -0.016]), [0, 0, -1], 0.0032);
    b.hose([add(foot, [s * 0.012, 0, -0.008]), add(lerp3(foot, head, 0.5), [s * 0.013, 0, -0.01]), add(head, [s * 0.012, 0, -0.008])], 0.004, 5, rubber);
    // Gusset where the pillar meets the dash
    b.poly([add(foot, [-s * 0.008, 0.055, -0.012]), add(foot, [-s * 0.06, 0.004, -0.012]), add(foot, [-s * 0.004, 0.0, -0.012])], on(lite, { albedo: 0.5 }), add(foot, [0, 0.02, 1]));
    // Sill, roof rail and the side window's struts: seen in wide views and when we bank
    b.beam(foot, sill, 0.026, 0.03, up, on(lite, { albedo: 0.62 }), 0.3);
    b.beam(head, roof, 0.02, 0.026, up, post, 0.3);
    b.beam(sill, roof, 0.03, 0.05, [0, 0, 1], post, 0.3);
    b.beam(lerp3(foot, sill, 0.42), head, 0.012, 0.022, [0, 0, 1], post, 0.3);
    // Side wall and a slim console with switches
    const wall = [add(foot, [0, -0.015, -0.01]), add(sill, [0, -0.015, 0]), [s * 0.6, -0.7, 0.02], [s * 0.54, -0.7, 0.7]] as V3[];
    b.panel(wall, on(gray, { albedo: 0.3 }));
    const c = [[s * 0.38, -0.39, 0.52], [s * 0.57, -0.35, 0.52], [s * 0.59, -0.39, 0.06], [s * 0.4, -0.43, 0.06]] as V3[];
    b.panel(c, sw);
    b.beam(add(c[0], [0, 0.004, 0]), add(c[3], [0, 0.004, 0]), 0.012, 0.016, up, on(lite, { albedo: 0.62 }), 0.3);
    b.panel([c[0], c[3], [s * 0.38, -0.8, 0.06], [s * 0.38, -0.8, 0.52]], on(gray, { albedo: 0.26 }));
  }
  // Header, with a slim overhead console running back between the roof panes
  const h0 = S(-1.02, 1.14, 0.53), h1 = S(1.02, 1.14, 0.53);
  b.beam(h0, h1, 0.02, 0.022, up, post, 0.3);
  b.beam([-0.36, 0.375, 0.02], [0.36, 0.375, 0.02], 0.03, 0.03, up, post, 0.3);
  const o0: V3[] = [[-0.075, 0.281, 0.52], [0.075, 0.281, 0.52], [0.06, 0.352, 0.05], [-0.06, 0.352, 0.05]];
  b.panel(o0, on(sw, { albedo: 0.32 }));
  for (const s of [-1, 1]) b.beam([s * 0.077, 0.283, 0.52], [s * 0.062, 0.354, 0.05], 0.01, 0.018, up, on(lite, { albedo: 0.55 }), 0.3);
  // Warning lamps on the header
  b.bbox([0, 0.268, 0.522], [0.08, 0.0125, 0.008], 0.005, on(lite, { albedo: 0.5 }));
  for (let i = 0; i < 4; i++) {
    b.lamp([-0.054 + i * 0.036, 0.2675, 0.512], 0.0075, [RAMP.SODIUM, RAMP.PHOSPHOR, RAMP.PHOSPHOR, RAMP.TRIM][i], [1.6, 0.9, 0.9, 1.9][i], 20 + i, i === 1 ? D.lamps : i === 2 ? D.cable : 0);
  }
}

/** The low dash: a thin angular lip, dark instrument faces below it, and two displays. */
function dash(b: Pit): void {
  for (const s of [-1, 1]) {
    const a = S(s * 0.3, -0.70, 0.70), m = S(s * 0.66, -0.725, 0.73), e = S(s * 0.89, -0.75, 0.74);
    const lip = on(lite, { albedo: 0.66 });
    b.beam(a, m, 0.05, 0.012, up, lip, 0.3);
    b.beam(m, e, 0.05, 0.012, up, lip, 0.3);
    // A darker second step under the lip catches light along its edge
    const lo = (p: V3, dy: number, dz: number): V3 => add(p, [0, dy, dz]);
    b.panel([lo(a, -0.006, -0.02), lo(m, -0.006, -0.02), lo(m, -0.03, -0.045), lo(a, -0.03, -0.045)], on(gray, { albedo: 0.4 }));
    b.panel([lo(m, -0.006, -0.02), lo(e, -0.006, -0.02), lo(e, -0.03, -0.045), lo(m, -0.03, -0.045)], on(gray, { albedo: 0.34 }));
    const f0: V3 = [s * 0.17, -0.37, 0.5], f1: V3 = [s * 0.36, -0.36, 0.5], f2: V3 = [s * 0.55, -0.35, 0.52];
    b.panel([lo(a, -0.03, -0.045), lo(m, -0.03, -0.045), f1, f0], sw);
    b.panel([lo(m, -0.03, -0.045), lo(e, -0.03, -0.045), f2, f1], on(sw, { albedo: 0.3 }));
    b.panel([f0, f1, [s * 0.36, -0.8, 0.44], [s * 0.17, -0.8, 0.44]], on(gray, { albedo: 0.24 }));
    for (const t of [0.12, 0.5, 0.9]) b.bolt(add(lerp3(a, m, t), [0, 0.0065, -0.014]), up, 0.004);
    b.bolt(add(lerp3(m, e, 0.5), [0, 0.0065, -0.014]), up, 0.004);
    // Small lamps set into the lip
    for (let i = 0; i < 3; i++) {
      const l = s < 0
        ? { ramp: [RAMP.PHOSPHOR, RAMP.PHOSPHOR, RAMP.SODIUM][i], emit: [0.8, 0.8, 1.5][i], dies: i === 0 ? D.lamps : 0 }
        : { ramp: [RAMP.COLD, RAMP.PHOSPHOR, RAMP.TRIM][i], emit: [1.2, 0.8, 1.7][i], dies: i === 1 ? D.star : 0 };
      b.lamp(add(lerp3(m, e, 0.18 + i * 0.24), [0, -0.013, -0.036]), 0.006, l.ramp, l.emit, (s < 0 ? 50 : 53) + i, l.dies);
    }
  }
  // Footwell: closes the view below the lip
  b.panel([[-0.36, -0.237, 0.715], [0.36, -0.237, 0.715], [0.36, -0.95, 0.6], [-0.36, -0.95, 0.6]], on(dark, { albedo: 0.1, part: 8 }));
  for (const s of [-1, 1]) b.panel([[s * 0.34, -0.33, 0.56], [s * 0.6, -0.3, 0.6], [s * 0.6, -0.95, 0.5], [s * 0.34, -0.95, 0.5]], on(dark, { albedo: 0.1, part: 8 }));
  display(b, S(-0.49, -0.865, 0.6), 0.054, 0.034, MAT.GAUGE, RAMP.PHOSPHOR, 40);
  display(b, S(0.49, -0.865, 0.6), 0.054, 0.0305, MAT.DIGITS, RAMP.SODIUM, 44);
}

/** A flat display with cut corners on a short arm, angled at the pilot. */
function display(b: Pit, c: V3, w: number, h: number, mat: number, ramp: number, part: number): void {
  const f = norm(c), r = norm(cross(up, f)), q = local(c, r, cross(f, r), f);
  const cut = (x: number, y: number, k: number, z: number): V3[] => [q(-x + k, -y, z), q(x - k, -y, z), q(x, -y + k, z), q(x, y - k, z), q(x - k, y, z), q(-x + k, y, z), q(-x, y - k, z), q(-x, -y + k, z)];
  b.skin([cut(w + 0.004, h + 0.003, 0.01, 0.022), cut(w + 0.011, h + 0.011, 0.01, 0.006), cut(w + 0.011, h + 0.011, 0.01, -0.004), cut(w + 0.008, h + 0.008, 0.008, -0.0065)],
    (k, i) => (i < 0 ? null : on(lite, { albedo: k === 2 ? 0.75 : 0.42, part: part + 1 })));
  // Bezel face around the glass
  const o = cut(w + 0.008, h + 0.008, 0.008, -0.0065), n = cut(w, h, 0.0001, -0.003);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    b.poly([o[i], o[j], n[j], n[i]], on(dark, { albedo: 0.26, part: part + 1 }), q(0, 0, 0.3));
  }
  b.poly(rect(q, w, h, -0.003), { ramp, mat, albedo: 0.05, gloss: 1.2, emit: 1.5, part }, q(0, 0, 1), UV);
  b.beam(q(0, -h * 0.4, 0.02), q(0, -h * 1.1, 0.09), 0.04, 0.02, up, on(dark, { part: part + 1 }), 0.3);
}

/** Map display in the middle, warning lamps on its left, the three access keys on its right. */
function mapConsole(b: Pit): void {
  const g = COCKPIT_GLASS, W = g.halfW, H = g.halfH;
  const q = local(g.center, g.basis.r, g.basis.u, g.basis.f);
  const WX = W + 0.05, top = H + 0.0135, low = -H - 0.026;
  // One thin plate with raked ends carries all of it
  const plate = (x: number, y0: number, y1: number, k: number, z: number): V3[] => [
    q(-x + k * 1.6, y0, z), q(x - k * 1.6, y0, z), q(x, y0 + k * 1.6, z), q(x, y1 - k, z), q(x - k, y1, z), q(-x + k, y1, z), q(-x, y1 - k, z), q(-x, y0 + k * 1.6, z),
  ];
  b.skin([plate(WX - 0.01, low + 0.008, top - 0.008, 0.02, 0.03), plate(WX, low, top, 0.02, 0.008), plate(WX, low, top, 0.02, -0.003), plate(WX - 0.003, low + 0.003, top - 0.003, 0.0185, -0.006)],
    (k, i) => (i < 0 ? null : on(lite, { albedo: k === 2 ? 0.78 : 0.4, part: 30 })));
  const F = -0.006; // face of the plate
  const face = (x0: number, x1: number, y0: number, y1: number, at: Attr) => b.panel([q(x0, y0, F), q(x1, y0, F), q(x1, y1, F), q(x0, y1, F)], at);
  const gx = W + 0.004, gy = H + 0.004;
  const panel = on(gray, { albedo: 0.5, part: 31 });
  face(-gx, gx, gy, top - 0.003, panel);
  face(-gx, gx, low + 0.003, -gy, panel);
  for (const s of [-1, 1]) { // ends follow the plate's cut corners
    const x1 = WX - 0.003;
    b.panel([q(s * gx, low + 0.003, F), q(s * (x1 - 0.0296), low + 0.003, F), q(s * x1, low + 0.0326, F), q(s * x1, top - 0.0215, F), q(s * (x1 - 0.0185), top - 0.003, F), q(s * gx, top - 0.003, F)], panel);
  }
  // A step down to the glass. Nothing stands proud of the face near it, so the lens can fly straight in.
  const n = rect(q, gx, gy, F), m = rect(q, W, H, 0);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.poly([n[i], n[j], m[j], m[i]], on(dark, { albedo: 0.1, part: 32 }), q(0, 0, 1));
  }
  b.poly(m, { ramp: RAMP.PHOSPHOR, mat: MAT.MAPGLASS, albedo: 0.05, gloss: 1, emit: 1, part: 33 }, q(0, 0, 1), UV);
  // Thin bright rule around the recess
  const o = rect(q, gx + 0.0018, gy + 0.0018, F - 0.0006), p = rect(q, gx, gy, F - 0.0006);
  for (let i = 0; i < 4; i++) b.poly([o[i], o[(i + 1) % 4], p[(i + 1) % 4], p[i]], on(lite, { albedo: 0.8, part: 34, line: 0.4 }), q(0, 0, 1));
  for (let i = 0; i < 5; i++) {
    b.bbox(q(-0.056 + i * 0.028, -H - 0.0135, F - 0.001), [0.0095, 0.0036, 0.003], 0.0015, on(lite, { albedo: i === 3 ? 0.8 : 0.34, ramp: i === 3 ? RAMP.TRIM : RAMP.STEEL, part: 35 }));
  }
  for (const s of [-1, 1]) for (const y of [top - 0.0085, low + 0.0085]) b.bolt(q(s * (W + 0.0085), y, F), mul(g.basis.f, -1), 0.003);

  // Left: three warning lamps in a sunk strip
  const well = (x: number, w: number, y0: number, y1: number) => b.panel([q(x - w, y0, F - 0.0004), q(x + w, y0, F - 0.0004), q(x + w, y1, F - 0.0004), q(x - w, y1, F - 0.0004)], on(dark, { albedo: 0.1, part: 62 }));
  const cx = W + 0.0265;
  well(-cx, 0.0095, -0.044, 0.046);
  [RAMP.TRIM, RAMP.SODIUM, RAMP.PHOSPHOR].forEach((ramp, i) => b.lamp(q(-cx, 0.0285 - i * 0.0285, F - 0.001), 0.006, ramp, [0.9, 1.3, 1.1][i], 36 + i, i === 2 ? D.lamps : 0));
  // Right: access keys, blue, yellow, red
  well(cx, 0.0195, -0.044, 0.046);
  [RAMP.COLD, RAMP.HAZARD, RAMP.TRIM].forEach((ramp, i) => {
    const y = 0.0305 - i * 0.0295, z = F - 0.0012;
    b.poly([q(cx - 0.0175, y - 0.0125, z), q(cx + 0.0175, y - 0.0125, z), q(cx + 0.0175, y + 0.0125, z), q(cx - 0.0175, y + 0.0125, z)],
      { ramp, mat: MAT.KEYSLOT, albedo: 0.12, gloss: 1, emit: 2, part: 64 + i }, q(cx, y, 1), UV);
  });
  // Neck under the console
  b.panel([q(-0.09, low + 0.004, 0.006), q(0.09, low + 0.004, 0.006), [0.12, -0.8, 0.44], [-0.12, -0.8, 0.44]], on(gray, { albedo: 0.26 }));
  for (const s of [-1, 1]) b.beam(q(s * 0.105, low + 0.012, 0.012), [s * 0.17, -0.42, 0.5], 0.012, 0.02, [0, 0, 1], on(lite, { albedo: 0.5, part: 31 }), 0.3);
}

/** What we see of our own ship past the glass: the nose deck and the two guns. Moved in to half distance. */
function outside(b: Pit): void {
  const z0 = 1.0, z1 = 1.9, y0 = -0.67 * TY * z0, y1 = -0.435 * TY * z1;
  // Cross-sections of the nose: [x, drop] of the stripe's edge, the shoulder and the chine
  const near = [[0.1, 0], [0.2, 0.03], [0.46, 0.17]], tip = [[0.012, 0], [0.026, 0.006], [0.05, 0.022]];
  const N = (k: number, s: number): V3 => [s * near[k][0], y0 - near[k][1], z0], T = (k: number, s: number): V3 => [s * tip[k][0], y1 - tip[k][1], z1];
  const inside: V3 = [0, -2, 1.4];
  b.poly([N(0, -1), N(0, 1), T(0, 1), T(0, -1)], on(red, { part: 67 }), inside);
  for (const s of [-1, 1]) {
    b.poly([N(0, s), N(1, s), T(1, s), T(0, s)], on(paint, { albedo: 0.66, part: 68 }), inside);
    b.poly([N(1, s), N(2, s), T(2, s), T(1, s)], on(paint, { albedo: 0.5, part: 69 }), inside);
    const c: V3 = [s * 1.04, -0.475, 0], Z: V3 = [0, 0, 1];
    const metal = (a: number, part: number): Attr => on(lite, { albedo: a, part, gloss: 0.7 });
    // Housing, painted band, ribbed jacket, barrel, muzzle
    b.lathe(c, Z, [[0.7, 0.062], [1.42, 0.062], [1.44, 0.069], [1.5, 0.069], [1.52, 0.06], [1.66, 0.052], [1.7, 0.034]], 8,
      (r) => (r === 0 || r === 4 ? on(paint, { part: 56 }) : r < 4 ? on(red, { part: 57 }) : metal(0.4, 58)), false, true);
    b.cyl([c[0], c[1], 1.68], [c[0], c[1], 2.2], 0.022, 0.02, 8, metal(0.52, 59));
    for (let i = 0; i < 4; i++) b.lathe(c, Z, [[1.73 + i * 0.05, 0.02], [1.735 + i * 0.05, 0.035], [1.755 + i * 0.05, 0.035], [1.76 + i * 0.05, 0.02]], 8, metal(0.42, 58), false, false);
    b.lathe(c, Z, [[2.12, 0.02], [2.14, 0.033], [2.34, 0.033], [2.36, 0.026]], 8, metal(0.34, 57));
  }
}

function damage(b: Pit): void {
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
  for (let i = 0; i < spokes.length; i++) {
    if (i % 4 !== 2) crack([spokes[i][1], spokes[(i + 1) % spokes.length][1]], 0.0009, D.star);
  }
  crack([[hx, hy], [0.36, 0.62], [0.2, 0.6], [0.02, 0.78], [-0.1, 0.98], [-0.16, 1.1]], 0.0024, D.crack);
  crack([[hx, hy], [0.62, 0.3], [0.7, 0.24], [0.76, -0.02], [0.92, -0.2]], 0.0024, D.crack);
  crack([[0.2, 0.6], [0.12, 0.46], [0.1, 0.36]], 0.0013, D.crack);
  crack([[0.7, 0.24], [0.6, 0.12], [0.6, -0.02], [0.52, -0.12]], 0.0014, D.crack);
  // A cable torn out of the header. The shader swings part 61 about y = 0.262.
  const root: V3 = [-0.24, 0.27, 0.53];
  const drop = [0, 1, 2, 3, 4, 5].map((i): V3 => add(root, [0.012 * Math.sin(i * 1.1), -0.0355 * i, -0.004 * i]));
  const ap = { part: 61, damage: DMG.appear(D.cable) };
  b.hose(drop, 0.0055, 5, on(rubber, { ...ap, albedo: 0.22 }));
  const end = drop[5];
  for (let i = 0; i < 3; i++) b.beam(end, add(end, [0.008 * (i - 1), -0.018, 0.003 * i]), 0.0022, 0.0022, [0, 0, 1], { ramp: [RAMP.SODIUM, RAMP.TRIM, RAMP.COLD][i], albedo: 0.8, ...ap });
  const c = add(end, [0, -0.02, 0]), h = 0.0028;
  for (let i = 0; i < 14; i++) {
    b.poly([add(c, [-h, -h, 0]), add(c, [h, -h, 0]), add(c, [h, h, 0]), add(c, [-h, h, 0])],
      { ramp: i % 3 ? RAMP.SODIUM : RAMP.WHITE, mat: MAT.SPARK, albedo: 0, emit: 4, part: 70 + i, damage: DMG.appear(D.cable) }, add(c, [0, 0, 1]));
  }
}
