import { song } from '../../score/song.ts';
import { clamp, lerp, mtof, sin1, smooth, type Stereo } from '../dsp.ts';
import { climb } from '../scale.ts';
import { foldTail, rooms } from './common.ts';
import { makeKit } from './kit.ts';

export function renderFx(): Stereo {
  const { out, send, air, tone, boom, rubble, chime, impact, missile, hit } = makeKit(7000);

  /**
   * The drop through ship after ship: a tone that always falls and never gets lower. Every nest
   * makes it fall faster, and the last stretch brakes onto the D that the reactor is humming.
   */
  const endlessFall = (from: number): void => {
    const nests = song.fx.filter((e) => e.kind === 'nest');
    const end = nests[nests.length - 1].t + nests[nests.length - 1].dur;
    const depth: number[] = [0];
    nests.slice(0, -1).forEach((e, i) => depth.push(depth[i] + e.dur * 0.9 * 1.5 ** i));
    const last = nests.length - 1;
    const total = Math.ceil(depth[last] + 1.6);
    const fell = (t: number): number => {
      let i = last;
      while (i > 0 && nests[i].t > t) i--;
      if (i < last) return depth[i] + (t - nests[i].t) * 0.9 * 1.5 ** i;
      return depth[last] + (total - depth[last]) * (1 - (1 - clamp((t - nests[last].t) / nests[last].dur, 0, 1)) ** 2.6);
    };
    const length = end - from + 0.5;
    for (let k = 0; k < 6; k++) {
      const oct = (t: number): number => (((k - fell(from + t)) % 6) + 6) % 6;
      const settle = (t: number): number => smooth(nests[last].t - from, end - from, t);
      tone(from, length, (t) => 36.7 * 2 ** oct(t), (t) => {
        const o = oct(t), s = settle(t);
        const wide = Math.sin((Math.PI * o) / 6) ** 2;
        const home = Math.exp(-((o - 2) ** 2) * 6);
        return 0.17 * (wide * (1 - s) + home * s * 0.4) * Math.min(1, t * 6) * (1 - smooth(end - from - 0.05, length, t));
      }, { fm: [2, 0.08], wet: 0.25, pan: (t) => 0.6 * (1 - settle(t)) * sin1(t * 0.8 + k / 6) });
    }
  };

  for (const e of song.fx) {
    if (e.direct) continue; // the weapons bus plays these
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
        // Our own ship powers up: the starter catches, the engines spool, the running lights come on.
        boom(t, 96, 44, 0.12, 0.6 * v, 0.3, 2);
        rubble(t, 0.08, 0.4 * v, 0.5);
        tone(t, d * 1.05, (_, u) => 73.4 * (0.3 + 0.7 * smooth(0, 0.8, u)), (_, u) => 0.34 * v * Math.min(1, u * 14) * (0.55 + 0.45 * u), { shape: 1, push: 3, lp: (_, u) => 180 + 1500 * u * u, wet: 0.2 });
        tone(t + 0.1, d, (_, u) => 146.8 * 2 ** (3 * smooth(0, 0.9, u)), (_, u) => 0.09 * v * Math.sin(Math.PI * Math.min(1, u * 0.75)), { fm: [2, 0.12], wet: 0.4 });
        air(t + 0.2, d - 0.2, (_, u) => 300 + 2100 * u * u, 0.9, (_, u) => 0.3 * v * u ** 1.6, { wet: 0.25 });
        [2, 4, 6, 7, 8, 10, 11, 12, 13, 14, 15].forEach((p, k) => {
          const side = (k % 2 ? 1 : -1) * Math.min(0.9, 0.25 + k * 0.07);
          air(t + (p * d) / 16, 0.03, () => 3600, 3, (x) => 0.4 * v * Math.exp(-x / 0.005), { pan: () => side, wet: 0.4 });
          chime(t + (p * d) / 16, climb(74, [0, 4, 7, 3, 4, 7, 8, 4, 7, 10, 11][k]), 0.15 * v, 0.07, 2, 1, side, 0, 0.45);
        });
        break;
      case 'dive':
        // Down through our own canopy.
        air(t, d, (_, u) => 420 * 13 ** (u ** 1.5), 1.2, (_, u) => 0.62 * v * u ** 1.8, { wet: 0.3, pan: (_, u) => 0.7 * (1 - u) * sin1(u * u * 5) });
        tone(t, d, (_, u) => 73.4 * 2 ** (2 * u ** 1.8), (_, u) => 0.3 * v * (0.3 + 0.7 * u), { shape: 1, push: 2.5, lp: (_, u) => 500 + 3800 * u * u, wet: 0.2 });
        for (let k = 0; k < 16; k++) if (k > 7 || k % 2 === 0) chime(t + (k * d) / 16, climb(62, k), (0.07 + 0.006 * k) * v, 0.05, 2, 1.2, k % 2 ? 0.5 : -0.5, 0, 0.35);
        break;
      case 'nest': {
        // Through the glass of the next screen. Each one is lower, darker and in a bigger room.
        const k = e.value - 1;
        // The last fall has to be over when the reactor starts to hum, so it rings less.
        const wet = d > 1 ? 0.3 : 0.3 + 0.1 * k;
        const note = climb(86, -k * 2);
        air(t, 0.2, (x) => (9000 - 1050 * k) * Math.exp(-x / 0.06) + 400, 1.1, (x) => 0.66 * v * Math.exp(-x / 0.032), { push: 1.6, wet });
        boom(t, 170 - 14 * k, 58 - 5 * k, 0.09 + 0.035 * k, (0.42 + 0.06 * k) * v, wet * 0.6, 2);
        hit(t, 'glass', note, 0.24 * v, -0.45, wet, 0.8);
        hit(t + 0.006, 'glass', climb(note, -4), 0.2 * v, 0.45, wet, 0.8);
        // The ship inside powers up too, smaller and quicker than the one around it.
        const beat = Math.min(0.09375, d / 6);
        [0, 4, 7, 11].forEach((up, j) => chime(t + beat * (j + 0.5), climb(note, up - 14), 0.11 * v * (1 - k * 0.07), 0.05, 2, 1.1, (j % 2 ? 0.7 : -0.7) * (1 - k * 0.12), 0, wet));
        if (e.value === 1) endlessFall(e.t);
        break;
      }
      case 'missile': missile(e); break;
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
