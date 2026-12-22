import type { FxEv } from '../../score/parts.ts';
import { song } from '../../score/song.ts';
import { Rng, SR, Svf, clamp, lerp, mtof, sat, sin1, smooth, type Stereo } from '../dsp.ts';
import { FULL, S, buffer, foldTail, rooms } from './common.ts';

export function renderFx(): Stereo {
  const out = buffer();
  const send = buffer();
  let seed = 7000;

  const put = (n: number, l: number, r: number, wet: number): void => {
    if (n < 0 || n >= FULL) return;
    out.L[n] += l; out.R[n] += r;
    send.L[n] += l * wet; send.R[n] += r * wet;
  };
  type Fn = (t: number, u: number) => number;
  /** Filtered noise with moving pitch, level and position. */
  const air = (t0: number, dur: number, hz: Fn, q: number, amp: Fn, o: { pan?: Fn; wet?: number; push?: number; hp?: boolean } = {}): void => {
    const n0 = S(t0), len = S(dur);
    const r1 = new Rng(seed++), r2 = new Rng(seed++);
    const a = new Svf(1000, q), b = new Svf(1000, q);
    let g = 0, p = 0;
    for (let i = 0; i < len; i++) {
      const t = i / SR, u = i / len;
      if ((i & 15) === 0) { const f = clamp(hz(t, u), 20, 20000); a.set(f, q); b.set(f * 1.03, q); g = amp(t, u); p = o.pan ? o.pan(t, u) : 0; }
      a.run(r1.bi()); b.run(r2.bi());
      let l = o.hp ? a.hp : a.bp, r = o.hp ? b.hp : b.bp;
      if (o.push) { l = sat(l * o.push); r = sat(r * o.push); }
      const e = g * Math.min(1, i / 48, (len - i) / 96);
      put(n0 + i, l * e * (1 - p), r * e * (1 + p), o.wet ?? 0.2);
    }
  };
  /** An oscillator with moving pitch. shape: 0 sine, 1 saw, 2 square. */
  const tone = (t0: number, dur: number, hz: Fn, amp: Fn, o: { shape?: 0 | 1 | 2; pan?: Fn; wet?: number; push?: number; lp?: Fn; fm?: readonly [number, number] } = {}): void => {
    const n0 = S(t0), len = S(dur);
    let p = 0, m = 0, g = 0, pn = 0, f = 0;
    const lp = new Svf(1000, 1.2);
    for (let i = 0; i < len; i++) {
      const t = i / SR, u = i / len;
      if ((i & 7) === 0) { f = hz(t, u); g = amp(t, u); pn = o.pan ? o.pan(t, u) : 0; if (o.lp) lp.set(clamp(o.lp(t, u), 30, 18000), 1.2); }
      p += f / SR;
      let x: number;
      if (o.fm) { m += (f * o.fm[0]) / SR; x = sin1(p + 8 + o.fm[1] * sin1(m)); }
      else if (o.shape === 1) x = 2 * (p - Math.floor(p)) - 1;
      else if (o.shape === 2) x = p - Math.floor(p) < 0.5 ? 1 : -1;
      else x = sin1(p);
      if (o.push) x = sat(x * o.push);
      if (o.lp) x = lp.run(x);
      const e = g * Math.min(1, i / 32, (len - i) / 128);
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

  for (const e of song.fx) {
    const { t, dur: d, vel: v } = e;
    const pan = (): number => e.pan;
    switch (e.kind) {
      case 'drill':
        tone(t, d, (x) => mtof(e.value) * (1 + 0.05 * Math.exp(-x / 0.02)), (x) => 0.2 * v * Math.min(1, x / 0.006), { shape: 1, push: 4, lp: (x) => 500 + 1700 * Math.exp(-x / 0.07) + 300 * sin1(x * 31), pan, wet: 0.3 });
        air(t, d, () => 2900, 3, (x) => 0.13 * v * (0.5 + 0.5 * sin1(x * 47)), { pan, wet: 0.4 });
        break;
      case 'servo':
        tone(t, d, (_, u) => 95 + 210 * smooth(0, 0.25, u) - 90 * smooth(0.8, 1, u), (_, u) => 0.12 * v * Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 0.4, { shape: 1, lp: () => 1500, fm: undefined, wet: 0.5, pan });
        air(t, d * 0.8, (_, u) => 6500 - 3000 * u, 0.8, (x) => 0.34 * v * Math.exp(-x / 0.16), { wet: 0.5, pan });
        break;
      case 'doorstop':
        boom(t, 120, 52, 0.07, 0.5 * v, 0.5); rubble(t, 0.12, 0.25 * v, 0.5);
        break;
      case 'key': {
        // A quick step up into the note, a sparkle an octave above, and a small latch click.
        const nn = e.note!;
        air(t, 0.03, () => 5200, 2, (x) => 0.3 * v * Math.exp(-x / 0.004), { wet: 0.2 });
        chime(t, nn - 12, 0.24 * v, 0.05, 2, 1.6, -0.2, 0, 0.35);
        chime(t + 0.0469, nn, 0.3 * v, 0.17, 3, 1.3, 0.15, 0, 0.45);
        chime(t + 0.1406, nn + 12, 0.1 * v, 0.24, 2, 0.8, -0.35, 0, 0.6);
        break;
      }
      case 'energy': {
        // Three rungs up a ladder: root, fifth, octave. The first rung lands exactly on the marker.
        const nn = e.note!, w = e.warp ?? 0;
        [0, 7, 12].forEach((o, k) => chime(t + k * 0.0469, nn + o * (1 - w * 0.12), (0.26 - k * 0.03) * v, 0.07 + k * 0.05, 1, 1.9, e.pan + (k - 1) * 0.3, w * (k === 2 ? 1 : 0.2), 0.35));
        break;
      }
      case 'shield': {
        // Rounder and lower: a fifth that blooms open.
        const nn = e.note!, w = e.warp ?? 0;
        chime(t, nn, 0.34 * v, 0.2, 2, 0.7, e.pan - 0.4, w, 0.5);
        chime(t + 0.012, nn + 7, 0.26 * v, 0.24, 2, 0.6, e.pan + 0.4, w * 0.8, 0.5);
        air(t, 0.3, (_, u) => 900 + 2600 * u, 2.5, (_, u) => 0.12 * v * Math.sin(Math.PI * u), { wet: 0.5 });
        break;
      }
      case 'ammo': {
        // Two rounds dropping into a rack.
        const nn = e.note!, w = e.warp ?? 0;
        for (const k of [0, 1]) {
          air(t + k * 0.09375, 0.05, () => 2300 + k * 900, 3, (x) => 0.6 * v * Math.exp(-x / 0.007), { wet: 0.3, pan });
          chime(t + k * 0.09375, nn + k * 5, 0.27 * v, 0.055 + k * 0.05, 3.52, 1.5, e.pan + (k ? 0.25 : -0.25), k ? w : w * 0.2, 0.35);
        }
        break;
      }
      case 'lock':
        air(t, 0.03, () => 3300, 3, (x) => 0.55 * v * Math.exp(-x / 0.005), { wet: 0.4, pan });
        tone(t, 0.085, () => mtof(e.note!), () => 0.2 * v, { shape: 2, lp: () => 3400, wet: 0.45, pan });
        tone(t, 0.085, () => mtof(e.note! - 12) * 1.003, () => 0.14 * v, { shape: 2, lp: () => 1800, wet: 0.45, pan });
        break;
      case 'hydraulic':
        // Bolts let go, pressure dumps on both sides, and something very heavy starts to travel.
        boom(t, 96, 31, 0.24, 0.62 * v, 0.4, 2.2);
        for (const side of [-0.75, 0.75]) air(t + 0.03, d * 0.8, (_, u) => 7200 - 4600 * u ** 0.5, 0.8, (x) => 0.42 * v * Math.exp(-x / 0.3), { wet: 0.5, pan: () => side });
        tone(t + 0.02, 0.76, (_, u) => 58 + 26 * smooth(0, 0.3, u), (_, u) => 0.26 * v * Math.sin(Math.PI * Math.min(1, u * 1.01)) ** 0.5, { shape: 1, push: 4, lp: (x) => 420 + 160 * sin1(x * 17), wet: 0.4 });
        break;
      case 'doorslam':
        boom(t, 150, 34, 0.2, 0.8 * v, 0.55, 2.6); rubble(t, 0.3, 0.42 * v, 0.6);
        air(t, 0.5, (x) => 1500 * Math.exp(-x / 0.2) + 200, 0.8, (x) => 0.6 * v * Math.exp(-x / 0.09), { push: 2, wet: 0.6 });
        break;
      case 'suck':
        air(t, d, (_, u) => 300 * 24 ** u, 1.1, (_, u) => 0.75 * v * u ** 2.6, { wet: 0.1, pan: (_, u) => 0.7 * (1 - u) * sin1(u * 3) });
        break;
      case 'breath':
        // In, held, and out again. Slightly too wet to be a machine.
        air(t, d * 0.45, (_, u) => 420 + 900 * u, 2.2, (_, u) => 0.42 * v * Math.sin(Math.PI * u) ** 1.4, { wet: 0.7, pan: () => -0.25 });
        air(t + d * 0.55, d * 0.45, (_, u) => 980 - 640 * u, 2.4, (_, u) => 0.5 * v * Math.sin(Math.PI * u ** 0.7) ** 1.2, { wet: 0.8, pan: () => 0.2 });
        break;
      case 'powerdown':
        tone(t, d, (_, u) => 196 * (1 - u) ** 2.2 + 18, (_, u) => 0.42 * v * (1 - u) ** 0.7, { shape: 1, push: 2, lp: (_, u) => 2600 * (1 - u) ** 2 + 80, wet: 0.5 });
        break;
      case 'relay':
        rubble(t, 0.05, 0.7 * v, 0.7); boom(t, 210, 70, 0.04, 0.6 * v, 0.6);
        break;
      case 'tube':
        air(t, 0.05, () => 4200, 5, (x) => 0.5 * v * Math.exp(-x / 0.014), { wet: 0.7, pan });
        tone(t, 0.07, () => 146.8, () => 0.16 * v, { shape: 2, lp: () => 3800, wet: 0.5, pan });
        break;
      case 'relight':
        tone(t, d, (_, u) => 73.4 * (1 + u * 0.06), (_, u) => 0.24 * v * u, { shape: 1, push: 3, lp: (_, u) => 300 + 4200 * u * u, wet: 0.3 });
        break;
      case 'riser':
        air(t, d, (_, u) => 500 * 2 ** (u * 4), 1.6, (_, u) => 0.4 * v * u * u, { wet: 0.2, pan: (_, u) => 0.5 * sin1(u * 6) });
        tone(t, d, (_, u) => 146.8 * 2 ** (u * u * 2), (_, u) => 0.14 * v * u * u, { shape: 1, push: 2, lp: (_, u) => 600 + 6000 * u, wet: 0.3 });
        break;
      case 'blink':
        air(t, 0.12, (_, u) => 1500 - 900 * u, 3.5, (_, u) => 0.4 * v * Math.sin(Math.PI * u), { wet: 0.5, pan });
        tone(t + 0.02, 0.09, (_, u) => 240 - 120 * u, (_, u) => 0.26 * v * (1 - u), { fm: [1.41, 0.7], wet: 0.4, pan });
        break;
      case 'dissolve':
        air(t, d, (_, u) => 7000 * 0.06 ** u, 1.5, (_, u) => 0.26 * v * Math.sin(Math.PI * u), { wet: 0.8, pan: (_, u) => 0.8 * sin1(u * 2) });
        break;
      case 'swap':
        air(t, 0.3, (_, u) => (e.value > 0.5 ? 6000 * 0.08 ** u : 480 * 12 ** u), 1.2, (_, u) => 0.42 * v * (1 - u) ** 1.5, { wet: 0.6 });
        break;
      case 'twist':
        // An endless rising tone for the 540-degree corridor: six octaves, each fading in as another leaves.
        for (let k = 0; k < 6; k++) {
          const ph = (u: number): number => (k + u * 3) % 6;
          tone(t, d, (_, u) => 36.7 * 2 ** ph(u), (_, u) => 0.1 * v * Math.sin((Math.PI * ph(u)) / 6) ** 2 * Math.min(1, u * 8, (1 - u) * 8), { wet: 0.4, pan: (_, u) => 0.7 * sin1(u * 1.5 + k / 6) });
        }
        break;
      case 'bubble':
        tone(t, 0.14, (x) => e.value * (1 + 7 * x), (x) => 0.3 * v * Math.min(1, x / 0.004) * Math.exp(-x / 0.035), { wet: 0.5, pan });
        break;
      case 'eyes':
        boom(t, 90, 29, 0.6, 0.8 * v, 0.4, 2);
        air(t, 1.6, (x) => 9000 * Math.exp(-x / 0.3) + 200, 0.8, (x) => 0.5 * v * Math.exp(-x / 0.35), { wet: 0.6 });
        break;
      case 'dive':
        air(t, d, (_, u) => 5600 * 0.02 ** u, 1.3, (_, u) => 0.7 * v * Math.sin(Math.PI * u ** 1.4) * (1 - 0.3 * sin1(u * 40)), { wet: 0.5, pan: (_, u) => 0.8 * (1 - u) * sin1(u * u * 14) });
        tone(t, d, (_, u) => 293.7 * 0.125 ** u, (_, u) => 0.3 * v * Math.sin(Math.PI * u), { shape: 1, push: 2, lp: (_, u) => 2400 * (1 - u) + 120, wet: 0.5 });
        break;
      case 'missile': {
        // Launch, then the distance eats it.
        const near = e.value;
        boom(t, 190, 60, 0.06, 0.5 * v * (0.4 + near), 0.2);
        air(t, d, (_, u) => lerp(3800, near ? 900 : 1300, u ** 0.5), 1.1, (_, u) => v * (near ? 0.75 : 0.42) * Math.min(1, u * 40) * (1 - u) ** (near ? 1.2 : 2.2), { push: 1.5, wet: 0.35, pan: (_, u) => e.pan * (1 - 2 * u) });
        tone(t, d, (_, u) => lerp(660, 392, u), (_, u) => 0.07 * v * (1 - u) ** 1.4, { shape: 1, lp: () => 1900, wet: 0.5, pan: (_, u) => e.pan * (1 - 2 * u) });
        break;
      }
      case 'crackhit':
        // One dry blow and a glass split. Bar 103.25 onward is digital silence.
        boom(t, 260, 36, 0.09, 1.0 * v, 0, 3);
        air(t, 0.2, (x) => 7200 * Math.exp(-x / 0.05) + 500, 0.8, (x) => 1.2 * v * Math.exp(-x / 0.045), { push: 3, wet: 0 });
        for (const [f, k] of [[2217, 0.03], [3489, 0.05], [5274, 0.074]]) tone(t + k, 0.2, () => f, (x) => 0.3 * v * Math.exp(-x / 0.03), { wet: 0 });
        break;
      case 'burst':
        impact(e, 1.15); rubble(t + 0.1, 1.2, 0.5 * v);
        break;
      case 'stretch':
        for (let k = 0; k < 6; k++) {
          const ph = (u: number): number => (((k - u * 2.5) % 6) + 6) % 6;
          tone(t, d, (_, u) => 36.7 * 2 ** ph(u), (_, u) => 0.12 * v * Math.sin((Math.PI * ph(u)) / 6) ** 2 * Math.min(1, u * 6, (1 - u) * 6), { shape: 0, wet: 0.4, pan: (_, u) => 0.8 * sin1(u + k / 6) });
        }
        break;
      case 'storm':
        air(t, d, (_, u) => 700 + 5200 * Math.sin(Math.PI * u) ** 1.4, 0.9, (_, u) => 0.62 * v * Math.sin(Math.PI * u ** 0.6), { push: 1.6, wet: 0.35, pan: (_, u) => e.pan * 1.6 * (1 - 2 * u) });
        air(t, d, (_, u) => 300 + 260 * u, 5, (_, u) => 0.45 * v * Math.sin(Math.PI * u) ** 2, { wet: 0.5, pan: (_, u) => e.pan * (1 - 2 * u) });
        break;
      case 'impact': impact(e, 0.5 + 0.5 * v); break;
      case 'blast': impact(e, 1.3); boom(t, 80, 27, 0.7, 0.8 * v, 0.2, 2.5); rubble(t, 2, 0.8 * v, 0.4); break;
      case 'finalhit':
        impact({ ...e, vel: 1 }, 1.4);
        boom(t, 110, 24, 0.8, 0.9 * v, 0.4, 3);
        for (const f of [293.7, 311.1, 440, 392]) tone(t, 1.9, (_, u) => f * (1 - 0.12 * u * u), (x) => 0.13 * v * Math.exp(-x / 0.6), { fm: [2.76, 0.5], wet: 0.8 });
        break;
      case 'drain':
        // Color leaving: everything it was falls away, at a speed you can follow.
        for (const [f, p] of [[1174.7, -0.7], [880, 0.6], [622.3, -0.3], [440, 0.3], [293.7, 0]] as const) {
          tone(t, d, (_, u) => f * 0.09 ** (u ** 1.3), (_, u) => 0.105 * v * (1 - u) ** 0.8 * Math.min(1, u * 14), { shape: 1, lp: (_, u) => 3600 * (1 - u) ** 1.5 + 120, wet: 0.5, pan: (_, u) => p * (1 - u) });
        }
        break;
      case 'alarm':
        tone(t, d, (x) => (Math.floor(x / 0.1875) % 2 ? 622.3 : 587.3), (x) => 0.13 * v * (x % 0.1875 < 0.15 ? 1 : 0.15), { shape: 2, lp: () => 2300, wet: 0.5, pan: (x) => (Math.floor(x / 0.375) % 2 ? 0.5 : -0.5) });
        break;
      case 'shock':
        boom(t, 120, 30, 0.22, 0.6 * v, 0.2, 2);
        air(t, d, (_, u) => 240 * 30 ** Math.sin(Math.PI * u ** 0.55), 1.4, (_, u) => 0.52 * v * Math.sin(Math.PI * u ** 0.45), { wet: 0.25, push: 1.4, pan: (_, u) => lerp(-0.8, 0.8, u) });
        break;
      case 'fold':
        for (let k = 0; k < 4 * e.value; k++) rubble(t + (d * k) / (4 * e.value), 0.05, 0.4 * v, 0.2);
        tone(t, d, (_, u) => 55 * 2 ** (Math.abs(2 * u - 1) * 1.6), (_, u) => 0.22 * v * Math.sin(Math.PI * u), { shape: 1, push: 5, lp: () => 1100, wet: 0.2 });
        break;
      case 'approach':
        air(t, d, (_, u) => 400 * 9 ** u, 1.2, (_, u) => 0.6 * v * u ** 3, { pan: (_, u) => 0.4 * sin1(u * 2) });
        break;
      case 'gate':
        // We fly through the numeral: a slam, then a bright scrape pulled past both ears.
        boom(t, 210, 41, 0.17, 0.62 * v, 0.2, 2.5);
        air(t, d * 0.7, (_, u) => 6800 * 0.1 ** u, 0.9, (_, u) => 0.62 * v * (1 - u) ** 2.4, { push: 1.8, wet: 0.3, pan: (_, u) => 0.9 * Math.sin(u * 5) });
        tone(t, 0.3, (x) => 1174.7 * Math.exp(-x / 0.09) + 90, (x) => 0.24 * v * Math.exp(-x / 0.1), { shape: 2, lp: () => 5200, wet: 0.3 });
        break;
      case 'pipe':
        air(t, d, (x) => 7800 * Math.exp(-x / 0.3) + 900, 1, (x) => 0.55 * v * Math.exp(-x / 0.18), { pan, wet: 0.35 });
        rubble(t, 0.35, 0.6 * v, 0.35);
        tone(t, 0.4, (x) => 1568 * (1 - 0.5 * x), (x) => 0.13 * v * Math.exp(-x / 0.09), { fm: [2.76, 1.2], pan, wet: 0.5 });
        break;
      case 'sunrise':
        // No drum on this downbeat. Air, and the floor of the world arriving.
        boom(t, 58, 36.7, 1.5, 0.62 * v, 0.2, 1.3);
        air(t, 3.4, (x) => 2600 + 9000 * Math.exp(-x / 0.5), 0.6, (x) => 0.42 * v * (1 - Math.exp(-x / 0.004)) * Math.exp(-x / 0.85), { hp: true, wet: 0.7 });
        air(t + 0.2, d, (_, u) => 500 + 900 * Math.sin(Math.PI * u), 0.8, (_, u) => 0.12 * v * Math.sin(Math.PI * u), { wet: 0.6, pan: (_, u) => 0.8 * sin1(u * 1.5) });
        break;
      default: throw new Error(`No sound for effect "${e.kind}"`);
    }
  }
  rooms(send, out);
  return foldTail(out);
}
