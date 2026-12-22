import type { NoteEv } from '../../score/parts.ts';
import { song } from '../../score/song.ts';
import { BAR } from '../../timeline.ts';
import { Ducker, OnePole, Rng, SR, Svf, blep, lerp, mtof, sat, sin1, smooth, type Stereo } from '../dsp.ts';
import { delay } from '../space.ts';
import { FULL, S, barS, buffer, duckHits, foldTail, rooms } from './common.ts';

const saw = (p: number, dt: number): number => 2 * p - 1 - blep(p, dt);
const wrap = (p: number): number => (p >= 1 ? p - 1 : p);

type Sink = (n: number, l: number, r: number) => void;

/**
 * The warship's horn, with its engines behind it. Three steel reeds a fifth and an octave apart,
 * blown open by pressure, inside a hull that rings at fixed pitches. e.value is the throttle.
 */
function warhorn(e: NoteEv, seed: number, put: Sink): void {
  const n0 = S(e.t);
  const len = S(e.dur + 0.4);
  const r = new Rng(seed);
  // Over an A the fifth would be one of the two notes saved for the exit, so it takes the tritone.
  const fifth = (note: number): number => (note % 12 === 9 ? 6 : 7);
  const reeds = [0, 1, 2, 3, 4, 5].map(() => r.uni());
  const hull = [[310, 3], [760, 4], [1490, 5]].map(([hz, q]) => [new Svf(hz, q), new Svf(hz * 1.04, q)]);
  const lpL = new Svf(400, 0.8), lpR = new Svf(400, 0.8), lp2L = new Svf(400, 0.7), lp2R = new Svf(400, 0.7);
  const nl = new Svf(140, 0.9), nr = new Svf(150, 0.9), jl = new Svf(1100, 1.2), jr = new Svf(1180, 1.2);
  const dcL = new OnePole(42), dcR = new OnePole(42);
  let whine = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const u = Math.min(1, t / e.dur);
    const off = Math.max(0, t - e.dur);
    // Pressure takes a moment to build, and the pitch sags when it goes.
    const air = (1 - Math.exp(-t / 0.045)) * (off > 0 ? Math.exp(-off / 0.09) : 1);
    const note = lerp(e.note, e.to, smooth(0.45, 1, u)) - 0.9 * Math.exp(-t / 0.05) - 2.2 * Math.min(1, off / 0.2);
    const up = lerp(fifth(e.note), fifth(e.to), smooth(0.45, 1, u));
    let l = 0, x = 0;
    const steps = [0, up, 12, 0.07, up - 0.06, 12.05];
    for (let k = 0; k < 6; k++) {
      const dt = mtof(note + steps[k]) / SR;
      reeds[k] = wrap(reeds[k] + dt);
      const q = wrap(reeds[k] + 0.62);
      const y = (reeds[k] < 0.38 ? 1.24 : -0.76) + blep(reeds[k], dt) - blep(q, dt);
      if (k < 3) l += y * [0.5, 0.36, 0.26][k]; else x += y * [0.5, 0.36, 0.26][k - 3];
    }
    if ((i & 31) === 0) {
      const hz = 180 + (700 + 2300 * e.value) * air ** 2 * (0.75 + 0.25 * Math.sin(Math.PI * u));
      lpL.set(hz, 0.8); lpR.set(hz * 1.03, 0.8); lp2L.set(hz * 1.5, 0.7); lp2R.set(hz * 1.5, 0.7);
    }
    l = lp2L.run(lpL.run(sat(l * 1.7)));
    x = lp2R.run(lpR.run(sat(x * 1.7)));
    let hl = 0, hr = 0;
    for (const [a, b] of hull) { a.run(l); b.run(x); hl += a.bp; hr += b.bp; }
    // Engines: a heavy rumble, jet wash, and a turbine that spools with the throttle.
    const w1 = r.bi(), w2 = r.bi();
    nl.run(w1); nr.run(w2); jl.run(w1); jr.run(w2);
    whine += (520 + 420 * e.value * air) / SR;
    const thrust = air * (0.35 + 0.4 * e.value);
    const el = (nl.lp * 0.9 + jl.bp * 0.22) * thrust + 0.035 * sin1(whine) * thrust;
    const er = (nr.lp * 0.9 + jr.bp * 0.22) * thrust + 0.035 * sin1(whine * 1.003) * thrust;
    const a = e.vel * 0.46;
    put(n0 + i, dcL.hp(sat((l * 0.9 + hl * 0.4) * 1.5) * air + el) * a, dcR.hp(sat((x * 0.9 + hr * 0.4) * 1.5) * air + er) * a);
  }
}

/** The escape siren: a stack of detuned saws with a swallowed attack, an octave of square, and a wail. */
function siren(list: readonly NoteEv[], put: Sink): void {
  const spread = [-0.17, -0.09, 0, 0.08, 0.16];
  const ph = [0.1, 0.35, 0.6, 0.82, 0.48];
  let sq = 0;
  let note = list[0]?.note ?? 74;
  const lpL = new Svf(5200, 1.1), lpR = new Svf(5200, 1.1), body = new Svf(1500, 1.4);
  for (let k = 0; k < list.length; k++) {
    const e = list[k];
    const n0 = S(e.t);
    const len = S(e.dur + 0.03);
    note = lerp(note, e.note, 0.45) - 0.9;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const u = t / e.dur;
      const goal = u > 0.5 ? lerp(e.note, e.to, Math.min(1, (u - 0.5) / 0.35)) : e.note;
      note += (goal - note) * 0.0011;
      const vib = 0.24 * Math.min(1, Math.max(0, t - 0.07) / 0.12) * sin1(t * 7.1);
      const f = mtof(note + vib);
      let l = 0, r = 0;
      for (let o = 0; o < 5; o++) {
        const fo = f * 2 ** (spread[o] / 12);
        ph[o] = wrap(ph[o] + fo / SR);
        const s = saw(ph[o], fo / SR);
        l += s * (0.6 - o * 0.1);
        r += s * (0.2 + o * 0.1);
      }
      const fs = f * 0.5;
      sq = wrap(sq + fs / SR);
      const q = wrap(sq + 0.5);
      const sub = ((sq < 0.5 ? 1 : -1) + blep(sq, fs / SR) - blep(q, fs / SR)) * 0.42;
      if ((i & 31) === 0) {
        const hz = 2100 + 3600 * (0.4 + 0.6 * e.value) + 2200 * Math.exp(-t / 0.05);
        lpL.set(hz, 1.2); lpR.set(hz, 1.2);
      }
      const env = Math.min(1, t / 0.006) * (t < e.dur ? 1 : Math.max(0, 1 - (t - e.dur) / 0.03));
      body.run((l + r) * 0.5);
      const a = env * e.vel * 0.34;
      put(n0 + i, sat((lpL.run(l + sub) + body.bp * 0.7) * 1.5) * a, sat((lpR.run(r + sub) + body.bp * 0.7) * 1.5) * a);
    }
  }
}

function simple(e: NoteEv, seed: number, put: Sink, wet: (n: number, x: number, y: number) => void): void {
  const n0 = S(e.t);
  const f = mtof(e.note);
  const r = new Rng(seed);
  const pan = e.kind === 'blip' ? e.value * 1.6 - 0.8 : 0;
  const pl = Math.cos(((pan + 1) * Math.PI) / 4) * 1.41;
  const pr = Math.sin(((pan + 1) * Math.PI) / 4) * 1.41;
  switch (e.kind) {
    case 'sonar': {
      const len = S(0.7);
      let p = 0;
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        p += (f * (1 + 0.012 * sin1(t * 3))) / SR;
        const x = (sin1(p) + 0.2 * sin1(p * 2)) * Math.min(1, t / 0.004) * Math.exp(-t / 0.16) * e.vel * 0.5;
        put(n0 + i, x * 0.6, x * 0.6);
        wet(n0 + i, x * 0.7, x * 0.7);
      }
      break;
    }
    case 'organ': {
      const len = S(e.dur + 0.08);
      let p = 0;
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        p += f / SR;
        const env = Math.min(1, t / 0.008) * (t < e.dur ? 1 : Math.max(0, 1 - (t - e.dur) / 0.08));
        const x = sat((sin1(p * 0.5) + 0.8 * sin1(p) + 0.6 * sin1(p * 1.5) + 0.5 * sin1(p * 2) + 0.35 * sin1(p * 4)) * 0.6) * env * e.vel * 0.4;
        put(n0 + i, x, x);
        wet(n0 + i, x * 0.4, x * 0.4);
      }
      break;
    }
    case 'blip': {
      const len = S(0.16);
      let p = 0;
      const lp = new Svf(3600, 1.5);
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        p = wrap(p + f / SR);
        const q = wrap(p + 0.5);
        const x = lp.run((p < 0.5 ? 1 : -1) + blep(p, f / SR) - blep(q, f / SR)) * Math.min(1, t / 0.001) * Math.exp(-t / 0.028) * e.vel * 0.3;
        put(n0 + i, x * pl, x * pr);
        wet(n0 + i, x * pr * 0.7, x * pl * 0.7);
      }
      break;
    }
    case 'hum': {
      const len = S(e.dur + 0.8);
      const p = [0, r.uni(), r.uni(), 0, 0];
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        const env = Math.min(1, t / 0.35) ** 1.5 * (t < e.dur ? 1 : Math.exp(-(t - e.dur) / 0.18));
        p[0] += f / SR; p[1] += (f * 1.0031) / SR; p[2] += (f * 0.9966) / SR; p[3] += (f * 2.001) / SR; p[4] += (f * 0.5) / SR;
        const c = sin1(p[0]) + 0.16 * sin1(p[3]) * (0.6 + 0.4 * sin1(t * 0.31)) + 0.5 * sin1(p[4]);
        const g = env * e.vel * 0.16;
        put(n0 + i, (c + 0.8 * sin1(p[1])) * g, (c + 0.8 * sin1(p[2])) * g);
        wet(n0 + i, (c + sin1(p[1])) * g * 0.35, (c + sin1(p[2])) * g * 0.35);
      }
      break;
    }
    case 'stare': {
      // Hollow and still, like a wet finger on the rim of something very large.
      const len = S(e.dur + 0.5);
      let p = 0, p3 = 0;
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        const fi = f * (1 + 0.0025 * sin1(t * 4.1));
        p += fi / SR; p3 += (fi * 3.01) / SR;
        const env = Math.min(1, t / 0.018) * (0.45 + 0.55 * Math.exp(-t / 0.12)) * (t < e.dur ? 1 : Math.exp(-(t - e.dur) / 0.1));
        const x = (sin1(p + 2 + 0.12 * sin1(p3)) + 0.2 * sin1(p3) * Math.exp(-t / 0.08)) * env * Math.min(1, (len - i) / 400) * e.vel * 0.3;
        put(n0 + i, x * (0.6 + 0.4 * e.value), x * (1 - 0.4 * e.value));
        wet(n0 + i, x * 0.6, x * 0.6);
      }
      break;
    }
    case 'horn': {
      // Warm and wide: saws through a filter that opens with the breath, doubled by a pure tone.
      const len = S(e.dur + 0.9);
      const p = Array.from({ length: 7 }, () => r.uni());
      const det = [-0.1, -0.06, -0.025, 0, 0.03, 0.065, 0.105];
      const fl = new Svf(1500, 0.8), fr = new Svf(1500, 0.8);
      let ps = 0;
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        const vib = 0.09 * Math.min(1, Math.max(0, t - 0.25) / 0.4) * sin1(t * 5.1);
        const env = (1 - Math.exp(-t / 0.028)) * (t < e.dur ? 1 : Math.exp(-(t - e.dur) / 0.085));
        let l = 0, rr = 0;
        for (let k = 0; k < 7; k++) {
          const fk = f * 2 ** ((det[k] + vib) / 12);
          p[k] = wrap(p[k] + fk / SR);
          const s = saw(p[k], fk / SR);
          l += s * (1 - k / 7); rr += s * ((k + 1) / 7);
        }
        ps += (f * 2 ** (vib / 12)) / SR;
        if ((i & 31) === 0) {
          const hz = 900 + 5200 * env * (0.55 + 0.45 * Math.exp(-t / 0.5));
          fl.set(hz, 0.9); fr.set(hz, 0.9);
        }
        const tone = (sin1(ps) + 0.3 * sin1(ps * 2)) * 0.95;
        const g = env * e.vel * 0.155;
        const x = (fl.run(l) + tone) * g;
        const y = (fr.run(rr) + tone) * g;
        put(n0 + i, x, y);
        wet(n0 + i, x * 0.26, y * 0.26);
      }
      break;
    }
    case 'bell': {
      const len = S(4.5);
      const parts = [[1, 1.6, 1], [2.001, 1.1, 0.5], [2.997, 0.7, 0.28], [4.2, 0.35, 0.2], [5.43, 0.22, 0.14]];
      const p = parts.map(() => 0);
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        let x = 0;
        for (let k = 0; k < parts.length; k++) {
          p[k] += (f * parts[k][0]) / SR;
          x += sin1(p[k]) * Math.exp(-t / parts[k][1]) * parts[k][2];
        }
        x *= Math.min(1, t / 0.003) * e.vel * 0.26 * Math.min(1, (len - i) / 4000);
        const w = 0.25 * sin1(t * 0.6 + e.note * 0.1);
        put(n0 + i, x * (1 - w), x * (1 + w));
        wet(n0 + i, x * 0.8, x * 0.8);
      }
      break;
    }
  }
}

export function renderLead(): Stereo {
  const out = buffer();
  const send = buffer();
  const echo = buffer();
  const duck = new Ducker(duckHits, 0.4, 0.06);
  const adder = (b: Stereo, g: number): Sink => (n, l, r) => {
    if (n < FULL) { b.L[n] += l * g; b.R[n] += r * g; }
  };
  const dry = adder(out, 1);
  const wet = adder(send, 1);
  siren(song.leads.filter((e) => e.kind === 'siren'), (n, l, r) => {
    dry(n, l, r);
    echo.L[n] += l * 0.5; echo.R[n] += r * 0.5;
    send.L[n] += l * 0.16; send.R[n] += r * 0.16;
  });
  song.leads.forEach((e, i) => {
    if (e.kind === 'siren') return;
    if (e.kind === 'warhorn') warhorn(e, 3000 + i, (n, l, r) => { dry(n, l, r); wet(n, l * 0.25, r * 0.25); });
    else simple(e, 5000 + i, dry, wet);
  });
  delay(echo, out, { left: (BAR * 3) / 16, right: BAR / 8, fb: 0.38, tone: 4200, low: 500, wow: 8, gain: 0.5 }, barS(150), barS(174));
  for (let i = barS(104); i < barS(174); i++) {
    const g = duck.at(i);
    out.L[i] *= g; out.R[i] *= g;
  }
  rooms(send, out);
  return foldTail(out);
}
