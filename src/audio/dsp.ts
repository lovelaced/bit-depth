// Small DSP toolbox. Everything is deterministic: noise comes from seeded generators only.
import { SAMPLE_RATE } from '../timeline.ts';

export const SR = SAMPLE_RATE;
export const TAU = Math.PI * 2;

export const mtof = (n: number): number => 440 * 2 ** ((n - 69) / 12);
export const db = (x: number): number => 10 ** (x / 20);
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Piecewise-linear automation from [x, y] points. */
export function curve(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (x < points[i][0]) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

/** xorshift32: fast, seeded, and identical in every engine. */
export class Rng {
  s: number;
  constructor(seed: number) {
    let h = (seed | 0) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    this.s = (h ^ (h >>> 16)) | 1;
  }
  /** -1..1 */
  bi(): number {
    let s = this.s;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.s = s;
    return s * 4.656612873077393e-10;
  }
  /** 0..1 */
  uni(): number {
    return this.bi() * 0.5 + 0.5;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.uni();
  }
}

const SIN_N = 8192;
const SIN = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SIN[i] = Math.sin((i / SIN_N) * TAU);
/** Sine of a phase in cycles (any non-negative value). */
export function sin1(phase: number): number {
  const x = (phase - Math.floor(phase)) * SIN_N;
  const i = x | 0;
  const a = SIN[i];
  return a + (SIN[i + 1] - a) * (x - i);
}

/** Cheap tanh, exact at 0 and saturating at 1. */
export function sat(x: number): number {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Polynomial correction for a band-limited step. */
export function blep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

export class OnePole {
  a: number;
  z = 0;
  constructor(hz: number, sr = SR) {
    this.a = 1 - Math.exp((-TAU * hz) / sr);
  }
  set(hz: number, sr = SR): void {
    this.a = 1 - Math.exp((-TAU * hz) / sr);
  }
  lp(x: number): number {
    this.z += (x - this.z) * this.a;
    return this.z;
  }
  hp(x: number): number {
    this.z += (x - this.z) * this.a;
    return x - this.z;
  }
}

/** Topology-preserving state variable filter. Read lp/bp/hp after run(). */
export class Svf {
  g = 0;
  k = 1;
  a1 = 0;
  a2 = 0;
  a3 = 0;
  s1 = 0;
  s2 = 0;
  lp = 0;
  bp = 0;
  hp = 0;
  constructor(hz = 1000, q = 0.707, sr = SR) {
    this.set(hz, q, sr);
  }
  set(hz: number, q: number, sr = SR): void {
    const g = Math.tan((Math.PI * Math.min(hz, sr * 0.48)) / sr);
    const k = 1 / q;
    this.g = g;
    this.k = k;
    this.a1 = 1 / (1 + g * (g + k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  run(x: number): number {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.bp = v1;
    this.lp = v2;
    this.hp = x - this.k * v1 - v2;
    return v2;
  }
}

/** RBJ biquad for shelves and peaks. */
export class Biquad {
  b0 = 1;
  b1 = 0;
  b2 = 0;
  a1 = 0;
  a2 = 0;
  z1 = 0;
  z2 = 0;
  static make(type: 'lp' | 'hp' | 'peak' | 'lowshelf' | 'highshelf', hz: number, q: number, gainDb = 0, sr = SR): Biquad {
    const f = new Biquad();
    const A = 10 ** (gainDb / 40);
    const w = (TAU * hz) / sr;
    const c = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0 = 0, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    if (type === 'lp') {
      b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
    } else if (type === 'hp') {
      b1 = -(1 + c); b0 = b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
    } else if (type === 'peak') {
      b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A;
    } else {
      const s = 2 * Math.sqrt(A) * al;
      const g = type === 'lowshelf' ? 1 : -1;
      b0 = A * (A + 1 - g * (A - 1) * c + s);
      b1 = g * 2 * A * (A - 1 - g * (A + 1) * c);
      b2 = A * (A + 1 - g * (A - 1) * c - s);
      a0 = A + 1 + g * (A - 1) * c + s;
      a1 = g * -2 * (A - 1 + g * (A + 1) * c);
      a2 = A + 1 + g * (A - 1) * c - s;
    }
    f.b0 = b0 / a0; f.b1 = b1 / a0; f.b2 = b2 / a0; f.a1 = a1 / a0; f.a2 = a2 / a0;
    return f;
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/**
 * Four-pole transistor-ladder style filter: zero-delay feedback, saturated input and feedback.
 * Run it at the oversampled rate. res 0..1.1 (self-oscillates near 1).
 */
export class Ladder {
  s0 = 0;
  s1 = 0;
  s2 = 0;
  s3 = 0;
  run(x: number, g: number, res: number): number {
    // g = tan(pi * fc / sr)
    const G = g / (1 + g);
    const k = 4 * res;
    const b = 1 / (1 + g);
    const S = b * (this.s3 + G * (this.s2 + G * (this.s1 + G * this.s0)));
    const G4 = G * G * G * G;
    let y = (S + G4 * x) / (1 + k * G4);
    const u = sat(x - k * sat(y));
    let v = (u - this.s0) * G;
    let o = v + this.s0;
    this.s0 = o + v;
    v = (o - this.s1) * G; o = v + this.s1; this.s1 = o + v;
    v = (o - this.s2) * G; o = v + this.s2; this.s2 = o + v;
    v = (o - this.s3) * G; y = v + this.s3; this.s3 = y + v;
    return y;
  }
}

/** 31-tap half-band-ish FIR used to come back down from an oversampled rate. */
export class Decimator {
  readonly n: number;
  readonly h: Float32Array;
  readonly buf: Float32Array;
  readonly len: number;
  p = 0;
  constructor(factor: number, tapsPerPhase = 12) {
    this.n = factor;
    const len = factor * tapsPerPhase;
    this.len = len;
    this.h = new Float32Array(len);
    let sum = 0;
    for (let i = 0; i < len; i++) {
      const x = i - (len - 1) / 2;
      const fc = 0.43 / factor;
      const s = x === 0 ? 2 * fc : Math.sin(TAU * fc * x) / (Math.PI * x);
      const w = 0.42 - 0.5 * Math.cos((TAU * i) / (len - 1)) + 0.08 * Math.cos((2 * TAU * i) / (len - 1));
      this.h[i] = s * w;
      sum += this.h[i];
    }
    for (let i = 0; i < len; i++) this.h[i] /= sum;
    this.buf = new Float32Array(len * 2);
  }
  push(x: number): void {
    const p = this.p;
    this.buf[p] = x;
    this.buf[p + this.len] = x;
    this.p = p + 1 === this.len ? 0 : p + 1;
  }
  out(): number {
    const { h, buf, len, p } = this;
    let s = 0;
    for (let i = 0; i < len; i++) s += h[i] * buf[p + i];
    return s;
  }
}

/** Stereo working buffer for one bus. */
export interface Stereo {
  L: Float32Array;
  R: Float32Array;
}
export const stereo = (n: number): Stereo => ({ L: new Float32Array(n), R: new Float32Array(n) });

/** Mix a mono one-shot into a stereo buffer with constant-power pan (-1..1). */
export function mixAt(out: Stereo, src: Float32Array, at: number, gain: number, pan = 0): void {
  const a = ((pan + 1) * Math.PI) / 4;
  const gl = gain * Math.cos(a) * 1.4142;
  const gr = gain * Math.sin(a) * 1.4142;
  const n = Math.min(src.length, out.L.length - at);
  for (let i = Math.max(0, -at); i < n; i++) {
    out.L[at + i] += src[i] * gl;
    out.R[at + i] += src[i] * gr;
  }
}

export const secs = (s: number): number => Math.round(s * SR);

/** Sidechain gain from a list of trigger times (sample positions, sorted). */
export class Ducker {
  private i = -1;
  private readonly hits: readonly { s: number; v: number }[];
  private readonly depth: number;
  private readonly tau: number;
  constructor(hits: readonly { s: number; v: number }[], depth: number, release: number) {
    this.hits = hits;
    this.depth = depth;
    this.tau = release * SR;
  }
  at(n: number): number {
    const h = this.hits;
    while (this.i + 1 < h.length && h[this.i + 1].s <= n) this.i++;
    if (this.i < 0) return 1;
    const d = n - h[this.i].s;
    if (d > this.tau * 7) return 1;
    // 1.5 ms attack keeps the duck from clicking.
    const atk = d < 72 ? d / 72 : 1;
    return 1 - this.depth * h[this.i].v * atk * Math.exp(-d / this.tau);
  }
}
