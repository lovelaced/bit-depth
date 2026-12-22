// The sound-effects toolkit: moving noise, moving tones, booms, rubble, bells and struck metal.
import type { FxEv, MetalKind } from '../../score/parts.ts';
import { Rng, SR, Svf, clamp, lerp, mtof, sat, sin1, stereo } from '../dsp.ts';
import { FULL, S } from './common.ts';
import { strike } from './metal.ts';

export type Fn = (t: number, u: number) => number;

/** Writes into a buffer that starts at sample `origin`. Every noise source takes the next seed. */
export function makeKit(firstSeed: number, origin = 0, len = FULL) {
  const out = stereo(len);
  const send = stereo(len);
  let seed = firstSeed;

  const put = (at: number, l: number, r: number, wet: number): void => {
    const n = at - origin;
    if (n < 0 || n >= len) return;
    out.L[n] += l; out.R[n] += r;
    send.L[n] += l * wet; send.R[n] += r * wet;
  };
  /** Filtered noise with moving pitch, level and position. */
  const air = (t0: number, dur: number, hz: Fn, q: number, amp: Fn, o: { pan?: Fn; wet?: number; push?: number; hp?: boolean } = {}): void => {
    const n0 = S(t0), size = S(dur);
    const r1 = new Rng(seed++), r2 = new Rng(seed++);
    const a = new Svf(1000, q), b = new Svf(1000, q);
    let g = 0, p = 0;
    for (let i = 0; i < size; i++) {
      const t = i / SR, u = i / size;
      if ((i & 15) === 0) { const f = clamp(hz(t, u), 20, 20000); a.set(f, q); b.set(f * 1.03, q); g = amp(t, u); p = o.pan ? o.pan(t, u) : 0; }
      a.run(r1.bi()); b.run(r2.bi());
      let l = o.hp ? a.hp : a.bp, r = o.hp ? b.hp : b.bp;
      if (o.push) { l = sat(l * o.push); r = sat(r * o.push); }
      const e = g * Math.min(1, i / 48, (size - i) / 96);
      put(n0 + i, l * e * (1 - p), r * e * (1 + p), o.wet ?? 0.2);
    }
  };
  /** An oscillator with moving pitch. shape: 0 sine, 1 saw, 2 square. */
  const tone = (t0: number, dur: number, hz: Fn, amp: Fn, o: { shape?: 0 | 1 | 2; pan?: Fn; wet?: number; push?: number; lp?: Fn; fm?: readonly [number, number] } = {}): void => {
    const n0 = S(t0), size = S(dur);
    let p = 0, m = 0, g = 0, pn = 0, f = 0;
    const lp = new Svf(1000, 1.2);
    for (let i = 0; i < size; i++) {
      const t = i / SR, u = i / size;
      if ((i & 7) === 0) { f = hz(t, u); g = amp(t, u); pn = o.pan ? o.pan(t, u) : 0; if (o.lp) lp.set(clamp(o.lp(t, u), 30, 18000), 1.2); }
      p += f / SR;
      let x: number;
      if (o.fm) { m += (f * o.fm[0]) / SR; x = sin1(p + 8 + o.fm[1] * sin1(m)); }
      else if (o.shape === 1) x = 2 * (p - Math.floor(p)) - 1;
      else if (o.shape === 2) x = p - Math.floor(p) < 0.5 ? 1 : -1;
      else x = sin1(p);
      if (o.push) x = sat(x * o.push);
      if (o.lp) x = lp.run(x);
      const e = g * Math.min(1, i / 32, (size - i) / 128);
      put(n0 + i, x * e * (1 - pn), x * e * (1 + pn), o.wet ?? 0.2);
    }
  };
  const boom = (t0: number, f0: number, f1: number, decay: number, level: number, wet = 0.1, push = 1.6): void =>
    tone(t0, decay * 6, (t) => f1 + (f0 - f1) * Math.exp(-t / 0.05), (t) => level * Math.exp(-t / decay), { push, wet });
  /** Broken masonry and metal: a burst that crumbles into grains. */
  const rubble = (t0: number, dur: number, level: number, wet = 0.2): void => {
    const r = new Rng(seed++);
    for (let k = 0; k < dur * 46; k++) {
      const u = r.uni() ** 1.8;
      const f = 300 * 2 ** (r.uni() * 4.2);
      const d = 0.006 + 0.03 * r.uni();
      const pan = r.bi() * 0.9;
      air(t0 + 0.01 + u * dur, d * 5, () => f, 2.4, (t) => level * (1 - u) * Math.exp(-t / d), { pan: () => pan, wet });
    }
  };
  /**
   * One struck note of the pickup family: a clean two-operator bell with a hard little front.
   * Warp bends it flat as it rings, sours the overtones, and makes the front repeat like a stuck record.
   */
  const chime = (t0: number, note: number, level: number, ring: number, ratio: number, bite: number, pan: number, warp: number, wet: number): void => {
    const repeats = Math.floor(warp * 4.2);
    const slice = 0.046875; // half a sixteenth
    for (let k = 0; k <= repeats; k++) {
      const last = k === repeats;
      const f = mtof(note - k * warp * 0.9);
      const len = last ? ring * 5 : slice * 0.86;
      const bend = (t: number): number => 2 ** ((-warp * (last ? 7 * Math.min(1, t / 0.4) ** 1.4 : 1.2 * (t / slice)) + warp * 0.5 * sin1(t * 9)) / 12);
      const side = (): number => clamp(pan * (k % 2 ? -1 : 1), -0.9, 0.9);
      const g = level * (last ? 1 : 0.72);
      tone(t0 + k * slice, len, (t) => f * bend(t), (t) => g * Math.exp(-t / ring), { fm: [ratio + warp * 0.41, bite * 0.16], pan: side, wet });
      tone(t0 + k * slice, Math.min(len, 0.16), (t) => f * 2 * bend(t), (t) => g * 0.45 * Math.exp(-t / 0.03), { pan: side, wet });
      tone(t0 + k * slice, Math.min(len, 0.05), (t) => f * 5.02 * bend(t), (t) => g * 0.3 * Math.exp(-t / 0.008), { pan: side, wet });
    }
  };
  const impact = (e: FxEv, size: number): void => {
    const v = e.vel * size;
    boom(e.t, 170, 34, 0.16 + 0.22 * size, 0.75 * v, 0.12, 2.4);
    air(e.t, 0.5 + 0.4 * size, (t) => 5200 * Math.exp(-t / 0.12) + 260, 0.7, (t) => 1.1 * v * Math.exp(-t / (0.07 + 0.09 * size)), { push: 2.2, wet: 0.3 });
    rubble(e.t, 0.5 + 0.5 * size, 0.7 * v);
  };
  /** Launch, then the distance eats it. value 1 = close, 0 = far. */
  const missile = (e: FxEv): void => {
    const { t, dur: d, vel: v, value: near } = e;
    boom(t, 190, 60, 0.06, 0.5 * v * (0.4 + near), 0.2);
    air(t, d, (_, u) => lerp(3800, near ? 900 : 1300, u ** 0.5), 1.1, (_, u) => v * (near ? 0.75 : 0.42) * Math.min(1, u * 40) * (1 - u) ** (near ? 1.2 : 2.2), { push: 1.5, wet: 0.35, pan: (_, u) => e.pan * (1 - 2 * u) });
    tone(t, d, (_, u) => lerp(660, 392, u), (_, u) => 0.07 * v * (1 - u) ** 1.4, { shape: 1, lp: () => 1900, wet: 0.5, pan: (_, u) => e.pan * (1 - 2 * u) });
  };
  /** A struck piece of metal from the metal bus, placed anywhere. It can be choked after `hold` seconds. */
  const hit = (t0: number, kind: MetalKind, note: number, level: number, pan = 0, wet = 0.2, hold = 9): void => {
    const b = strike(kind, note, seed++);
    const n0 = S(t0);
    const size = Math.min(b.length, S(hold));
    for (let i = 0; i < size; i++) {
      const g = level * (size < b.length ? (1 - i / size) ** 1.5 : 1);
      put(n0 + i, b[i] * g * (1 - pan), b[i] * g * (1 + pan), wet);
    }
  };
  return { out, send, put, air, tone, boom, rubble, chime, impact, missile, hit, nextSeed: (): number => seed++ };
}
