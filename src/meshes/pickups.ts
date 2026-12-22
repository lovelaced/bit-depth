// Spinning pickups: access keys, energy, shield, missiles. About 1.1 m each, floating mid-corridor.
// All motion is a pure function of song time and snaps to the beat.
import { BEAT } from '../timeline.ts';
import { TAU, hash, mulB, smooth, xform, ypr } from '../engine/math.ts';
import type { Basis } from '../engine/math.ts';
import type { MeshInstance, MeshLayer } from '../engine/meshlayer.ts';
import { RAMP } from '../engine/ramps.ts';
import { PICKUP } from '../score/markers.ts';
import { MAT, Solid, ringAt } from './build.ts';
import { add, mul } from './mesh.ts';
import type { Attr, MeshData, V3 } from './mesh.ts';

export type PickupMesh = 'key' | 'energy' | 'shield' | 'missiles' | 'cage' | 'ring';

/** Ramp for each access key, by PICKUP id. */
export const KEY_RAMP: Record<number, number> = {
  [PICKUP.KEY_BLUE]: RAMP.COLD, [PICKUP.KEY_YELLOW]: RAMP.HAZARD, [PICKUP.KEY_RED]: RAMP.TRIM,
};

const on = (a: Attr, x: Partial<Attr>): Attr => ({ ...a, ...x });

/** A heavy access key: hexagonal bow with a hole, a broad blade, three unequal teeth. One ramp, set per instance. */
function key(): MeshData {
  const b = new Solid();
  const body: Attr = { ramp: RAMP.HAZARD, albedo: 0.5, gloss: 0.7, emit: 0.26, part: 1 };
  const deep = on(body, { albedo: 0.14, emit: 0.03, part: 2 });
  const lit = on(body, { albedo: 0.4, emit: 2.2, part: 3 });
  const T = 0.09;
  // Bow
  const c: V3 = [0, 0.3, 0];
  const ring = (r: number, z: number): V3[] => ringAt([c[0], c[1], z], [0, 0, 1], r, 6, 0);
  const o0 = ring(0.31, -T), o1 = ring(0.31, T), i0 = ring(0.16, -T), i1 = ring(0.16, T);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    b.poly([o0[i], o0[j], o1[j], o1[i]], body, c);
    b.poly([i0[i], i0[j], i1[j], i1[i]], lit, add(c, mul(add(add(i0[i], i0[j]), mul(c, -2)), 3)));
    b.poly([o0[i], o0[j], i0[j], i0[i]], body, [c[0], c[1], 1]);
    b.poly([o1[i], o1[j], i1[j], i1[i]], body, [c[0], c[1], -1]);
  }
  // Blade, with a glowing data groove down both faces
  b.bbox([-0.02, -0.26, 0], [0.12, 0.31, T], 0.025, body);
  for (const s of [-1, 1]) {
    b.bbox([-0.04, -0.27, s * T], [0.045, 0.235, 0.012], 0.006, deep);
    for (const [y, h] of [[-0.12, 0.055], [-0.26, 0.03], [-0.38, 0.055]] as const) b.bbox([-0.04, y, s * (T + 0.008)], [0.028, h, 0.01], 0.004, lit);
  }
  b.bbox([0.2, -0.17, 0], [0.13, 0.05, T * 0.85], 0.02, body);
  b.bbox([0.165, -0.32, 0], [0.09, 0.045, T * 0.85], 0.02, body);
  b.bbox([0.22, -0.48, 0], [0.15, 0.06, T * 0.85], 0.02, body);
  return b.build();
}

/** The hot part of an energy cell: two joined pyramids. */
function energy(): MeshData {
  const b = new Solid();
  const mid = ringAt([0, 0, 0], [0, 1, 0], 0.2, 4, 0);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const e = i % 2 ? 3.2 : 2.1;
    b.poly([mid[i], mid[j], [0, 0.36, 0]], { ramp: RAMP.SODIUM, albedo: 0.4, emit: e, part: 1 + i }, [0, 0, 0]);
    b.poly([mid[i], mid[j], [0, -0.36, 0]], { ramp: RAMP.SODIUM, albedo: 0.4, emit: 5.3 - e, part: 5 + i }, [0, 0, 0]);
  }
  return b.build();
}

/** A cube of heavy bars that tumbles around the energy cell. */
function cage(): MeshData {
  const b = new Solid();
  const bar: Attr = { ramp: RAMP.STEEL, albedo: 0.7, gloss: 0.8, part: 10 };
  const cap: Attr = { ramp: RAMP.HAZARD, albedo: 0.7, gloss: 0.6, emit: 0.15, part: 11 };
  const h = 0.37;
  const P = (i: number): V3 => [i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h];
  for (let i = 0; i < 8; i++) {
    b.bbox(P(i), [0.085, 0.085, 0.085], 0.025, cap);
    for (const k of [1, 2, 4]) if (!(i & k)) b.beam(P(i), P(i | k), 0.075, 0.075, k === 2 ? [0, 0, 1] : [0, 1, 0], bar, 0.25);
  }
  return b.build();
}

/** Shield core: a faceted orb, alternately bright and dark like a cut stone. */
function shield(): MeshData {
  const b = new Solid();
  const n = 6, m = 4, r = 0.31;
  const pt = (i: number, k: number): V3 => {
    const p = (i / m) * Math.PI, a = ((k + (i % 2) * 0.5) / n) * TAU;
    const s = Math.max(0.001, Math.sin(p));
    return [r * s * Math.cos(a), -r * Math.cos(p), r * s * Math.sin(a)];
  };
  for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) {
    const at = (q: number): Attr => ({ ramp: RAMP.VEIN_B, albedo: 0.6, gloss: 1, emit: [1.7, 0.75, 1.15][q % 3], part: 1 + (q % 7) });
    const s = i % 2; // odd rings are rotated half a step
    b.poly([pt(i, k), pt(i, k + 1), pt(i + 1, k + s)], at(i * n + k), [0, 0, 0]);
    b.poly([pt(i, k + 1), pt(i + 1, k + 1 + s), pt(i + 1, k + s)], at(i * n + k + 4), [0, 0, 0]);
  }
  return b.build();
}

/** A broad octagonal band with four bright studs. Two of these spin around the shield orb. */
function ring(): MeshData {
  const b = new Solid();
  const n = 8, R = 0.52, w = 0.1, th = 0.055;
  const band: Attr = { ramp: RAMP.HULL, albedo: 0.75, gloss: 0.9, part: 12 };
  const A = ringAt([0, -w, 0], [0, 1, 0], R, n, 0.5), B = ringAt([0, w, 0], [0, 1, 0], R, n, 0.5);
  const C = ringAt([0, -w, 0], [0, 1, 0], R - th, n, 0.5), D = ringAt([0, w, 0], [0, 1, 0], R - th, n, 0.5);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const mid = mul(add(add(A[i], A[j]), add(B[i], B[j])), 0.25);
    b.poly([A[i], A[j], B[j], B[i]], i % 2 ? band : on(band, { ramp: RAMP.VEIN_B, albedo: 0.6, emit: 0.35, part: 13 }), [0, 0, 0]);
    b.poly([C[i], C[j], D[j], D[i]], on(band, { albedo: 0.4, part: 14 }), mul(mid, 3));
    b.poly([A[i], A[j], C[j], C[i]], on(band, { albedo: 0.9 }), [mid[0], 1, mid[2]]);
    b.poly([B[i], B[j], D[j], D[i]], on(band, { albedo: 0.9 }), [mid[0], -1, mid[2]]);
    if (i % 2 === 0) b.bbox(mul(mid, 1.02), [0.05, 0.05, 0.05], 0.015, { ramp: RAMP.WHITE, albedo: 0.6, emit: 2.2, part: 15 });
  }
  return b.build();
}

/** Three missiles in a clamp, the middle one standing proud. Noses point up. */
function missiles(): MeshData {
  const b = new Solid();
  const white: Attr = { ramp: RAMP.HULL, albedo: 0.85, gloss: 0.5, emit: 0.12, part: 1 };
  const red: Attr = { ramp: RAMP.TRIM, albedo: 0.5, gloss: 0.5, emit: 0.22, part: 2 };
  const steel: Attr = { ramp: RAMP.STEEL, albedo: 0.3, gloss: 0.6, part: 3 };
  [-0.27, 0, 0.27].forEach((x, k) => {
    const y = k === 1 ? 0.08 : -0.03;
    b.lathe([x, y, 0], [0, 1, 0], [[-0.46, 0.07], [-0.4, 0.105], [0.0, 0.105], [0.22, 0.105], [0.3, 0.1], [0.42, 0.06], [0.52, 0.008]], 8,
      (r) => (r >= 3 ? red : r === 0 ? steel : on(white, { part: 4 + k })));
    for (const a of [0.25, 0.75, 1.25, 1.75]) {
      const dx = Math.cos(a * Math.PI), dz = Math.sin(a * Math.PI);
      b.sheet([[x + dx * 0.09, y - 0.22, dz * 0.09], [x + dx * 0.2, y - 0.38, dz * 0.2], [x + dx * 0.2, y - 0.5, dz * 0.2], [x + dx * 0.08, y - 0.44, dz * 0.08]], on(red, { part: 8 + k }));
    }
    b.poly(ringAt([x, y - 0.465, 0], [0, 1, 0], 0.055, 8, 0.5), { ramp: RAMP.SODIUM, albedo: 0.3, emit: 2.4, part: 11 }, [x, 0, 0]);
  });
  b.bbox([0, 0.06, 0], [0.42, 0.055, 0.14], 0.03, { ramp: RAMP.HAZARD, mat: MAT.PLAIN, albedo: 0.7, gloss: 0.4, emit: 0.1, part: 12 });
  b.bbox([0, -0.2, 0], [0.4, 0.04, 0.13], 0.025, on(steel, { albedo: 0.55, part: 13 }));
  return b.build();
}

export const buildPickups = (): Record<PickupMesh, MeshData> => ({
  key: key(), energy: energy(), shield: shield(), missiles: missiles(), cage: cage(), ring: ring(),
});

/** Register every pickup mesh as `pickup_<name>`. `max` is how many pickups can be on screen at once. */
export function addPickups(layer: MeshLayer, max = 24): MeshLayer {
  for (const [name, mesh] of Object.entries(buildPickups())) layer.add(`pickup_${name}`, mesh, name === 'ring' ? max * 2 : max);
  return layer;
}

export interface PickupPose {
  basis: Basis;
  scale: number;
  /** Extra per-axis scale, all 1 unless wild. */
  stretch: V3;
  emit: number;
}

/** 0 to 1 within a beat: gone in a few frames, sails past, settles before the next hit. Looser when wild. */
const whip = (f: number, wobble: number, wild = 0): number => {
  const a = TAU * (1.55 + 0.75 * wild) * f;
  return 1 - Math.exp((3.2 * wild - 7.5) * f) * (Math.cos(a) + wobble * Math.sin(a)) * (1 - f * f * f);
};

/**
 * Orientation and size at song time t. Every beat throws the pickup around by whole or half turns.
 * `kind` is a PICKUP id. Keep `wild` constant for the life of one pickup: it decides how many turns each beat gets.
 */
export function pickupPose(t: number, kind: number, seed: number, wild: number): PickupPose {
  const B = Math.max(0, t / BEAT);
  const n = Math.floor(B);
  const f = B - n;
  const h = (k: number): number => hash(n * 31 + seed * 1013 + kind * 197 + k * 7);
  const s = whip(f, 0.25, wild);
  const dir = hash(seed * 77 + 5) < 0.5 ? -1 : 1;
  // Yaw: a steady spin plus a half turn thrown in on every beat. One full turn per beat on average.
  const yaw = dir * TAU * 0.5 * (B * (1 + wild) + n + s);
  // Tumbles: whole turns, so they always end where they began. A calm pickup flips once a bar.
  const downbeat = (n + Math.floor(hash(seed + 3) * 4)) % 4 === 0;
  const flips = downbeat || h(1) < wild * 0.8 ? 1 + (h(2) < wild * 0.45 ? 1 : 0) : 0;
  const pitch = TAU * flips * s * (h(3) < 0.5 ? -1 : 1) + (0.16 + 0.5 * wild) * Math.sin(B * 0.9 + seed);
  const rolls = h(4) < wild * 0.7 ? 1 : 0;
  const roll = TAU * rolls * whip(Math.min(1, f * 1.25), 0, wild) * (h(5) < 0.5 ? -1 : 1) + (0.3 + 0.5 * wild) * Math.sin(B * 0.61 + seed * 2);
  // Two frames of attack, so a pop reads as motion and not as a glitch.
  const rise = smooth(0, 0.1, f);
  const hit = rise * Math.exp(-6 * f) * 1.4;
  let scale = 1 + (0.16 + 0.22 * wild) * hit * Math.cos(TAU * 2 * f);
  // Inside out and back again on some beats of an infected pickup.
  if (h(6) < wild * 0.4) scale *= 1 - 2.1 * Math.sin(Math.PI * Math.min(1, f * 2.6)) ** 2;
  const k = wild * rise * Math.exp(-4.5 * f) * (1 - f * f * f) * Math.cos(TAU * 1.7 * f) * (h(7) < 0.6 ? 1 : 0);
  const long = 1 + 1.3 * Math.max(k, -0.4);
  const thin = 1 / Math.sqrt(long);
  const ax = Math.floor(h(8) * 3);
  return {
    basis: mulB(ypr(yaw, 0), ypr(0, pitch, roll)),
    scale: Math.abs(scale) < 0.04 ? 0.04 : scale,
    stretch: [ax === 0 ? long : thin, ax === 1 ? long : thin, ax === 2 ? long : thin],
    emit: 0.85 + (0.6 + 0.7 * wild) * hit,
  };
}

const kindMesh = (kind: number): PickupMesh =>
  kind <= PICKUP.KEY_RED ? 'key' : kind === PICKUP.ENERGY ? 'energy' : kind === PICKUP.SHIELD ? 'shield' : 'missiles';

/** Append everything needed to draw one pickup. Mesh names match addPickups(). `basis` is the corridor's own frame. */
export function pickupInstances(
  pos: V3, basis: Basis, kind: number, t: number, seed: number, wild: number, out: { mesh: string; inst: MeshInstance }[],
): void {
  const p = pickupPose(t, kind, seed, wild);
  const B = t / BEAT;
  const at = add(pos, xform(basis, [0, 0.13 * Math.sin(B * 1.3 + seed), 0]));
  const id = 120 + (seed % 40);
  const put = (mesh: PickupMesh, rot: Basis, k: number, o: Partial<MeshInstance> = {}): void => {
    const s = p.scale * k;
    out.push({ mesh: `pickup_${mesh}`, inst: { pos: at, basis: mulB(basis, rot), scale: [s * p.stretch[0], s * p.stretch[1], s * p.stretch[2]], emit: p.emit, id, ...o } });
  };
  if (kind <= PICKUP.KEY_RED) {
    put('key', p.basis, 1.15, { ramp: KEY_RAMP[kind] });
  } else if (kind === PICKUP.ENERGY) {
    // The cell spins one way on its own axis, the cage is flung the other way.
    put('energy', ypr(-B * TAU * 0.75, 0.25 * Math.sin(B * 0.7), 0.25), 1.05);
    put('cage', p.basis, 1.05, { emit: 1, id: id + 1 });
  } else if (kind === PICKUP.SHIELD) {
    const n = Math.floor(B);
    const s = whip(B - n, 0.25, wild);
    put('shield', ypr(B * TAU * 0.3, 0.3 * Math.sin(B)), 1.0);
    put('ring', mulB(p.basis, ypr(0, 0.5)), 1.12, { id: id + 1 });
    put('ring', mulB(ypr(-(n + s) * TAU * 0.25, 1.2), ypr(0, -(B + n + s) * TAU * 0.5)), 0.84, { id: id + 2 });
  } else {
    put('missiles', p.basis, 1.1);
  }
}
export { kindMesh as pickupMesh };
