import { BAR, TOTAL_SAMPLES } from '../../timeline.ts';
import { Biquad, Ducker, SR, Svf, blep, curve, mtof, sat, sin1, type Stereo } from '../dsp.ts';
import { N, buffer, duckHits, foldTail } from './common.ts';

/** White noise addressed by position, so bar 191 runs into bar 0 with no seam. */
function hash(i: number, salt: number): number {
  let h = Math.imul((i % TOTAL_SAMPLES) + salt * 7919, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca77);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae3d);
  return (h ^ (h >>> 16)) * 4.656612873077393e-10;
}
/** Whole cycles over 288 s: anything built from these repeats exactly. */
const LOOP = TOTAL_SAMPLES / SR;
const lock = (hz: number): number => Math.round(hz * LOOP) / LOOP;

// Section levels by bar. The first and last values match, because they are the same moment.
const DRONE = [[0, 0.95], [3.5, 1], [16, 0.85], [23.5, 0.75], [24, 0.55], [31.9, 0.5], [32, 0.75], [33, 0.5], [38.9, 0.6], [39, 0.05], [39.5, 0.2], [40, 0.16], [64, 0.12], [66, 0.3], [72, 0.2], [80, 0.32], [88, 0.4], [92, 0.7], [95.9, 0.5], [96, 0.16], [102, 0.16], [103, 0.05], [104, 0], [184, 0], [188, 0.35], [191, 0.9], [192, 0.95]] as const;
const WIND = [[0, 0.8], [4, 0.55], [16, 0.4], [24, 0.45], [32, 0.3], [39, 0.35], [39.5, 0.5], [40, 0.04], [66, 0.12], [72, 0.05], [80, 0.1], [88, 0.2], [94, 0.5], [96, 0.07], [103, 0.03], [104, 0], [176, 0], [176.2, 0.35], [184, 0.3], [190, 0.6], [192, 0.8]] as const;
const GEARS = [[0, 0], [3, 0.12], [4, 0.5], [12, 0.75], [16, 1], [23, 1], [23.4, 0.2], [24, 0.25], [32, 0.25], [32.01, 0], [33, 0.3], [38.9, 0.4], [39, 0], [40, 0]] as const;
const DUST = [[88, 0], [92, 0.4], [96, 0.7], [102, 0.9], [103, 0], [184, 0], [186, 0.25], [191, 0.1], [192, 0]] as const;

export function renderAtmos(): Stereo {
  const out = buffer();
  const freqs = [mtof(26), mtof(26) * 1.0045, mtof(38) * 0.9972, mtof(38) * 1.003, mtof(45) * 1.0011, mtof(45) * 0.9968, mtof(50) * 1.002].map(lock);
  const gains = [0.9, 0.6, 0.6, 0.6, 0.36, 0.36, 0.2];
  const pans = [0, 0, -0.6, 0.6, -0.35, 0.35, 0.1];
  const lpL = new Svf(300, 1.1), lpR = new Svf(300, 1.1), lp2L = new Svf(300, 0.8), lp2R = new Svf(300, 0.8);
  const w = [new Svf(400, 5), new Svf(400, 5), new Svf(900, 7), new Svf(900, 7), new Svf(180, 1.2), new Svf(180, 1.2)];
  const g1 = new Svf(620, 3), g2 = new Svf(1500, 4), g3 = new Svf(230, 1.4);
  const d1 = new Svf(7000, 6), d2 = new Svf(8800, 6);
  const hpL = Biquad.make('hp', 30, 0.7), hpR = Biquad.make('hp', 30, 0.7);
  const PRE = 4 * SR; // warm the filters on the end of the loop so sample 0 follows sample N-1
  let dr = 0, wi = 0, ge = 0, du = 0;
  let gate = 0;
  const lf = [0.031, 0.047, 0.073, 0.11, 0.19].map(lock);
  for (let q = -PRE; q < N; q++) {
    const i = q < 0 ? q + N : q;
    const t = i / SR;
    if ((i & 31) === 0 || q === -PRE) {
      const bar = t / BAR;
      dr = curve(DRONE, bar); wi = curve(WIND, bar); ge = curve(GEARS, bar); du = curve(DUST, bar);
      const open = 150 + 210 * (0.5 + 0.5 * sin1(t * lf[0])) + 120 * (0.5 + 0.5 * sin1(t * lf[2] + 0.3));
      lpL.set(open, 1.3); lpR.set(open * 1.12, 1.3); lp2L.set(open * 2.2, 0.7); lp2R.set(open * 2.4, 0.7);
      const a = 330 * 2 ** (0.9 * sin1(t * lf[1]) + 0.4 * sin1(t * lf[3]));
      w[0].set(a, 5); w[1].set(a * 1.09, 5); w[2].set(a * 2.51, 8); w[3].set(a * 2.37, 8);
    }
    let l = 0, r = 0;
    if (dr > 0.0005) {
      for (let k = 0; k < 7; k++) {
        const p0 = freqs[k] * t;
        const p = p0 - Math.floor(p0);
        const s = (2 * p - 1 - blep(p, freqs[k] / SR)) * gains[k];
        l += s * (1 - pans[k]); r += s * (1 + pans[k]);
      }
      const trem = 0.86 + 0.14 * sin1(t * lf[4]);
      l = sat(lp2L.run(lpL.run(l)) * 0.7) * dr * 0.34 * trem;
      r = sat(lp2R.run(lpR.run(r)) * 0.7) * dr * 0.34 * trem;
    }
    if (wi > 0.0005) {
      const n1 = hash(i, 1), n2 = hash(i, 2);
      for (let k = 0; k < 3; k++) { w[k * 2].run(n1); w[k * 2 + 1].run(n2); }
      const gust = 0.6 + 0.4 * sin1(t * lf[3] + 0.2) * sin1(t * lf[2]);
      l += (w[0].bp * 0.5 + w[2].bp * 0.16 + w[4].lp * 0.35) * wi * 0.3 * gust;
      r += (w[1].bp * 0.5 + w[3].bp * 0.16 + w[5].lp * 0.35) * wi * 0.3 * gust;
    }
    if (ge > 0.0005) {
      // A gear train: teeth on the sixteenths, a heavier cog on the dotted eighths.
      const six = (t / BAR) * 16;
      const f16 = six - Math.floor(six);
      const f3 = six / 3 - Math.floor(six / 3);
      gate = 0.35 * Math.exp(-f16 * 9) + 0.65 * Math.exp(-f3 * 7);
      const n3 = hash(i, 3);
      g1.run(n3); g2.run(n3); g3.run(n3);
      const buzz = sat(6 * sin1(t * 73.42)) * 0.12;
      const x = (g1.bp * 0.5 + g2.bp * 0.25 * Math.exp(-f16 * 14) + g3.bp * 0.6 + buzz) * gate * ge * 0.33;
      l += x * (0.8 + 0.4 * f3); r += x * (1.2 - 0.4 * f3);
    }
    if (du > 0.0005) {
      const n4 = hash(i, 4), n5 = hash(i, 5);
      d1.run(n4 * n4 * n4 * n4 * n4 * 3); d2.run(n5 * n5 * n5 * n5 * n5 * 3);
      l += d1.bp * du * 0.011; r += d2.bp * du * 0.011;
    }
    l = hpL.run(l); r = hpR.run(r);
    if (q >= 0) { out.L[i] = l; out.R[i] = r; }
  }
  const duck = new Ducker(duckHits, 0.35, 0.12);
  for (let i = 0; i < N; i++) { const g = duck.at(i); out.L[i] *= g; out.R[i] *= g; }
  return foldTail(out);
}
