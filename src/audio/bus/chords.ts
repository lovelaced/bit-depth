import { song } from '../../score/song.ts';
import { BAR } from '../../timeline.ts';
import { Ducker, Rng, SR, Svf, blep, clamp, curve, mtof, sat, sin1, stereo, type Stereo } from '../dsp.ts';
import { reverb, REVERBS } from '../space.ts';
import { FULL, S, barS, buffer, duckHits, foldTail, rooms } from './common.ts';

const wrap = (p: number): number => (p >= 1 ? p - 1 : p);

/** Sum detuned saws for every note of one kind into a stereo bed, with per-note envelopes. */
function bed(kind: string, voices: number, detune: number, attack: number, release: number, wave: 0 | 1 = 0): Stereo {
  const b = stereo(FULL);
  song.chords.filter((c) => c.kind === kind).forEach((c, ci) => {
    const n0 = S(c.t);
    const len = Math.min(FULL - n0, S(c.dur + release * 5));
    const relA = Math.exp(-1 / (release * SR));
    const atk = 1 - Math.exp(-1 / (attack * SR));
    for (let v = 0; v < voices; v++) {
      const r = new Rng(ci * 97 + v * 13 + kind.length);
      const d = voices === 1 ? 0 : (v / (voices - 1)) * 2 - 1;
      const f = mtof(c.note + d * detune + r.bi() * 0.015);
      const pan = voices === 1 ? 0 : d * (v % 2 ? 1 : -1) * 0.9;
      // Low notes stay in the middle so the bottom of the chord is solid.
      const width = clamp((c.note - 43) / 14, 0, 1);
      const gl = Math.cos(((pan * width + 1) * Math.PI) / 4);
      const gr = Math.sin(((pan * width + 1) * Math.PI) / 4);
      let p = r.uni();
      const rate = 0.13 + 0.2 * r.uni();
      const ph0 = r.uni();
      let env = 0;
      const lv = (c.vel / Math.sqrt(voices)) * 0.5;
      const gate = S(c.dur);
      let dt = f / SR;
      for (let i = 0; i < len; i++) {
        if ((i & 63) === 0) dt = (f * (1 + 0.0016 * sin1((i / SR) * rate + ph0))) / SR;
        p = wrap(p + dt);
        env = i < gate ? env + (1 - env) * atk : env * relA;
        let x = 2 * p - 1 - blep(p, dt);
        if (wave) { const q = wrap(p + 0.5); x = 0.5 * x + 0.5 * ((p < 0.5 ? 1 : -1) + blep(p, dt) - blep(q, dt)); }
        x *= env * lv;
        b.L[n0 + i] += x * gl;
        b.R[n0 + i] += x * gr;
      }
    }
  });
  return b;
}

export function renderChords(): Stereo {
  const out = buffer();
  const send = buffer();

  // Choir: saws sung through three vowels, breathing between them.
  const choir = bed('choir', 5, 0.16, 0.09, 0.16);
  const F = [0, 1, 2, 3].flatMap(() => [new Svf(500, 6), new Svf(500, 6)]);
  const HZ = [[380, 820, 2500, 3400], [640, 1120, 2650, 3500]];
  for (let i = barS(60); i < barS(140); i++) {
    const l = choir.L[i];
    const r = choir.R[i];
    if ((i & 63) === 0) {
      const v = 0.5 + 0.5 * sin1((i / SR) * 0.21);
      for (let k = 0; k < 4; k++) {
        const hz = HZ[0][k] + (HZ[1][k] - HZ[0][k]) * v;
        F[k * 2].set(hz * 0.985, 5 + k); F[k * 2 + 1].set(hz * 1.015, 5 + k);
      }
    }
    let x = l * 0.16;
    let y = r * 0.16;
    for (let k = 0; k < 4; k++) {
      F[k * 2].run(l); F[k * 2 + 1].run(r);
      const g = [1, 0.8, 0.5, 0.34][k];
      x += F[k * 2].bp * g; y += F[k * 2 + 1].bp * g;
    }
    x *= 0.2; y *= 0.2;
    out.L[i] += x; out.R[i] += y;
    send.L[i] += x * 0.8; send.R[i] += y * 0.8;
  }

  // Ice: thin, high, and slightly out of tune with itself.
  const ice = bed('ice', 4, 0.09, 0.4, 0.5);
  const h1 = new Svf(2400, 1.6), h2 = new Svf(2500, 1.6);
  for (let i = barS(82); i < barS(90); i++) {
    h1.run(ice.L[i]); h2.run(ice.R[i]);
    out.L[i] += h1.hp * 0.3; out.R[i] += h2.hp * 0.3;
    send.L[i] += h1.hp * 0.45; send.R[i] += h2.hp * 0.45;
  }

  // Grid: our own ship in wireframe. Pulse waves redrawn on every sixteenth, opening as it powers up.
  const grid = bed('grid', 3, 0.07, 0.02, 0.12, 1);
  const w1 = new Svf(400, 1.4), w2 = new Svf(420, 1.4);
  for (let i = barS(92); i < barS(94.5); i++) {
    const bar = i / (BAR * SR);
    if ((i & 31) === 0) { const hz = curve([[92, 320], [92.9, 1500], [93.6, 4200], [94, 6000], [94.2, 900]], bar); w1.set(hz, 1.5); w2.set(hz * 1.05, 1.5); }
    const step = bar * 16;
    const scan = 0.42 + 0.58 * Math.exp(-(step - Math.floor(step)) * 2.6);
    const l = w1.run(grid.L[i]) * scan * 0.34, r = w2.run(grid.R[i]) * scan * 0.34;
    out.L[i] += l; out.R[i] += r;
    send.L[i] += l * 0.35; send.R[i] += r * 0.35;
  }

  // Stabs: minor sevenths with a snapping filter, the oldest trick in the warehouse.
  const stab = bed('stab', 3, 0.1, 0.0015, 0.018, 1);
  const s1 = new Svf(2000, 1.8), s2 = new Svf(2000, 1.8);
  let env = 0;
  let k = -1;
  const st = song.chords.filter((c) => c.kind === 'stab');
  const starts = [...new Set(st.map((c) => S(c.t)))];
  for (let i = barS(152); i < barS(166); i++) {
    while (k + 1 < starts.length && starts[k + 1] <= i) { k++; env = 1; }
    env *= 0.99985;
    if ((i & 15) === 0) { const hz = 700 + 6200 * env * env; s1.set(hz, 1.7); s2.set(hz * 1.04, 1.7); }
    const l = sat(s1.run(stab.L[i]) * 2.4) * 0.42;
    const r = sat(s2.run(stab.R[i]) * 2.4) * 0.42;
    out.L[i] += l; out.R[i] += r;
    send.L[i] += l * 0.3; send.R[i] += r * 0.3;
  }

  // The exit pad. Seven saws a note, filter wide open on the downbeat and then slowly closing like dusk.
  const pad = bed('pad', 7, 0.13, 0.012, 0.55);
  const a1 = new Svf(9000, 0.6), a2 = new Svf(9000, 0.6), b1 = new Svf(9000, 0.6), b2 = new Svf(9000, 0.6);
  const padSend = buffer();
  const air1 = new Svf(5200, 0.7), air2 = new Svf(5400, 0.7);
  const from = barS(176);
  let glow = 0;
  for (let i = from; i < FULL; i++) {
    if ((i & 63) === 0) {
      const bar = i / (BAR * SR);
      const hz = curve([[176, 18000], [177, 14000], [179, 9500], [183, 6500], [184, 4600], [187, 2200], [190, 900], [192, 420]], bar) * (1 + 0.12 * sin1(bar * 0.31));
      a1.set(hz, 0.55); a2.set(hz, 0.55); b1.set(hz * 1.4, 0.7); b2.set(hz * 1.4, 0.7);
    }
    // Sunlight: the very top of the saws, let through on its own and shimmering slowly from side to side.
    air1.run(pad.L[i]); air2.run(pad.R[i]);
    if ((i & 63) === 0) glow = curve([[176, 1.5], [178, 1.15], [184, 0.7], [188, 0.12], [190, 0]], i / (BAR * SR));
    const sh = 0.5 * sin1((i / SR) * 0.23);
    const l = b1.run(a1.run(pad.L[i])) * 0.62 + air1.hp * glow * (1 + sh);
    const r = b2.run(a2.run(pad.R[i])) * 0.62 + air2.hp * glow * (1 - sh);
    out.L[i] += l; out.R[i] += r;
    padSend.L[i] = l * 0.42; padSend.R[i] = r * 0.42;
  }
  reverb(padSend, out, REVERBS.sky, from, FULL);
  const duck = new Ducker(duckHits, 0.45, 0.08);
  for (let i = 0; i < barS(174); i++) {
    const g = duck.at(i);
    out.L[i] *= g; out.R[i] *= g;
  }
  rooms(send, out);
  return foldTail(out);
}
