import type { MetalKind } from '../../score/parts.ts';
import { song } from '../../score/song.ts';
import { Rng, SR, Svf, TAU, mixAt, mtof, sat, type Stereo } from '../dsp.ts';
import { S, buffer, foldTail, rooms } from './common.ts';

interface Plate { ratios: number[]; decay: number; tilt: number; hit: number; hitHz: number; push: number; level: number }
// Partials of struck plates, bars and shells. The first ratio carries the pitch.
const PLATES: Record<MetalKind, Plate> = {
  clank: { ratios: [1, 1.506, 2.01, 2.83, 3.61, 4.77, 6.12, 7.93], decay: 0.85, tilt: 0.72, hit: 0.5, hitHz: 2400, push: 1.4, level: 0.5 },
  anvil: { ratios: [1, 2.32, 3.09, 4.25, 5.43, 6.79, 8.21, 9.9], decay: 0.42, tilt: 0.86, hit: 0.9, hitHz: 4200, push: 2.4, level: 0.4 },
  door: { ratios: [1, 1.34, 1.87, 2.41, 3.3, 4.6, 5.9, 8.4], decay: 1.5, tilt: 0.7, hit: 1.2, hitHz: 700, push: 2.6, level: 0.6 },
  rail: { ratios: [1, 2.76, 5.4, 8.93], decay: 0.14, tilt: 0.7, hit: 0.5, hitHz: 5200, push: 1.2, level: 0.34 },
  tick: { ratios: [1, 2.7, 4.9], decay: 0.05, tilt: 0.8, hit: 0.6, hitHz: 6000, push: 1, level: 0.3 },
  chain: { ratios: [1, 1.71, 2.6, 3.9], decay: 0.09, tilt: 0.9, hit: 0.4, hitHz: 5200, push: 1, level: 0.24 },
  glass: { ratios: [1, 2.003, 2.76, 5.4, 8.93], decay: 1.7, tilt: 0.46, hit: 0.12, hitHz: 7000, push: 1, level: 0.34 },
  pipe: { ratios: [1, 2.98, 4.95, 7.1], decay: 0.5, tilt: 0.62, hit: 0.4, hitHz: 1800, push: 1.3, level: 0.4 },
  gong: { ratios: [1, 1.18, 1.62, 2.14, 2.71, 3.3, 4.4, 5.6], decay: 3.2, tilt: 0.84, hit: 0.2, hitHz: 900, push: 1.6, level: 0.5 },
};

export function strike(kind: MetalKind, note: number, seed: number): Float32Array {
  const p = PLATES[kind];
  const rng = new Rng(seed);
  const len = S(Math.min(6, p.decay * 5 + 0.05));
  const out = new Float32Array(len);
  const f0 = mtof(note);
  p.ratios.forEach((r, i) => {
    const f = f0 * r * (1 + (i ? rng.bi() * 0.006 : 0));
    if (f > 17000) return;
    const w = (TAU * f) / SR;
    const d = Math.exp(-1 / (SR * p.decay * (0.25 + 0.75 / (1 + i * 0.55)) * (0.85 + 0.3 * rng.uni())));
    const c1 = 2 * d * Math.cos(w);
    const c2 = -d * d;
    const amp = p.tilt ** i * (0.8 + 0.4 * rng.uni());
    let y1 = 0;
    let y2 = -Math.sin(w) * amp;
    for (let s = 0; s < len; s++) {
      const y = c1 * y1 + c2 * y2;
      y2 = y1;
      y1 = y;
      out[s] += y;
    }
  });
  const nf = new Svf(p.hitHz, 0.9);
  const body = new Svf(p.hitHz * 0.35, 1.2);
  for (let s = 0; s < len; s++) {
    const t = s / SR;
    const e = Math.exp(-t / (kind === 'door' ? 0.05 : 0.012));
    if (e > 1e-4) {
      const x = rng.bi() * e * p.hit;
      nf.run(x);
      body.run(x);
      out[s] += nf.bp * 1.4 + body.bp * 0.8;
    }
    out[s] = sat(out[s] * p.push * 0.5) * Math.min(1, s / 20) * Math.min(1, (len - s) / 600);
  }
  return out;
}

export function renderMetal(): Stereo {
  const out = buffer();
  const send = buffer();
  song.metals.forEach((m, i) => {
    const p = PLATES[m.kind];
    const at = S(m.t);
    const put = (b: Float32Array, t: number, g: number, pan: number): void => {
      mixAt(out, b, t, g * (1 - m.send * 0.55), pan);
      mixAt(send, b, t, g * m.send * 0.55, pan * 0.6);
    };
    const g = p.level * m.vel;
    if (m.kind === 'chain') {
      const rng = new Rng(i + 900);
      let t = 0;
      for (let k = 0; k < 9; k++) {
        put(strike('chain', m.note + rng.bi() * 5, i * 31 + k), at + S(t), g * (0.4 + 0.6 * rng.uni()), m.pan + rng.bi() * 0.3);
        t += 0.018 + rng.uni() * 0.045;
      }
    } else if (m.kind === 'door') {
      // Three plates: the leaf, the frame, and the shudder.
      put(strike('door', m.note, i * 7), at, g, 0);
      put(strike('door', m.note + 6.6, i * 7 + 1), at + S(0.012), g * 0.6, -0.4);
      put(strike('clank', m.note + 19, i * 7 + 2), at + S(0.031), g * 0.35, 0.5);
    } else {
      const b = strike(m.kind, m.note, i * 13 + 3);
      put(b, at, g, m.pan);
      if (m.kind === 'glass') put(b, at + 37, g * 0.7, -m.pan);
    }
  });
  rooms(send, out);
  return foldTail(out);
}
