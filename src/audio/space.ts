// Reverbs and delays. Each runs over a whole send buffer and adds into an output buffer.
import { SR, TAU, type Stereo, sat, sin1 } from './dsp.ts';

export interface ReverbSpec {
  /** Seconds for a 60 dB decay. */
  time: number;
  /** Room size multiplier for the delay lengths. */
  size: number;
  /** High-frequency damping, Hz. */
  damp: number;
  /** Low cut inside the loop, Hz. */
  low: number;
  predelay: number;
  /** Delay modulation depth in samples. */
  mod: number;
  /** Input diffusion 0..0.75. */
  diffuse: number;
  gain: number;
}

export const REVERBS = {
  // A rock shaft: long, dark, uneven.
  mine: { time: 6.5, size: 1.55, damp: 2300, low: 70, predelay: 0.045, mod: 7, diffuse: 0.62, gain: 0.9 },
  // The organic cavern: long and bright with a slow swim.
  cavern: { time: 5.2, size: 1.8, damp: 6200, low: 120, predelay: 0.03, mod: 16, diffuse: 0.7, gain: 0.9 },
  // A tight concrete box for the boss.
  box: { time: 0.55, size: 0.42, damp: 5200, low: 180, predelay: 0.004, mod: 1, diffuse: 0.7, gain: 0.8 },
  plate: { time: 1.7, size: 0.75, damp: 7600, low: 220, predelay: 0.012, mod: 5, diffuse: 0.72, gain: 0.8 },
  // Open sky.
  sky: { time: 8.5, size: 2.1, damp: 9000, low: 90, predelay: 0.02, mod: 22, diffuse: 0.72, gain: 1 },
} satisfies Record<string, ReverbSpec>;

const BASE = [1423, 1777, 2039, 2311, 2689, 3049, 3463, 3907];

/** Eight-line feedback delay network with a Hadamard mix, allpass input diffusion and slow modulation. */
export function reverb(send: Stereo, out: Stereo, spec: ReverbSpec, from = 0, to = send.L.length): void {
  const N = 8;
  const size = 1 << 14;
  const mask = size - 1;
  const lines: Float32Array[] = [];
  const len = new Float64Array(N);
  const fb = new Float64Array(N);
  const lpz = new Float64Array(N);
  const hpz = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    lines.push(new Float32Array(size));
    len[i] = Math.min(size - 64, BASE[i] * spec.size);
    fb[i] = 10 ** ((-3 * len[i]) / (spec.time * SR));
  }
  const la = 1 - Math.exp((-TAU * spec.damp) / SR);
  const ha = 1 - Math.exp((-TAU * spec.low) / SR);
  const pd = Math.max(1, Math.round(spec.predelay * SR));
  const pre = 1 << 13;
  const pmask = pre - 1;
  const pl = new Float32Array(pre);
  const pr = new Float32Array(pre);
  // Two diffusers per side.
  const ap = [new Float32Array(1024), new Float32Array(1024), new Float32Array(1024), new Float32Array(1024)];
  const apl = [331, 577, 379, 641];
  const g = spec.diffuse;
  const v = new Float64Array(N);
  const { L: sl, R: sr } = send;
  const { L: ol, R: or } = out;
  let quiet = 0;
  const tail = Math.ceil(spec.time * 1.35 * SR);
  let running = false;
  for (let n = from; n < to; n++) {
    const il = sl[n];
    const ir = sr[n];
    if (il === 0 && ir === 0) {
      if (!running) continue;
      if (++quiet > tail) {
        running = false;
        for (const l of lines) l.fill(0);
        for (const a of ap) a.fill(0);
        pl.fill(0); pr.fill(0); lpz.fill(0); hpz.fill(0);
        continue;
      }
    } else {
      quiet = 0;
      running = true;
    }
    pl[n & pmask] = il;
    pr[n & pmask] = ir;
    let a = pl[(n - pd) & pmask];
    let b = pr[(n - pd) & pmask];
    let d = ap[0][(n - apl[0]) & 1023];
    let w = a + d * g; ap[0][n & 1023] = w; a = d - w * g;
    d = ap[1][(n - apl[1]) & 1023]; w = a + d * g; ap[1][n & 1023] = w; a = d - w * g;
    d = ap[2][(n - apl[2]) & 1023]; w = b + d * g; ap[2][n & 1023] = w; b = d - w * g;
    d = ap[3][(n - apl[3]) & 1023]; w = b + d * g; ap[3][n & 1023] = w; b = d - w * g;
    for (let i = 0; i < N; i++) {
      const m = i < 4 ? spec.mod * sin1(n * (0.11 + 0.037 * i) / SR + i * 0.13) : 0;
      const rp = n - len[i] - m;
      const ri = Math.floor(rp);
      const fr = rp - ri;
      const line = lines[i];
      const x0 = line[ri & mask];
      const x = x0 + (line[(ri + 1) & mask] - x0) * fr;
      lpz[i] += (x - lpz[i]) * la;
      hpz[i] += (lpz[i] - hpz[i]) * ha;
      v[i] = (lpz[i] - hpz[i]) * fb[i];
    }
    ol[n] += (v[0] - v[2] + v[4] - v[6]) * 0.5 * spec.gain;
    or[n] += (v[1] - v[3] + v[5] - v[7]) * 0.5 * spec.gain;
    // Fast Hadamard, normalized.
    let t0 = v[0] + v[1], t1 = v[0] - v[1], t2 = v[2] + v[3], t3 = v[2] - v[3];
    let t4 = v[4] + v[5], t5 = v[4] - v[5], t6 = v[6] + v[7], t7 = v[6] - v[7];
    const u0 = t0 + t2, u2 = t0 - t2, u1 = t1 + t3, u3 = t1 - t3;
    const u4 = t4 + t6, u6 = t4 - t6, u5 = t5 + t7, u7 = t5 - t7;
    const s = 0.35355339;
    t0 = (u0 + u4) * s; t4 = (u0 - u4) * s; t1 = (u1 + u5) * s; t5 = (u1 - u5) * s;
    t2 = (u2 + u6) * s; t6 = (u2 - u6) * s; t3 = (u3 + u7) * s; t7 = (u3 - u7) * s;
    const w0 = n & mask;
    lines[0][w0] = t0 + a; lines[1][w0] = t1 + b; lines[2][w0] = t2 + a; lines[3][w0] = t3 + b;
    lines[4][w0] = t4 - a; lines[5][w0] = t5 - b; lines[6][w0] = t6 + b; lines[7][w0] = t7 + a;
  }
}

/** Ping-pong delay with tape-style saturation, darkening and wow. Adds wet signal into out. */
export function delay(
  send: Stereo, out: Stereo,
  o: { left: number; right: number; fb: number; tone: number; low: number; wow: number; gain: number },
  from = 0, to = send.L.length,
): void {
  const size = 1 << 17;
  const mask = size - 1;
  const bl = new Float32Array(size);
  const br = new Float32Array(size);
  const dl = o.left * SR;
  const dr = o.right * SR;
  const la = 1 - Math.exp((-TAU * o.tone) / SR);
  const ha = 1 - Math.exp((-TAU * o.low) / SR);
  let z1 = 0, z2 = 0, h1 = 0, h2 = 0;
  for (let n = from; n < to; n++) {
    const w = o.wow * (sin1((n * 0.41) / SR) + 0.4 * sin1((n * 2.7) / SR));
    let p = n - dl - w;
    let i = Math.floor(p);
    let f = p - i;
    let a = bl[i & mask];
    a += (bl[(i + 1) & mask] - a) * f;
    p = n - dr + w;
    i = Math.floor(p);
    f = p - i;
    let b = br[i & mask];
    b += (br[(i + 1) & mask] - b) * f;
    z1 += (a - z1) * la; h1 += (z1 - h1) * ha; a = z1 - h1;
    z2 += (b - z2) * la; h2 += (z2 - h2) * ha; b = z2 - h2;
    out.L[n] += a * o.gain;
    out.R[n] += b * o.gain;
    bl[n & mask] = sat(send.L[n] + b * o.fb);
    br[n & mask] = sat(send.R[n] + a * o.fb);
  }
}
