import { BREAKS, BREAK_STEPS, swingOf, type BreakId, type HitKind } from '../../score/parts.ts';
import { song } from '../../score/song.ts';
import { SIXTEENTH_SAMPLES } from '../../timeline.ts';
import { Biquad, Ducker, OnePole, Rng, SR, Svf, TAU, mixAt, sat, sin1, stereo, type Stereo } from '../dsp.ts';
import { reverb } from '../space.ts';
import { S, buffer, duckHits, foldTail, rooms } from './common.ts';

// ---- The kit. Each drum is a small physical sketch: shell modes, skin, wires, stick.
function kickDrum(seed: number): Float32Array {
  const len = S(0.34);
  const out = new Float32Array(len);
  const r = new Rng(seed);
  const beater = new Svf(3100, 1.1);
  let p = 0, p2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    p += (57 + 95 * Math.exp(-t / 0.011) + 18 * Math.exp(-t / 0.05)) / SR;
    p2 += (118 + 60 * Math.exp(-t / 0.01)) / SR;
    beater.run(r.bi());
    out[i] = sat((sin1(p) * Math.exp(-t / 0.085) + 0.35 * sin1(p2) * Math.exp(-t / 0.035) + beater.bp * 1.5 * Math.exp(-t / 0.006)) * 1.9) * Math.min(1, i / 16) * Math.min(1, (len - i) / 500);
  }
  return out;
}
function snareDrum(seed: number, ghost: boolean): Float32Array {
  const len = S(ghost ? 0.13 : 0.3);
  const out = new Float32Array(len);
  const r = new Rng(seed);
  // Skin modes of a tight 14-inch drum, dropping slightly as the skin relaxes.
  const modes = [[192, 0.055, 1], [306, 0.04, 0.6], [412, 0.028, 0.42], [544, 0.02, 0.3], [778, 0.014, 0.22]];
  const ph = modes.map(() => 0);
  const wires = new Svf(ghost ? 3600 : 2700, 0.8);
  const air = new Svf(6800, 0.7);
  const low = new Svf(420, 0.7);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let x = 0;
    for (let m = 0; m < modes.length; m++) {
      ph[m] += (modes[m][0] * (1 + 0.42 * Math.exp(-t / 0.009)) * (1 + (seed % 5) * 0.006)) / SR;
      x += sin1(ph[m]) * Math.exp(-t / modes[m][1]) * modes[m][2];
    }
    const nz = r.bi();
    wires.run(nz);
    air.run(nz);
    low.run(wires.bp + air.hp * 0.35);
    const we = Math.min(1, t / 0.002) * Math.exp(-t / (ghost ? 0.032 : 0.078)) + (ghost ? 0 : 0.18 * Math.exp(-t / 0.2));
    const stick = t < 0.004 ? nz * (1 - t / 0.004) * 0.9 : 0;
    x = x * (ghost ? 0.5 : 0.85) + low.hp * 1.7 * we + stick;
    out[i] = sat(x * (ghost ? 1.2 : 1.9)) * Math.min(1, i / 8) * Math.min(1, (len - i) / 500);
  }
  return out;
}
const CLUSTER = [2050, 3072, 3691, 5221, 5403, 8000, 6190, 7317];
function cymbal(seed: number, decay: number, len: number, hp: number, metal: number, stick: number): Float32Array {
  const nn = S(len);
  const out = new Float32Array(nn);
  const r = new Rng(seed);
  const a = new Svf(hp, 0.8);
  const b = new Svf(hp * 1.15, 0.9);
  const ph = CLUSTER.map(() => r.uni());
  const f = CLUSTER.map((x) => x * (1 + r.bi() * 0.012));
  for (let i = 0; i < nn; i++) {
    const t = i / SR;
    let m = 0;
    for (let k = 0; k < 8; k++) {
      ph[k] += f[k] / SR;
      if (ph[k] >= 1) ph[k] -= 1;
      m += ph[k] < 0.5 ? 1 : -1;
    }
    const nz = r.bi();
    a.run(m * 0.16 * metal + nz * (1 - metal * 0.5));
    b.run(a.hp);
    const e = Math.exp(-t / decay) + stick * Math.exp(-t / 0.003);
    out[i] = b.hp * e * Math.min(1, i / 6) * Math.min(1, (nn - i) / 800);
  }
  return out;
}
function rideCym(seed: number): Float32Array {
  const len = S(0.9);
  const out = new Float32Array(len);
  const r = new Rng(seed);
  for (const [hz, d, g] of [[3120, 0.4, 0.3], [4270, 0.3, 0.25], [5480, 0.32, 0.22], [6930, 0.22, 0.2], [8350, 0.18, 0.16], [521, 0.1, 0.12]]) {
    const w = (TAU * hz * (1 + r.bi() * 0.004)) / SR;
    const k = Math.exp(-1 / (d * SR));
    const c1 = 2 * k * Math.cos(w);
    let y1 = 0;
    let y2 = -Math.sin(w) * g;
    for (let i = 0; i < len; i++) { const y = c1 * y1 - k * k * y2; y2 = y1; y1 = y; out[i] += y; }
  }
  const wash = cymbal(seed + 1, 0.22, 0.9, 6200, 0.7, 1.5);
  for (let i = 0; i < len; i++) out[i] = (out[i] + wash[i] * 0.45) * Math.min(1, (len - i) / 2000);
  return out;
}

function renderBreak(id: BreakId): Stereo {
  const def = BREAKS[id];
  const len = BREAK_STEPS * SIXTEENTH_SAMPLES;
  const dry = stereo(len + SR);
  const rng = new Rng(id.charCodeAt(0) * 991);
  const kicks = [1, 2, 3].map((x) => kickDrum(x * 17));
  const snares = [1, 2, 3].map((x) => snareDrum(x * 23, false));
  const ghosts = [1, 2, 3, 4].map((x) => snareDrum(x * 29, true));
  const hats = [1, 2, 3].map((x) => cymbal(x * 31, 0.022, 0.12, 7200, 0.6, 1));
  const open = cymbal(77, 0.16, 0.5, 6500, 0.7, 0.8);
  const ride = rideCym(5);
  const crash = cymbal(99, 0.65, 1.9, 3600, 0.5, 0.6);
  const lay = (pat: string, bank: Float32Array[], g: number, pan: number, tight: number): void => {
    for (let i = 0; i < BREAK_STEPS; i++) {
      if (pat[i] === '.') continue;
      const v = Number(pat[i]) / 9;
      // A drummer is never exactly on the line. The offset only ever lands late, so sync holds.
      const at = Math.round((i * SIXTEENTH_SAMPLES) + swingOf(id, i) * SR + rng.uni() * tight * SR);
      mixAt(dry, bank[Math.floor(rng.uni() * bank.length) % bank.length], at, g * v ** 1.25, pan);
    }
  };
  lay(def.kick, kicks, 0.95, 0, 0.001);
  lay(def.snare, snares, 0.9, 0.06, 0.0015);
  lay(def.ghost, ghosts, 0.75, 0.1, 0.004);
  lay(def.hat, hats, 0.5, -0.32, 0.003);
  lay(def.open, [open], 0.5, -0.32, 0.002);
  lay(def.ride, [ride], 0.4, 0.38, 0.003);
  lay(def.crash, [crash], 0.42, 0.25, 0.001);
  // Glue it like a worn record: a small room, a fast compressor, saturation, rolled-off top.
  const wet = stereo(len + SR);
  reverb(dry, wet, { time: 0.38, size: 0.3, damp: 4800, low: 160, predelay: 0.003, mod: 0, diffuse: 0.6, gain: 0.7 });
  const lp1 = Biquad.make('lp', 14500, 0.6), lp2 = Biquad.make('lp', 14500, 0.6);
  const pk1 = Biquad.make('peak', 3400, 0.9, 1), pk2 = Biquad.make('peak', 3400, 0.9, 1);
  const out = stereo(len + SR);
  let env = 0;
  for (let i = 0; i < len + SR; i++) {
    const l = dry.L[i] + wet.L[i] * 0.4;
    const r = dry.R[i] + wet.R[i] * 0.4;
    const p = Math.max(Math.abs(l), Math.abs(r));
    env += (p - env) * (p > env ? 0.02 : 0.00035);
    const g = env > 0.22 ? (0.22 / env) ** 0.55 : 1;
    out.L[i] = sat(lp1.run(pk1.run(l * g)) * 2.1) * 0.85;
    out.R[i] = sat(lp2.run(pk2.run(r * g)) * 2.1) * 0.85;
  }
  // Wrap the tail so a slice from the top of the loop carries the ring of its end.
  for (let i = 0; i < SR; i++) { out.L[i] += out.L[len + i] * 0.5; out.R[i] += out.R[len + i] * 0.5; }
  return { L: out.L.subarray(0, len), R: out.R.subarray(0, len) };
}

// ---- One-shot machine drums.
function slab(): Float32Array {
  const len = S(0.7);
  const out = new Float32Array(len);
  const r = new Rng(404);
  const a = new Svf(1500, 0.7), b = new Svf(260, 2.2), c = new Svf(3900, 1);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const nz = r.bi();
    a.run(nz); b.run(nz); c.run(nz);
    const gate = t < 0.16 ? 1 : Math.exp(-(t - 0.16) / 0.05);
    out[i] = sat((a.bp * Math.exp(-t / 0.11) * 2.6 + b.bp * Math.exp(-t / 0.09) * 1.9 + c.bp * Math.exp(-t / 0.05) + sin1(t * 146 + 6 * Math.exp(-t / 0.02) * 0.1) * 0.7 * Math.exp(-t / 0.06)) * 1.8) * gate * Math.min(1, i / 12);
  }
  return out;
}
function clap(): Float32Array {
  const len = S(0.35);
  const out = new Float32Array(len);
  const r = new Rng(808);
  const f = new Svf(1450, 1.3), g = new Svf(2600, 0.8);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const nz = r.bi();
    f.run(nz); g.run(nz);
    let e = 0;
    for (const o of [0, 0.0095, 0.0195]) if (t >= o) e = Math.exp(-(t - o) / 0.0045);
    if (t >= 0.0285) e = Math.max(e, 0.9 * Math.exp(-(t - 0.0285) / 0.062));
    out[i] = sat((f.bp * 2.2 + g.bp * 1.1) * e * 1.8) * Math.min(1, i / 10);
  }
  return out;
}
function steam(): Float32Array {
  const len = S(0.16);
  const out = new Float32Array(len);
  const r = new Rng(1212);
  const f = new Svf(5200, 1.4);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    f.set(4200 + 3000 * Math.exp(-t / 0.03), 1.3);
    f.run(r.bi());
    out[i] = f.bp * 1.3 * Math.min(1, t / 0.012) * Math.exp(-t / 0.035);
  }
  return out;
}

export function renderBreaks(): Stereo {
  const out = buffer();
  const send = buffer();
  const src = { A: renderBreak('A'), B: renderBreak('B'), C: renderBreak('C') };
  const loop = BREAK_STEPS * SIXTEENTH_SAMPLES;
  for (const c of song.chops) {
    const b = src[c.src];
    const at = S(c.t);
    const n = Math.round(c.len * SIXTEENTH_SAMPLES);
    const rate = 2 ** (c.semis / 12);
    const start = c.step * SIXTEENTH_SAMPLES;
    const lpL = new Svf(Math.min(c.lp, 20000), 0.8), lpR = new Svf(Math.min(c.lp, 20000), 0.8);
    const hpL = new Svf(c.hp, 0.75), hpR = new Svf(c.hp, 0.75);
    const useLp = c.lp < 18000;
    const useHp = c.hp > 30;
    for (let i = 0; i < n; i++) {
      const pos = start + (c.rev ? n - 1 - i : i) * rate;
      const k = Math.floor(pos);
      const f = pos - k;
      const i0 = k % loop;
      const i1 = (k + 1) % loop;
      let l = b.L[i0] + (b.L[i1] - b.L[i0]) * f;
      let r = b.R[i0] + (b.R[i1] - b.R[i0]) * f;
      if (useLp) { l = lpL.run(l); r = lpR.run(r); }
      if (useHp) { hpL.run(l); hpR.run(r); l = hpL.hp; r = hpR.hp; }
      const e = c.vel * Math.min(1, (i + 1) / 40, (n - i) / 110);
      out.L[at + i] += l * e;
      out.R[at + i] += r * e;
      send.L[at + i] += l * e * c.send;
      send.R[at + i] += r * e * c.send;
    }
  }
  const bank: Record<HitKind, Float32Array[]> = {
    slab: [slab()], clap: [clap()], steam: [steam()],
    hat: [1, 2, 3].map((x) => cymbal(x * 41, 0.018, 0.1, 8200, 0.75, 0.8)),
    open: [cymbal(43, 0.085, 0.3, 7600, 0.8, 0.5), cymbal(44, 0.085, 0.3, 7600, 0.8, 0.5)],
    tick: [1, 2].map((x) => cymbal(x * 47, 0.008, 0.05, 9500, 1, 1.4)),
    crash: [cymbal(53, 0.8, 2.6, 3200, 0.45, 0.5)],
    ride: [rideCym(59)],
    roll: [1, 2, 3].map((x) => snareDrum(x * 61, false)),
  };
  const level: Record<HitKind, number> = { slab: 0.62, clap: 0.6, steam: 0.4, hat: 0.4, open: 0.44, tick: 0.5, crash: 0.42, ride: 0.42, roll: 0.72 };
  song.hits.forEach((h, i) => {
    const b = bank[h.kind][i % bank[h.kind].length];
    const g = level[h.kind] * h.vel;
    mixAt(out, b, S(h.t), g, h.pan);
    mixAt(send, b, S(h.t), g * h.send, h.pan * 0.7);
  });
  // Let the big kick through, and shave the lows the kick and sub already own.
  const duck = new Ducker(duckHits, 0.3, 0.045);
  const hl = new OnePole(70), hr = new OnePole(70);
  for (let i = 0; i < out.L.length; i++) {
    const g = duck.at(i);
    out.L[i] = hl.hp(out.L[i]) * g;
    out.R[i] = hr.hp(out.R[i]) * g;
  }
  rooms(send, out);
  return foldTail(out);
}
