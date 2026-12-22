// The mix stage: sums the buses, rearranges and damages the result on purpose, then masters it.
import { BAR, BAR_SAMPLES, ESCAPE_STAGES, TOTAL_SAMPLES } from '../timeline.ts';
import { song } from '../score/song.ts';
import { Biquad, OnePole, Rng, SR, Svf, clamp, curve, db, sat, sin1, smooth, stereo, type Stereo } from './dsp.ts';
import { BEEP_FROM, BEEP_LEN } from './bus/beeper.ts';
import { peakAt } from './loudness.ts';
import type { BusName } from './jobs.ts';

const N = TOTAL_SAMPLES;
const B = (bar: number): number => Math.round(bar * BAR_SAMPLES);

/** Fader positions in dB. */
export const FADERS: Record<BusName, number> = {
  kick: -3.5, breaks: -4.5, metal: -5, acid: -10.5, sub: -5, atmos: -4, lead: -5, chords: -6.5, fx: -6, beeper: 0,
};
/** Per-bus moves in dB by bar, on top of the faders. */
const MOVES: Partial<Record<BusName, readonly (readonly [number, number])[]>> = {
  kick: [[0, -5], [23.9, -4], [24, -5], [39.9, -5], [40, -3.5], [71.9, -3], [72, -2.5], [96, 2], [103, 2], [104, -3.5], [140, -3], [152, 0]],
  sub: [[0, -3], [40, -5], [71, -4.5], [104, -4.5], [140, -4], [144, 0.5], [148, 0], [152, -3], [172, -3], [176, -1]],
  acid: [[24, 3], [39.9, 5], [40, 6], [63.9, 7.5], [64, 7], [72, 6], [104, 8], [134, 8], [138, 9], [140, 6], [152, 4]],
  breaks: [[0, 0], [24, 1], [40, 3], [72, 3], [104, 3.5], [140, 3], [144, 3], [152, 0.5]],
  metal: [[0, 3], [24, 2], [39, 2], [64, 3], [88, 1]],
  atmos: [[0, 3], [24, 3], [40, 3], [88, 2], [96, 0], [184, 0], [192, 3]],
  lead: [[0, 1], [80, 1], [88, 3], [94, 3], [96, 2], [103, 2], [104, 2.5], [140, 2], [152, 0.5], [172, 1], [176, 4], [184, 4], [188, 2], [192, 1]],
  chords: [[0, 0], [58, 0], [60, 2], [90, 2], [134, 0], [140, 0], [152, 5], [172, 5], [176, 0]],
  fx: [[0, 0], [39, 2], [40, 5], [71, 5], [96, 2], [104, 1], [150, -1], [152, 5], [172, 5], [176, 0]],
};

/** A slow hand on the master fader, in dB by bar. This is where the shape of the whole piece lives. */
const RIDE = [
  [0, -8], [4, -6.5], [12, -5.5], [16, -4], [23.9, -3], [24, -6.5], [31, -4.5], [38.99, -4], [39.12, -7], [39.36, -13], [39.6, -7], [39.98, -3.5], [40, -3.5], [48, -2.5], [56, -1.5], [63.9, -1], [64, -2], [68, -1.2], [72, -1.5], [80, 0], [88, 0],
  [92, 0], [95.9, -2], [96, -9], [102.99, -9], [103, 1], [104, -1.2], [116, -0.8], [128, -1.6], [138, -1], [140, -1], [144, -1], [150, 0], [152, -0.6], [172, -0.6], [176, 0.5], [183, -0.5], [188, -2.5], [190.5, -5.5], [192, -8],
] as const;

export function addBus(mix: Stereo, bus: Stereo, name: BusName): void {
  const moves = MOVES[name];
  let g = db(FADERS[name]);
  for (let i = 0; i < N; i++) {
    if (moves && (i & 63) === 0) g = db(FADERS[name] + curve(moves, i / BAR_SAMPLES));
    mix.L[i] += bus.L[i] * g; mix.R[i] += bus.R[i] * g;
  }
}

function applyEdits(m: Stereo): void {
  const src = { L: m.L.slice(), R: m.R.slice() };
  for (const e of song.edits) {
    const d = B(e.dst), s = B(e.src), n = B(e.len);
    for (let i = 0; i < n; i++) {
      const j = e.rev ? s + n - 1 - i : s + i;
      // 1 ms fades at each fold keep the seams crisp but not clicky.
      const f = Math.min(1, (i + 1) / 48, (n - i) / 48);
      m.L[d + i] = src.L[j] * f;
      m.R[d + i] = src.R[j] * f;
    }
  }
}

/** Bars 116-124: the mix goes soft. Pitch sways, and long echoes pile up on top of each other. */
function smear(m: Stereo): void {
  const from = B(116), to = B(125.5);
  const size = 1 << 17, mask = size - 1;
  const bl = new Float32Array(size), br = new Float32Array(size);
  const dl = new Float32Array(4096), dr = new Float32Array(4096);
  const zl = new Svf(2600, 0.7), zr = new Svf(2600, 0.7), hl = new OnePole(170), hr = new OnePole(170);
  const AMT = [[116, 0], [117, 0.55], [119, 0.9], [122, 0.8], [123.8, 0.5], [124, 0], [126, 0]] as const;
  const TAPL = Math.round(BAR * 0.375 * SR), TAPR = Math.round(BAR * 0.5 * SR);
  let a = 0;
  for (let n = from; n < to; n++) {
    const i = n - from;
    if ((i & 31) === 0) a = curve(AMT, n / BAR_SAMPLES);
    dl[n & 4095] = m.L[n]; dr[n & 4095] = m.R[n];
    const sway = a * (430 * (1 + sin1((i * 0.41) / SR + 0.75)) + 60 * (1 + sin1((i * 2.3) / SR)));
    const p = n - 1 - sway;
    const k = Math.floor(p), f = p - k;
    let l = m.L[n], r = m.R[n];
    if (a > 0) {
      l = dl[k & 4095] + (dl[(k + 1) & 4095] - dl[k & 4095]) * f;
      r = dr[k & 4095] + (dr[(k + 1) & 4095] - dr[k & 4095]) * f;
    }
    const el = hl.hp(zl.run(bl[(i - TAPL) & mask])), er = hr.hp(zr.run(br[(i - TAPR) & mask]));
    bl[i & mask] = sat(l * a * 0.75 + er * 0.72);
    br[i & mask] = sat(r * a * 0.75 + el * 0.72);
    const tail = n < B(124) ? 1 : 1 - smooth(124, 125.4, n / BAR_SAMPLES);
    m.L[n] = l * (1 - 0.25 * a) + el * 0.85 * tail;
    m.R[n] = r * (1 - 0.25 * a) + er * 0.85 * tail;
  }
}

/** Bars 134.125-138: one burst, held still and walked around. Built only from the blast itself. */
function freeze(m: Stereo): void {
  const from = B(134.125), to = B(138);
  const s0 = B(134.02), s1 = B(134.7);
  const src = { L: m.L.slice(s0, s1 + SR), R: m.R.slice(s0, s1 + SR) };
  const cloud = stereo(to - from);
  const r = new Rng(134);
  const LEVEL = [[0, 0.9], [0.25, 0.62], [1.5, 0.42], [2.8, 0.34], [3.5, 0.5], [3.87, 1.05]] as const;
  for (let t = 0; t < to - from; t += Math.round(SR * 0.014)) {
    const len = Math.round(SR * r.range(0.09, 0.32));
    const drift = smooth(0, to - from, t);
    const pos = r.uni() * (s1 - s0 - 2400) * (0.25 + 0.75 * drift);
    const oct = r.uni();
    const rate = (oct < 0.16 ? 2 : oct < 0.34 ? 0.5 : 1) * (1 + r.bi() * 0.006) * (r.uni() < 0.5 ? -1 : 1);
    const pan = r.bi();
    const g = curve(LEVEL, t / BAR_SAMPLES) * 0.3;
    for (let i = 0; i < len && t + i < to - from; i++) {
      const p = rate > 0 ? pos + i * rate : pos + len * -rate + i * rate;
      const k = Math.floor(p);
      if (k < 0 || k + 1 >= src.L.length) continue;
      const f = p - k;
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / len);
      const x = src.L[k] + (src.L[k + 1] - src.L[k]) * f, y = src.R[k] + (src.R[k + 1] - src.R[k]) * f;
      cloud.L[t + i] += x * w * g * (1 - pan * 0.8);
      cloud.R[t + i] += y * w * g * (1 + pan * 0.8);
    }
  }
  const hl = new OnePole(90), hr = new OnePole(90);
  const cut = 480;
  for (let i = 0; i < to - from; i++) {
    const n = from + i;
    const dry = i < 4800 ? 1 - i / 4800 : 0; // the real blast hands over to its frozen copy in 100 ms
    const e = Math.min(1, i / 2400, (to - from - i) / cut);
    m.L[n] = m.L[n] * dry + hl.hp(cloud.L[i]) * e;
    m.R[n] = m.R[n] * dry + hr.hp(cloud.R[i]) * e;
  }
}

/** The three pillar rooms: under water, then under ice. The third is handled by the reversed edits. */
function roomTone(m: Stereo): void {
  const a = [new Svf(500, 0.9), new Svf(500, 0.9), new Svf(500, 0.7), new Svf(500, 0.7)];
  for (let n = B(80); n < B(82.5); n++) {
    if ((n & 31) === 0) {
      const u = (n - B(80)) / B(2.5);
      const hz = (430 + 260 * sin1(u * 4.1)) * (1 + 14 * smooth(0.97, 1, u)) * (1 + 10 * (1 - smooth(0, 0.03, u)));
      a[0].set(hz, 1.4); a[1].set(hz * 1.07, 1.4); a[2].set(hz * 2.2, 0.7); a[3].set(hz * 2.2, 0.7);
    }
    m.L[n] = a[2].run(a[0].run(m.L[n])) * 1.35;
    m.R[n] = a[3].run(a[1].run(m.R[n])) * 1.35;
  }
}

/** Sliding-window true-peak limiter: look ahead, take the lowest gain, smooth it with a box average. */
function limit(m: Stereo, ceiling: number, release: number, from = 0, to = N): void {
  const W = 96;
  const n = to - from;
  const need = new Float32Array(n + W);
  need.fill(1);
  for (let i = 0; i < n; i++) {
    const a = Math.max(Math.abs(m.L[from + i]), Math.abs(m.R[from + i]));
    if (a < ceiling * 0.55) continue;
    const p = Math.max(peakAt(m.L, from + i), peakAt(m.R, from + i));
    if (p > ceiling) need[i] = ceiling / p;
  }
  // Minimum over the next W samples, by monotonic queue.
  const q = new Int32Array(n + W);
  let h = 0, t = 0;
  const lo = new Float32Array(n);
  for (let i = 0; i < n + W; i++) {
    while (t > h && need[q[t - 1]] >= need[i]) t--;
    q[t++] = i;
    if (q[h] <= i - W) h++;
    if (i >= W - 1 && i - W + 1 < n) lo[i - W + 1] = need[q[h]];
  }
  const rel = 1 - Math.exp(-1 / (release * SR));
  let g = 1, sum = 0;
  const ring = new Float64Array(W).fill(1);
  sum = W;
  for (let i = 0; i < n; i++) {
    g = lo[i] < g ? lo[i] : g + (lo[i] - g) * rel;
    // The average lags by W samples, exactly the look-ahead, so the gain is in place when the peak lands.
    const k = i % W;
    sum += g - ring[k];
    ring[k] = g;
    const y = sum / W;
    m.L[from + i] *= y;
    m.R[from + i] *= y;
  }
}

/** Escape stages 128 colors down to 4: fewer bits, fewer samples, and a narrowing picture. */
const CRUSH: Record<number, { drive: number; width: number; lp: number; out: number }> = {
  12: { drive: 1, width: 0.85, lp: 11000, out: 0.97 },
  8: { drive: 1, width: 0.65, lp: 7800, out: 0.97 },
  4: { drive: 1.15, width: 0.4, lp: 5900, out: 0.92 },
  2: { drive: 1.25, width: 0.2, lp: 4100, out: 0.8 },
};
function crush(m: Stereo): void {
  ESCAPE_STAGES.forEach((s, k) => {
    const c = CRUSH[s.bits];
    if (!c) return;
    const from = B(s.bar), to = B(ESCAPE_STAGES[k + 1].bar);
    const hold = SR / s.rate;
    const steps = 2 ** (s.bits - 1);
    const f = [new Svf(c.lp, 0.6), new Svf(c.lp, 0.6), new Svf(c.lp, 1.1), new Svf(c.lp, 1.1)];
    let hm = 0, hs = 0;
    const quant = (x: number): number => {
      const y = clamp(x, -0.9999, 0.9999) * steps;
      return s.bits <= 2 ? (Math.floor(y) + 0.5) / steps : Math.round(y) / steps;
    };
    for (let n = from; n < to; n++) {
      const l = f[2].run(f[0].run(m.L[n])), r = f[3].run(f[1].run(m.R[n]));
      if ((n - from) % hold === 0) {
        const mid = (l + r) * 0.5 * c.drive, side = (l - r) * 0.5 * c.drive * c.width;
        hm = quant(mid + side); hs = quant(mid - side);
      }
      m.L[n] = hm * c.out;
      m.R[n] = hs * c.out;
    }
  });
}

export function master(m: Stereo, beeper: Stereo, onStep?: (u: number) => void): Stereo {
  applyEdits(m);
  roomTone(m);
  smear(m);
  freeze(m);
  onStep?.(0.2);

  // Tone, glue and level, warmed up on the end of the loop so bar 0 follows bar 191.
  const hpL = Biquad.make('hp', 24, 0.7), hpR = Biquad.make('hp', 24, 0.7);
  const loL = Biquad.make('peak', 260, 0.7, -2), loR = Biquad.make('peak', 260, 0.7, -2);
  const hiL = Biquad.make('highshelf', 5200, 0.6, 3.5), hiR = Biquad.make('highshelf', 5200, 0.6, 3.5);
  const s1 = Biquad.make('hp', 115, 0.54), s2 = Biquad.make('hp', 115, 1.31);
  const det = new OnePole(100);
  let env = 0, gain = 1, ride = 1;
  const thr = 0.3;
  const atk = 1 - Math.exp(-1 / (0.012 * SR)), rel = 1 - Math.exp(-1 / (0.14 * SR));
  const out = stereo(N);
  const PRE = 3 * SR;
  for (let q = -PRE; q < N; q++) {
    const i = q < 0 ? q + N : q;
    if ((i & 31) === 0) ride = db(curve(RIDE, i / BAR_SAMPLES)) * 1.42;
    let l = hiL.run(loL.run(hpL.run(m.L[i]))) * ride;
    let r = hiR.run(loR.run(hpR.run(m.R[i]))) * ride;
    // Everything under 100 Hz goes to the middle.
    const mid = (l + r) * 0.5;
    const side = s2.run(s1.run((l - r) * 0.5)) * 1.5;
    l = mid + side; r = mid - side;
    const p = det.hp(mid) ** 2 + side * side;
    env += (p - env) * (p > env ? atk : rel);
    const lev = Math.sqrt(env) * 1.41;
    const want = lev > thr ? (thr / lev) ** 0.42 : 1;
    gain += (want - gain) * 0.004;
    l *= gain; r *= gain;
    // Soft knee: linear to 0.6, then rounding off.
    const soft = (x: number): number => { const a = Math.abs(x); return a < 0.6 ? x : Math.sign(x) * (0.6 + 0.42 * sat((a - 0.6) / 0.42)); };
    if (q >= 0) { out.L[i] = soft(l); out.R[i] = soft(r); }
  }
  onStep?.(0.5);
  limit(out, db(-1.6), 0.06);
  onStep?.(0.7);
  crush(out);

  // Bars 172-175 belong to the beeper alone.
  for (let i = 0; i < BEEP_LEN; i++) {
    out.L[BEEP_FROM + i] = beeper.L[i] * 0.45;
    out.R[BEEP_FROM + i] = beeper.R[i] * 0.45;
  }
  // Each time the escape loses colors the signal drops out for half a sixteenth first, then slams back smaller.
  for (const st of ESCAPE_STAGES.slice(1)) {
    const end = B(st.bar), len = 2250, f = 96;
    for (let i = 0; i < len; i++) {
      const k = i < f ? 1 - i / f : 0;
      out.L[end - len + i] *= k; out.R[end - len + i] *= k;
    }
  }
  // Bar 103: after the blow, nothing. Not quiet, nothing.
  const z0 = B(103.25), z1 = B(104);
  for (let i = 0; i < 240; i++) { out.L[z0 - 240 + i] *= 1 - i / 240; out.R[z0 - 240 + i] *= 1 - i / 240; }
  out.L.fill(0, z0, z1); out.R.fill(0, z0, z1);
  // The crushed bars make new sub-100 Hz side signal. Take it back out, then catch the last peaks.
  const t1 = Biquad.make('hp', 115, 0.54), t2 = Biquad.make('hp', 115, 1.31);
  for (let i = B(156); i < B(172); i++) {
    const mid = (out.L[i] + out.R[i]) * 0.5, side = t2.run(t1.run((out.L[i] - out.R[i]) * 0.5));
    out.L[i] = mid + side; out.R[i] = mid - side;
  }
  limit(out, db(-1.25), 0.03);
  onStep?.(1);
  return out;
}
