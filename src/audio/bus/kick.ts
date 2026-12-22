import type { KickKind } from '../../score/parts.ts';
import { song } from '../../score/song.ts';
import { Decimator, OnePole, Rng, SR, Svf, sat, sin1, type Stereo } from '../dsp.ts';
import { S, buffer, foldTail, rooms } from './common.ts';

interface Voice { base: number; sweep: number; fast: number; knock: number; slow: number; hold: number; decay: number; click: number; noise: number; push: number; tone: number }
const VOICES: Record<KickKind, Voice> = {
  mine: { base: 43, sweep: 120, fast: 0.012, knock: 46, slow: 0.07, hold: 0.05, decay: 0.34, click: 0.25, noise: 0.3, push: 1.6, tone: 3800 },
  acid: { base: 49, sweep: 260, fast: 0.007, knock: 70, slow: 0.034, hold: 0.07, decay: 0.095, click: 0.7, noise: 0.18, push: 1.7, tone: 11000 },
  boss: { base: 52, sweep: 330, fast: 0.009, knock: 105, slow: 0.042, hold: 0.13, decay: 0.07, click: 0.9, noise: 0.35, push: 7.5, tone: 7200 },
  jungle: { base: 58, sweep: 210, fast: 0.006, knock: 70, slow: 0.028, hold: 0.045, decay: 0.06, click: 0.8, noise: 0.3, push: 2.2, tone: 9000 },
  tom: { base: 73.4, sweep: 40, fast: 0.02, knock: 32, slow: 0.09, hold: 0.03, decay: 0.3, click: 0.12, noise: 0.25, push: 1.3, tone: 2400 },
  heart: { base: 44, sweep: 0, fast: 0.02, knock: 26, slow: 0.05, hold: 0.02, decay: 0.12, click: 0, noise: 0, push: 1, tone: 260 },
};

function synth(kind: KickKind, drive: number, tune: number): Float32Array {
  const v = VOICES[kind];
  const len = S(Math.min(1.6, v.hold + v.decay * 7));
  const out = new Float32Array(len);
  const OS = 4;
  const dec = new Decimator(OS, 10);
  const rng = new Rng(kind.length * 77 + 5);
  const mul = 2 ** (tune / 12);
  const nf = new Svf(kind === 'mine' ? 900 : 2600, 0.8);
  const tone = new OnePole(v.tone);
  const tone2 = new OnePole(v.tone);
  const dc = new OnePole(24);
  const amt = v.push * (0.6 + drive * 1.2);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f = (v.base + v.sweep * Math.exp(-t / v.fast) + v.knock * Math.exp(-t / v.slow)) * mul;
    const a = Math.min(1, t / 0.0006) * (t < v.hold ? 1 : Math.exp(-(t - v.hold) / v.decay));
    nf.run(rng.bi());
    const nz = nf.bp * v.noise * Math.exp(-t / 0.014);
    const ck = t < 0.0025 ? v.click * Math.cos(t * 2600 * Math.PI) * (1 - t / 0.0025) : 0;
    for (let o = 0; o < OS; o++) {
      ph += f / (SR * OS);
      let x = sin1(ph) * a + nz + ck;
      if (kind === 'boss') {
        // Two stages with an uneven bias: the second harmonic is what makes it bark.
        x = sat(x * amt * 0.7 + 0.18 * a);
        x = sat(x * 2.2 + 0.25 * sin1(ph * 2) * a);
      } else x = sat(x * amt);
      dec.push(x);
    }
    const y = tone2.lp(tone.lp(dec.out()));
    out[i] = dc.hp(y) * Math.min(1, (len - i) / 400);
  }
  return out;
}

const LEVEL: Record<KickKind, number> = { mine: 0.95, acid: 0.98, boss: 0.92, jungle: 0.82, tom: 0.85, heart: 0.42 };
const SEND: Record<KickKind, number> = { mine: 0.22, acid: 0.012, boss: 0.03, jungle: 0.02, tom: 0.4, heart: 0.12 };

export function renderKick(): Stereo {
  const out = buffer();
  const send = buffer();
  const cache = new Map<string, Float32Array>();
  const list = song.kicks;
  list.forEach((k, i) => {
    const key = `${k.kind}/${k.drive.toFixed(2)}/${k.tune}`;
    let b = cache.get(key);
    if (!b) cache.set(key, (b = synth(k.kind, k.drive, k.tune)));
    const at = S(k.t);
    // One voice: a new kick cuts the last one off with a 3 ms fade.
    const end = i + 1 < list.length ? S(list[i + 1].t) - at : b.length;
    const n = Math.min(b.length, Math.max(end, 200));
    const g = LEVEL[k.kind] * k.vel;
    const sg = g * SEND[k.kind];
    const fade = 144;
    for (let j = 0; j < n; j++) {
      const x = b[j] * (n < b.length && j > n - fade ? (n - j) / fade : 1);
      out.L[at + j] += x * g;
      out.R[at + j] += x * g;
      send.L[at + j] += x * sg;
      send.R[at + j] += x * sg;
    }
  });
  const wet = buffer();
  rooms(send, wet);
  // Keep the low end of the room mono and small.
  const hl = new Svf(110, 0.7);
  const hr = new Svf(110, 0.7);
  for (let i = 0; i < out.L.length; i++) {
    hl.run(wet.L[i]);
    hr.run(wet.R[i]);
    out.L[i] += hl.hp;
    out.R[i] += hr.hp;
  }
  return foldTail(out);
}
