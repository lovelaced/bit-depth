import type { AcidEv } from '../../score/parts.ts';
import { markers } from '../../score/markers.ts';
import { song } from '../../score/song.ts';
import { BAR } from '../../timeline.ts';
import { Biquad, Decimator, Ducker, Ladder, OnePole, SR, Svf, blep, clamp, mtof, sat, sin1, stereo, type Stereo } from '../dsp.ts';
import { delay } from '../space.ts';
import { FULL, S, barS, buffer, duckHits, foldTail, rooms } from './common.ts';

const OS = 4;
const OSR = SR * OS;

/** Shockwaves rip the filter open as they cross the room: a fast rise and a slow fall. */
const shocks = markers('shockwave').map((m) => ({ s: barS(m.bar), n: barS(m.dur), v: m.bar < 108 ? 0.6 : 1 }));
function shockAt(n: number): number {
  let v = 0;
  for (const k of shocks) {
    const u = (n - k.s) / k.n;
    if (u >= 0 && u < 1) v = Math.max(v, k.v * (u < 0.22 ? u / 0.22 : ((1 - u) / 0.78) ** 1.6));
  }
  return v;
}

function voice(list: readonly AcidEv[], out: Stereo, send: Stereo, echo: Stereo, gain: number, pan: number): void {
  const lad = new Ladder();
  const dec = new Decimator(OS, 12);
  const dcOut = new OnePole(38);
  const post = Biquad.make('peak', 950, 0.8, 3);
  const top = new OnePole(11000);
  let ph = 0, ph2 = 0.37;
  let f = 0;
  let fenv = 0, amp = 0, acc = 0;
  let cut = 200, res = 0.6;
  const gl = Math.cos(((pan + 1) * Math.PI) / 4) * 1.4142;
  const gr = Math.sin(((pan + 1) * Math.PI) / 4) * 1.4142;
  let shock = 0;
  for (let e = 0; e < list.length; e++) {
    const a = list[e];
    const from = S(a.t);
    const next = e + 1 < list.length ? S(list[e + 1].t) : FULL;
    const gate = S(a.dur);
    // Without a slide the envelope restarts; with one, only the pitch moves. That is the whole trick.
    if (!a.slide || amp < 0.01) { fenv = 1; if (amp < 0.001) f = mtof(a.note + a.bend); }
    acc = a.accent ? 1 : 0;
    const target = mtof(a.note + a.bend);
    const glide = a.slide ? 1 - Math.exp(-1 / (0.022 * SR)) : 1 - Math.exp(-1 / (0.0015 * SR));
    const dk = Math.exp(-1 / (SR * a.decay * (a.accent ? 0.6 : 1)));
    const up = 1 - Math.exp(-1 / (0.0016 * SR));
    const down = 1 - Math.exp(-1 / (0.009 * SR));
    const baseHz = 85 * 2 ** (a.open * 5.6);
    const swell = a.dur > 1; // the held note in bar 32
    const dr = 1 + a.drive * 7;
    const growl = a.voice === 2;
    const level = gain * a.vel * (a.accent ? 1.18 : 0.92) / (0.62 + 0.38 * Math.sqrt(dr));
    const end = Math.min(next, FULL);
    for (let n = from; n < end; n++) {
      const u = n - from;
      const on = u < gate;
      amp += ((on ? 1 : 0) - amp) * (on ? up : down);
      if (!on && amp < 1e-5) { amp = 0; break; }
      fenv *= dk;
      f += (target - f) * glide;
      if ((u & 15) === 0) {
        shock = growl ? 0 : shockAt(n);
        const oct = fenv * (a.env * 4.2 + acc * 1.1) + shock * 2.6 + (swell ? 2.4 * Math.sin((Math.PI * u) / gate) ** 2 : 0);
        const hz = clamp(baseHz * 2 ** oct, 40, 15500);
        cut += (Math.tan((Math.PI * hz) / OSR) - cut) * (u === 0 && fenv === dk ? 1 : 0.55);
        res += (clamp(a.res + acc * 0.07 + shock * 0.12, 0, 0.97) - res) * 0.4;
      }
      const dt = f / OSR;
      const dt2 = (f * 1.0065) / OSR;
      for (let o = 0; o < OS; o++) {
        ph += dt;
        if (ph >= 1) ph -= 1;
        let x: number;
        if (a.wave === 0) x = 2 * ph - 1 - blep(ph, dt);
        else {
          let q = ph + 0.53;
          if (q >= 1) q -= 1;
          x = (ph < 0.47 ? 1 : -1) + blep(ph, dt) - blep(q, dt);
          x *= 0.8;
        }
        if (growl) {
          ph2 += dt2;
          if (ph2 >= 1) ph2 -= 1;
          x = (x + (2 * ph2 - 1 - blep(ph2, dt2))) * 0.6;
        }
        const y = lad.run(x * 1.25, cut, res);
        // Asymmetric overdrive after the filter, so resonance peaks scream instead of whistling.
        dec.push(sat(y * dr * (1 + res * 1.5) * amp + 0.08) - 0.08);
      }
      let y = dcOut.hp(dec.out());
      y = top.lp(post.run(y)) * level;
      out.L[n] += y * gl;
      out.R[n] += y * gr;
      send.L[n] += y * a.send * 0.4;
      send.R[n] += y * a.send * 0.4;
      echo.L[n] += y * a.send * 0.75;
      echo.R[n] += y * a.send * 0.35;
    }
  }
}

export function renderAcid(): Stereo {
  const out = buffer();
  const send = buffer();
  const echo = buffer();
  const pick = (v: number): AcidEv[] => song.acids.filter((a) => a.voice === v);
  voice(pick(0), out, send, echo, 0.62, 0);
  voice(pick(1), out, send, echo, 0.5, 0.45);
  // The low growl is widened above 160 Hz and left mono below.
  const g = buffer();
  const none = stereo(FULL);
  voice(pick(2), g, none, none, 0.62, 0);
  const lo = new Svf(160, 0.7);
  const dl = new Float32Array(1024);
  for (let i = barS(150); i < barS(174); i++) {
    lo.run(g.L[i]);
    dl[i & 1023] = lo.hp;
    out.L[i] += lo.lp * 0.7 + lo.hp;
    out.R[i] += lo.lp * 0.7 + dl[(i - 410) & 1023];
  }
  // A slow micro-shifted double gives the main line some width without moving its center.
  const wl = new Svf(420, 0.7);
  const dbl = new Float32Array(2048);
  for (let i = 0; i < FULL; i++) {
    wl.run((out.L[i] + out.R[i]) * 0.5);
    dbl[i & 2047] = wl.hp;
    const p = i - 620 - 130 * sin1(i * 0.27 / SR);
    const k = Math.floor(p), f = p - k;
    const x = dbl[k & 2047] + (dbl[(k + 1) & 2047] - dbl[k & 2047]) * f;
    out.L[i] += x * 0.42; out.R[i] -= x * 0.42;
  }
  // Dotted-eighth against quarter, so the echoes weave between the notes.
  delay(echo, out, { left: BAR * 3 / 16, right: BAR / 4, fb: 0.46, tone: 3600, low: 320, wow: 14, gain: 0.55 });
  const duck = new Ducker(duckHits, 0.55, 0.07);
  for (let i = 0; i < FULL; i++) {
    const k = duck.at(i);
    out.L[i] *= k;
    out.R[i] *= k;
  }
  rooms(send, out);
  return foldTail(out);
}
