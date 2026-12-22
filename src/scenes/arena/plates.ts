// Moves every plate: home on the wall, flight to the body, life on a bone, and what happens when it is shot off.
import { TAU, add, clamp, hash, mix, mul, mulB, norm, smooth, smoother, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { cellBasis, wallPoint } from './cells.ts';
import { BONE_COUNT, keeperBones } from './choreo.ts';
import type { Pose } from './choreo.ts';
import { BONE, FACE } from './keeper.ts';
import type { KeeperMesh, Plate } from './keeper.ts';
import { slerpB } from './tracks.ts';

export const PLATE_FLOATS = 16;
const newBones = (): Pose[] => Array.from({ length: BONE_COUNT }, () => ({ pos: [0, 0, 0] as V3, basis: ypr(0, 0) }));

/** World bars in which the camera has room around it: opens from a to b, closes from c to d. */
const BUBBLES = [[108.2, 109, 117, 118], [129.7, 130.1, 130.85, 131.2], [131.3, 131.7, 132.35, 132.7]] as const;

interface Break {
  bar: number;
  from: Pose;
  vel: V3; // m/s
  axis: V3;
  spin: number; // rad/s
  drag: number;
  life: number; // bars until it has shrunk away
}

export class PlateRig {
  readonly mesh: KeeperMesh;
  readonly out: Float32Array<ArrayBuffer>;
  private home: Pose[];
  private breaks: (Break | null)[];
  private bones = newBones();
  /** The orbiting door that swings into the second missile. */
  private victim: number;

  constructor(mesh: KeeperMesh) {
    this.mesh = mesh;
    this.out = new Float32Array(mesh.plates.length * PLATE_FLOATS);
    this.home = mesh.plates.map((p) => {
      const at = wallPoint(p.home, p.homeS, p.homeT);
      const b = cellBasis(p.home);
      return { pos: mul(at, 1 - 0.9 / 97), basis: { r: b.r, u: b.u, f: mul(b.f, -1) } };
    });
    this.victim = mesh.plates.findIndex((p) => p.kind === 'orbit' && p.k === 22);
    const cache = new Map<number, Pose[]>();
    const at = (bar: number): Pose[] => {
      let b = cache.get(bar);
      if (!b) {
        b = newBones();
        keeperBones(bar, b);
        cache.set(bar, b);
      }
      return b;
    };
    this.breaks = mesh.plates.map((p, i) => {
      const h = (k: number) => hash(i * 31 + k);
      const s = (k: number) => h(k) * 2 - 1;
      const mk = (bar: number, origin: V3, lo: number, hi: number, drag: number, life: number, squash: V3 = [1, 1, 1]): Break => {
        const from = this.bodyPose(p, i, bar, at(bar));
        const d = norm(add(norm(sub(from.pos, origin)), [s(1) * 0.45, s(2) * 0.45, s(3) * 0.45]));
        const sp = mix(lo, hi, h(4) * h(4)) / (0.6 + 0.12 * Math.min(6, p.size));
        return { bar, from, vel: [d[0] * sp * squash[0], d[1] * sp * squash[1], d[2] * sp * squash[2]], axis: norm([s(5), s(6), s(7) + 0.01]), spin: s(8) * 5, drag, life };
      };
      if (p.kind === 'pipe') return mk(104 + 0.02 * (p.k % 16), [0, 0, 0], 14, 40, 0.5, 3.4);
      if (p.kind === 'cradle' || p.kind === 'shell') return mk(104, [0, 0, 1], 20, 62, 0.45, 2.6);
      if (i === this.victim) return mk(113, [8, 5, -40], 18, 40, 0.5, 3);
      if (p.kind === 'crown' && p.k >= 5) return mk(115.5, [14, 14, -12], 14, 30, 0.35, 5);
      if ((p.bone === BONE.HEAD || p.bone === BONE.JAW) && p.kind === 'fixed' && p.pos[0] > 0.2 * FACE && p.pos[1] < 0.42 * FACE && p.pos[1] > -0.7 * FACE) {
        return mk(127.5, [4, 14, -16], 16, 40, 0.4, 5);
      }
      if (p.bone === BONE.SHIELD) return mk(134, [-24, 1, -6], 26, 92, 1.15, 7);
      if (p.kind === 'orbit' && h(11) < 0.35) return mk(138.02, [-22, 2, -8], 30, 70, 0.5, 4);
      if (p.bone === BONE.HEAD || p.bone === BONE.JAW || (p.bone >= 3 && p.bone <= 6) || p.bone >= 16) return mk(151.0 + 0.5 * h(12), [0, 0, 2], 6, 18, 0.2, 6, [1.4, 1, 0.4]);
      return mk(150 + 0.05 * h(13), [0, 0, 0], 26, 64, 0.35, 6, [1.35, 1.2, 0.45]);
    });
  }

  /** Pose on the assembled, living body. */
  private bodyPose(p: Plate, i: number, w: number, bones: readonly Pose[]): Pose {
    const b = bones[p.bone];
    if (p.kind === 'orbit') {
      if (i === this.victim && w > 111.5) {
        const x = (w - 113) * 1.5;
        return { pos: [6 - x * 14, 5 + x * 5, -37 + x * 4], basis: ypr(0.2 + x * 0.8, 0.1, 0.2 + x * 0.3) };
      }
      const k = p.k;
      const R = 29 + 27 * hash(k * 5 + 900);
      const sp = 8 / Math.sqrt(R) * (k % 4 === 0 ? -1 : 1);
      const a = (k / 150) * TAU * 7 + w * sp * 0.55;
      // They ride the same tilted belt as the texels: low in front, high behind.
      const y = -10 + 0.22 * Math.sin(a) * R + 0.1 * Math.cos(a) * R + 7 * (hash(k * 5 + 901) - 0.5) + (k % 9 === 0 ? 26 * hash(k + 17) * smooth(0, 0.6, Math.sin(a)) : 0);
      const spin = w * (hash(k * 5 + 902) - 0.5) * 3;
      return { pos: add(b.pos, [Math.cos(a) * R, y, Math.sin(a) * R]), basis: mulB(p.basis, ypr(spin, spin * 0.7)) };
    }
    let pos = p.pos;
    let basis = p.basis;
    if (p.kind === 'crown') { // the doors flare open with every roar
      const f = 1 + 0.07 * Math.sin(w * 1.2 + p.k) ;
      pos = [pos[0] * f, pos[1] * f, pos[2]];
    } else if (p.kind === 'tail') {
      const s = (p.k + 1) * 0.045;
      pos = [pos[0] + Math.sin(w * 1.5 - p.k * 0.5) * s * 12, pos[1], pos[2] + Math.cos(w * 1.1 - p.k * 0.45) * s * 9];
      basis = mulB(basis, ypr(Math.sin(w * 0.9 + p.k) * 0.2, 0, Math.sin(w * 1.5 - p.k * 0.5) * s * 1.2));
    }
    return { pos: add(b.pos, xform(b.basis, pos)), basis: mulB(b.basis, basis) };
  }

  /** Fill `out` with 3x4 matrices and per-plate values for world bar w. */
  update(w: number, flash: (bone: number) => number, emit: (p: Plate) => number, hideOrbit = false, eye: V3 = [0, 0, 0]): void {
    keeperBones(w, this.bones);
    // While the camera rides the missiles through the belt, loose panels pass around it, never across the lens:
    // one panel at arm's length lights and darkens half the frame within three frames.
    // Closed at the portal crossings (129.6, 131.25, 132.75), where the camera is suddenly somewhere else.
    const bubble = Math.max(...BUBBLES.map(([a, b, c, d]) => smooth(a, b, w) * (1 - smooth(c, d, w))));
    const { plates } = this.mesh;
    for (let i = 0; i < plates.length; i++) {
      const p = plates[i];
      const br = this.breaks[i];
      let pose: Pose;
      let scale = 1;
      let visible = 1;
      let heat = 0;
      if (br && w >= br.bar) {
        const x = (w - br.bar) * 1.5;
        const run = (1 - Math.exp(-br.drag * x)) / br.drag;
        const a = br.spin * run;
        pose = { pos: add(br.from.pos, mul(br.vel, run)), basis: rotate(br.from.basis, br.axis, a) };
        if (br.bar >= 150) {
          // The ship and the camera fly straight through here. Nothing drifts into the lane.
          const q = Math.hypot(pose.pos[0], pose.pos[1]) || 1e-3;
          const room = (8 + p.size) * smooth(0, 0.35, x);
          if (q < room) pose.pos = [pose.pos[0] * room / q, pose.pos[1] * room / q, pose.pos[2]];
        }
        const r = Math.hypot(...pose.pos);
        if (r > 95) pose.pos = mul(pose.pos, 95 / r);
        scale = 1 - smooth(br.life * 0.7, br.life, w - br.bar);
        heat = Math.exp(-x * 1.6);
        if (scale <= 0.001) visible = 0;
      } else if (p.bone === BONE.WORLD) {
        pose = { pos: p.pos, basis: p.basis };
        if (p.kind === 'shell') visible = 0;
      } else {
        const t0 = 104.06 + p.delay * 1.75;
        const e = smoother(t0, t0 + 1.0, w);
        if (e >= 1) pose = this.bodyPose(p, i, w, this.bones);
        else if (e <= 0) pose = this.home[i];
        else {
          // Spiral in: turn around the vertical axis while the radius closes.
          const A = this.home[i], B = this.bodyPose(p, i, w, this.bones);
          const ra = Math.hypot(A.pos[0], A.pos[2]), rb = Math.hypot(B.pos[0], B.pos[2]);
          const aa = Math.atan2(A.pos[2], A.pos[0]);
          let da = Math.atan2(B.pos[2], B.pos[0]) - aa;
          da = Math.atan2(Math.sin(da), Math.cos(da)) + (da > 0 ? 0 : 0) + TAU * 0.5 * (hash(i * 3) > 0.5 ? 1 : 1);
          const k = e;
          const ang = aa + da * k + (1 - k) * k * 0;
          const R = mix(ra, rb, k);
          const target: V3 = [Math.cos(ang) * R, mix(A.pos[1], B.pos[1], smoother(0.1, 0.9, k)), Math.sin(ang) * R];
          const last = smooth(0.8, 1, k); // land exactly, whatever the half turn did
          pose = { pos: [mix(target[0], B.pos[0], last), mix(target[1], B.pos[1], last), mix(target[2], B.pos[2], last)], basis: slerpB(A.basis, B.basis, smoother(0.15, 1, k)) };
          heat = Math.sin(Math.PI * k) * 0.12;
        }
      }
      if (hideOrbit && p.kind === 'orbit') visible = 0;
      if (bubble > 0 && i !== this.victim && (p.kind === 'orbit' || (br && w >= br.bar))) {
        const d = sub(pose.pos, eye);
        const q = Math.hypot(...d) || 1e-3;
        const room = (9 + 2.2 * p.size) * bubble;
        pose = { pos: add(eye, mul(d, Math.sqrt(q * q + room * room) / q)), basis: pose.basis };
      }
      const o = i * PLATE_FLOATS;
      const B = pose.basis;
      for (let r = 0; r < 3; r++) {
        this.out[o + r * 4] = B.r[r] * scale;
        this.out[o + r * 4 + 1] = B.u[r] * scale;
        this.out[o + r * 4 + 2] = B.f[r] * scale;
        this.out[o + r * 4 + 3] = pose.pos[r];
      }
      this.out[o + 12] = flash(p.bone) + heat * 0.8;
      this.out[o + 13] = emit(p);
      this.out[o + 14] = visible;
      this.out[o + 15] = heat;
    }
  }

  /** Points spread evenly over the body's surface, for the texel skin: position + plate, normal. */
  samples(n: number): Float32Array<ArrayBuffer> {
    const f = new Float32Array(this.mesh.vertices);
    const i8 = new Int8Array(this.mesh.vertices);
    const { plateIds, plates, count } = this.mesh;
    const cum: number[] = [];
    const tri: number[] = [];
    let sum = 0;
    for (let v = 0; v < count; v += 3) {
      const p = plates[plateIds[v]];
      if (p.kind === 'pipe' || p.kind === 'cradle' || p.kind === 'orbit' || p.kind === 'shell') continue;
      if (p.bone >= 3 && p.bone <= 6 || p.bone >= 16) continue; // keep the eyes clean
      const P = (k: number): V3 => [f[(v + k) * 8], f[(v + k) * 8 + 1], f[(v + k) * 8 + 2]];
      const a = P(0), b = sub(P(1), a), c = sub(P(2), a);
      const cx: V3 = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
      sum += Math.hypot(...cx) * (p.bone === BONE.HEAD ? 0.35 : 1); // leave the face readable
      cum.push(sum);
      tri.push(v);
    }
    const out = new Float32Array(n * 8);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = ((i + hash(i * 3 + 7)) / n) * sum;
      while (cum[j] < t && j < cum.length - 1) j++;
      const v = tri[j];
      let u = hash(i * 3 + 8), w = hash(i * 3 + 9);
      if (u + w > 1) { u = 1 - u; w = 1 - w; }
      for (let k = 0; k < 3; k++) {
        const a = f[v * 8 + k];
        out[i * 8 + k] = a + (f[(v + 1) * 8 + k] - a) * u + (f[(v + 2) * 8 + k] - a) * w;
        out[i * 8 + 4 + k] = i8[v * 32 + 12 + k] / 127;
      }
      out[i * 8 + 3] = plateIds[v];
    }
    return out;
  }
}

function rotate(b: Basis, axis: V3, a: number): Basis {
  const c = Math.cos(a), s = Math.sin(a);
  const r = (v: V3): V3 => {
    const d = (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) * (1 - c);
    return [
      v[0] * c + (axis[1] * v[2] - axis[2] * v[1]) * s + axis[0] * d,
      v[1] * c + (axis[2] * v[0] - axis[0] * v[2]) * s + axis[1] * d,
      v[2] * c + (axis[0] * v[1] - axis[1] * v[0]) * s + axis[2] * d,
    ];
  };
  return { r: r(b.r), u: r(b.u), f: r(b.f) };
}
export { clamp };
