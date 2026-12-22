// Moves every plate of the warship: torn off the wall, gathered into modules out in the room, slammed home on
// the beat, carried by a joint, opened on a hinge, and in the end shot off.
import { add, clamp, hash, mix, mul, mulB, norm, smooth, smoother, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { cellBasis, wallPoint } from './cells.ts';
import { BONE } from './hull.ts';
import type { Plate, WarshipMesh } from './hull.ts';
import { MEET, TARGETS, worldBar } from './stage.ts';
import type { Pose } from './stage.ts';
import { CHARGE, GILL, IRIS, TWITCHES, newBones, warshipBones } from './stance.ts';
import { slerpB } from './tracks.ts';

export const PLATE_FLOATS = 16;
const STAGE = 46; // meters from which a finished module comes in
const RUN = 0.24; // bars it takes

interface Break {
  bar: number;
  from: Pose;
  vel: V3; // m/s
  axis: V3;
  spin: number; // rad/s
  drag: number;
  life: number; // bars until it has shrunk away
}

/** What each hit tears off: song bar, where the blow lands, speed, how much a module keeps together, and who goes. */
interface Blow { bar: number; at: V3; lo: number; hi: number; along: V3; life?: number; takes(p: Plate, h: number): boolean }
const BLOWS: readonly Blow[] = [
  { bar: 113, at: TARGETS.wing, lo: 16, hi: 40, along: [6, 8, -4], takes: (p, h) => p.mod === 'armR' && h < 0.55 && p.kind === 'armor' },
  { bar: 115.5, at: TARGETS.hood, lo: 16, hi: 44, along: [0, 12, 4], takes: (p, h) => (p.mod === 'hood' && p.kind === 'armor') || (p.mod === 'spine' && h < 0.6) || (p.mod === 'hull' && p.kind === 'armor' && p.pos[1] > 8 && p.pos[2] < 0) },
  { bar: 127.5, at: TARGETS.claw, lo: 3, hi: 12, along: [20, -6, -10], takes: (p) => p.mod === 'clawR' }, // sheared off whole
  { bar: 134, at: MEET, lo: 14, hi: 46, along: [0, 2, 10], takes: (p, h) => p.mod === 'tuskL' || p.mod === 'slat' || p.mod === 'keel' || (p.kind === 'petal' && h < 0.7) || (p.mod === 'prow' && p.kind === 'armor' && h < 0.5) },
  { bar: 138, at: [-4, 8, -30], lo: 18, hi: 56, along: [0, 6, 8], life: 2.4, takes: (p, h) => p.mod === 'fin' || (p.kind === 'armor' && ((p.mod === 'hull' && h < 0.45) || (p.mod === 'armL' && h < 0.4) || (p.mod === 'pod' && h < 0.4) || (p.mod === 'clawL' && h < 0.3))) },
  { bar: 139.75, at: [0, 0, 14], lo: 26, hi: 80, along: [0, -4, -10], life: 1.0, // gone before we are behind the engines
    takes: (p, h) => p.kind === 'armor' && (p.mod === 'hull' || p.mod === 'prow' || p.mod === 'engine' || p.mod === 'spurR') && h < 0.5 },
  // Dying. Nothing hits it any more; it lets go of itself, a few plates at every twitch.
  ...TWITCHES.map((bar, i): Blow => ({ bar, at: [0, 2, 0], lo: 5, hi: 17, along: [0, -2, -4], life: 1.9, takes: (p, h) => p.kind !== 'frame' && p.kind !== 'pipe' && ['armL', 'armR', 'clawL', 'spurR', 'pod', 'engine', 'hood', 'spine', 'hull'].includes(p.mod) && Math.floor((h * 977) % 13) === i })),
];

export class PlateRig {
  readonly mesh: WarshipMesh;
  readonly out: Float32Array<ArrayBuffer>;
  private home: Pose[];
  private breaks: Break[];
  private bones = newBones();

  constructor(mesh: WarshipMesh) {
    this.mesh = mesh;
    this.out = new Float32Array(mesh.plates.length * PLATE_FLOATS);
    this.home = mesh.plates.map((p) => {
      const at = wallPoint(p.home, p.homeS, p.homeT);
      const b = cellBasis(p.home);
      return { pos: mul(at, 1 - 0.9 / 97), basis: { r: b.r, u: b.u, f: mul(b.f, -1) } };
    });
    const cache = new Map<number, Pose[]>();
    const at = (bar: number): Pose[] => {
      let b = cache.get(bar);
      if (!b) {
        b = newBones();
        warshipBones(bar, b);
        cache.set(bar, b);
      }
      return b;
    };
    this.breaks = mesh.plates.map((p, i) => {
      const h = (k: number) => hash(i * 31 + k);
      const s = (k: number) => h(k) * 2 - 1;
      const mk = (bar: number, origin: V3, lo: number, hi: number, along: V3, drag: number, life: number, spread = 0.45, squash: V3 = [1, 1, 1]): Break => {
        const from = this.bodyPose(p, bar, at(bar));
        const d = norm(add(norm(sub(from.pos, origin)), [s(1) * spread, s(2) * spread, s(3) * spread]));
        const v = mix(lo, hi, h(4) * h(4)) / (0.6 + 0.07 * Math.min(8, p.size));
        return { bar, from, vel: add(along, [d[0] * v * squash[0], d[1] * v * squash[1], d[2] * v * squash[2]]), axis: norm([s(5), s(6), s(7) + 0.01]), spin: (s(8) * 9) / (1 + 0.25 * p.size), drag, life };
      };
      if (p.kind === 'pipe') return mk(104 + 0.02 * (p.k % 16), [0, 0, 0], 14, 40, [0, 0, 0], 0.5, 3.4);
      if (p.kind === 'cradle' || p.kind === 'shell') return mk(104, [0, 0, 1], 20, 62, [0, 0, 0], 0.45, 2.6);
      for (const b of BLOWS) {
        if (b.takes(p, h(20 + Math.floor(b.bar)))) return mk(worldBar(b.bar) + (b.bar === 134 ? 0.004 : 0.001) + 0.012 * h(9), b.at, b.lo, b.hi, b.along, 0.45, b.life ?? (b.bar === 134 ? 7 : 4.5), b.bar === 127.5 ? 0.2 : 0.45);
      }
      // The end: plate by plate, outward from the core, the claws last.
      const far = Math.hypot(...at(150)[p.bone].pos) + Math.hypot(...p.pos) * 0.5;
      const near = p.mod === 'hull' || p.mod === 'slat' || p.mod === 'eye' || p.mod === 'lens' || p.kind === 'frame';
      const t = worldBar(150) + (near ? 0.03 * h(12) : 0.05 + clamp(far / 60) * 0.75 + 0.18 * h(12));
      return mk(t, [0, 0, 2], near ? 30 : 12, near ? 70 : 36, [0, 0, 0], 0.3, 6, 0.4, [1.35, 1.2, 0.45]);
    });
  }

  /** Pose on the assembled, living body, hinges included. */
  private bodyPose(p: Plate, w: number, bones: readonly Pose[]): Pose {
    const b = bones[p.bone];
    let pos = p.pos;
    let basis = p.basis;
    if (p.hinge && p.axis) {
      const a = p.kind === 'gill' ? -1.25 * clamp(GILL.at(w - 0.012 * (p.k % 16))) : p.kind === 'slat' ? -1.95 * IRIS.at(w - 0.01 * p.k) : -0.62 * CHARGE.at(w);
      pos = add(add(pos, p.hinge), turn(mul(p.hinge, -1), p.axis, a));
      basis = { r: turn(basis.r, p.axis, a), u: turn(basis.u, p.axis, a), f: turn(basis.f, p.axis, a) };
    }
    return { pos: add(b.pos, xform(b.basis, pos)), basis: mulB(b.basis, basis) };
  }

  /** Fill `out` with 3x4 matrices and per-plate values for world bar w. */
  update(w: number, flash: (p: Plate, at: V3) => number, emit: (p: Plate) => number, eye: V3 = [0, 0, 0]): void {
    warshipBones(w, this.bones);
    const { plates } = this.mesh;
    const root = this.bones[BONE.HULL];
    for (let i = 0; i < plates.length; i++) {
      const p = plates[i];
      const br = this.breaks[i];
      let pose: Pose;
      let scale = 1;
      let visible = 1;
      let heat = 0;
      if (w >= br.bar) {
        const x = (w - br.bar) * 1.5;
        const run = (1 - Math.exp(-br.drag * x)) / br.drag;
        const a = br.spin * run;
        const B = br.from.basis;
        pose = { pos: add(br.from.pos, mul(br.vel, run)), basis: { r: turn(B.r, br.axis, a), u: turn(B.u, br.axis, a), f: turn(B.f, br.axis, a) } };
        if (br.bar > 149) {
          // The ship and the camera fly straight through here. Nothing drifts into the lane.
          const q = Math.hypot(pose.pos[0], pose.pos[1]) || 1e-3;
          const room = (8 + p.size) * smooth(0, 0.35, x);
          if (q < room) pose.pos = [(pose.pos[0] * room) / q, (pose.pos[1] * room) / q, pose.pos[2]];
        } else {
          // Wreckage passes around the camera, never across the lens.
          const d = sub(pose.pos, eye);
          const q = Math.hypot(...d) || 1e-3;
          const room = (4 + 1.3 * p.size) * smooth(0.02, 0.3, x);
          if (q < room * 3) pose.pos = add(eye, mul(d, Math.sqrt(q * q + room * room * (1 - q / (room * 3))) / q));
          if (br.bar > 146) { // what falls off at the end never covers the core
            const L = Math.hypot(...eye), f = mul(eye, -1 / L);
            const e = sub(pose.pos, eye), t = e[0] * f[0] + e[1] * f[1] + e[2] * f[2];
            const off = sub(e, mul(f, t)), o = Math.hypot(...off) || 1e-3;
            const need = (9 * clamp(t / L) + 1.7 * p.size) * smooth(0, 0.5, x);
            if (t > 0 && t < L && o < need) pose.pos = add(pose.pos, mul(off, (need - o) / o));
          }
        }
        const r = Math.hypot(...pose.pos);
        if (r > 95) pose.pos = mul(pose.pos, 95 / r);
        scale = 1 - smooth(br.life * 0.7, br.life, w - br.bar);
        heat = Math.exp(-x * 1.6);
        if (scale <= 0.001) visible = 0;
      } else if (p.bone === BONE.WORLD) {
        pose = { pos: p.pos, basis: p.basis };
        if (p.kind === 'shell') visible = 0;
      } else if (w >= p.lock) {
        pose = this.bodyPose(p, w, this.bones);
        heat = 0.8 * Math.exp(-(w - p.lock) * 9); // it rings with the blow
      } else {
        // Off the wall, round into place beside its neighbors, then the whole module comes in at once.
        const t1 = p.lock - RUN;
        const t0 = Math.min(104.05 + (p.lock - 105) * 0.4 + p.seed * 0.3, t1 - 0.35);
        const e = smoother(t0, t1, w);
        const in_ = clamp((w - t1) / RUN) ** 2.4;
        const B = this.bodyPose(p, w, this.bones);
        const out = mul(xform(root.basis, norm(p.from)), STAGE * (1 - in_));
        const target = add(B.pos, out);
        if (e <= 0) pose = this.home[i];
        else {
          const A = this.home[i];
          // A wide arc round the middle of the room, never through it.
          const mid = add(mul(add(A.pos, target), 0.5), mul(norm(add(A.pos, target)), 26));
          const k = 1 - e;
          pose = {
            pos: add(add(mul(A.pos, k * k), mul(mid, 2 * k * e)), mul(target, e * e)),
            basis: slerpB(mulB(A.basis, ypr(e * 3 * (p.seed - 0.5), 0)), B.basis, smoother(0.2, 1, e)),
          };
          // While they gather, plates keep out of the view of what is already built: a wide cone from the lens.
          if (w > 104.9) {
            const d = sub(pose.pos, eye);
            const deep = d[2];
            if (deep < 62) {
              const need = (13 + 0.72 * Math.max(0, deep)) * smooth(62, 40, deep) * smooth(104.9, 105.2, w) * (1 - in_);
              const q = Math.hypot(d[0], d[1]) || 1e-3;
              if (q < need) pose.pos = [eye[0] + (d[0] * need) / q, eye[1] + (d[1] * need) / q, pose.pos[2]];
            }
          }
        }
      }
      const o = i * PLATE_FLOATS;
      const B = pose.basis;
      for (let r = 0; r < 3; r++) {
        this.out[o + r * 4] = B.r[r] * scale;
        this.out[o + r * 4 + 1] = B.u[r] * scale;
        this.out[o + r * 4 + 2] = B.f[r] * scale;
        this.out[o + r * 4 + 3] = pose.pos[r];
      }
      this.out[o + 12] = flash(p, pose.pos);
      this.out[o + 13] = emit(p);
      this.out[o + 14] = visible;
      this.out[o + 15] = heat;
    }
  }
}

/** v turned about an axis. */
function turn(v: V3, axis: V3, a: number): V3 {
  if (a === 0) return v;
  const c = Math.cos(a), s = Math.sin(a);
  const d = (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) * (1 - c);
  return [
    v[0] * c + (axis[1] * v[2] - axis[2] * v[1]) * s + axis[0] * d,
    v[1] * c + (axis[2] * v[0] - axis[0] * v[2]) * s + axis[1] * d,
    v[2] * c + (axis[0] * v[1] - axis[1] * v[0]) * s + axis[2] * d,
  ];
}
