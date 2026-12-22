// ITU-R BS.1770-4 loudness with gating, and a 4x oversampled true-peak meter.
import { SR } from './dsp.ts';

/** K-weighting for 48 kHz, straight from the standard. */
class KWeight {
  a1 = 0; a2 = 0; b1 = 0; b2 = 0;
  run(x: number): number {
    // Stage 1: head shelf.
    const w = x + 1.69065929318241 * this.a1 - 0.73248077421585 * this.a2;
    const y = 1.53512485958697 * w - 2.69169618940638 * this.a1 + 1.19839281085285 * this.a2;
    this.a2 = this.a1; this.a1 = w;
    // Stage 2: high-pass.
    const v = y + 1.99004745483398 * this.b1 - 0.99007225036621 * this.b2;
    const z = v - 2 * this.b1 + this.b2;
    this.b2 = this.b1; this.b1 = v;
    return z;
  }
}

/** Mean-square per 100 ms step for L+R after K-weighting. */
function kSteps(L: Float32Array, R: Float32Array): Float64Array {
  const step = SR / 10;
  const n = Math.floor(L.length / step);
  const out = new Float64Array(n);
  const kl = new KWeight(), kr = new KWeight();
  for (let s = 0; s < n; s++) {
    let e = 0;
    for (let i = s * step; i < (s + 1) * step; i++) {
      const a = kl.run(L[i]), b = kr.run(R[i]);
      e += a * a + b * b;
    }
    out[s] = e / step;
  }
  return out;
}
const lufs = (ms: number): number => -0.691 + 10 * Math.log10(ms + 1e-30);

export function integrated(L: Float32Array, R: Float32Array): number {
  const st = kSteps(L, R);
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= st.length; i++) blocks.push((st[i] + st[i + 1] + st[i + 2] + st[i + 3]) / 4);
  const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const abs = blocks.filter((b) => lufs(b) > -70);
  if (!abs.length) return -Infinity;
  const gate = lufs(mean(abs)) - 10;
  return lufs(mean(abs.filter((b) => lufs(b) > gate)));
}

const PHASES = 4;
const TAPS = 12;
const FIR: Float64Array[] = [];
for (let p = 1; p < PHASES; p++) {
  const h = new Float64Array(TAPS);
  let sum = 0;
  for (let i = 0; i < TAPS; i++) {
    const x = i - (TAPS / 2 - 1) - p / PHASES;
    const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / (TAPS / 2 + 0.25));
    h[i] = (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w;
    sum += h[i];
  }
  for (let i = 0; i < TAPS; i++) h[i] /= sum;
  FIR.push(h);
}
/** Largest reconstructed magnitude between sample i and i+1, sample i included. */
export function peakAt(x: Float32Array, i: number): number {
  let m = Math.abs(x[i]);
  if (i < 5 || i + 7 >= x.length) return m;
  for (const h of FIR) {
    let s = 0;
    for (let k = 0; k < TAPS; k++) s += h[k] * x[i - 5 + k];
    if (s < 0) s = -s;
    if (s > m) m = s;
  }
  return m;
}
export function truePeak(L: Float32Array, R: Float32Array): number {
  let m = 0;
  for (const c of [L, R]) {
    for (let i = 0; i < c.length; i++) {
      // Only samples near the current maximum can produce a higher peak between them.
      if (Math.abs(c[i]) < m * 0.6) continue;
      const p = peakAt(c, i);
      if (p > m) m = p;
    }
  }
  return 20 * Math.log10(m + 1e-30);
}
