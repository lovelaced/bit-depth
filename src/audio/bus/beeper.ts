// Bars 172-175. One bit. The voices take turns on a single on/off output, 192,000 times a second,
// the way a home computer with only a speaker click could be talked into playing chords.
import { song, type BeepEv, type BeepVoice } from '../../score/song.ts';
import { BAR_SAMPLES } from '../../timeline.ts';
import { Biquad, Decimator, OnePole, Rng, mtof, stereo, type Stereo } from '../dsp.ts';

export const BEEP_RATE = 192000;
export const BEEP_FROM = 172 * BAR_SAMPLES;
export const BEEP_LEN = 4 * BAR_SAMPLES;
const X = 4;

/** The raw bitstream: every element is 0 or 1. */
export function beeperBits(): Uint8Array {
  const n = BEEP_LEN * X;
  const bits = new Uint8Array(n);
  const start = BEEP_FROM / 48000;
  const track = (v: BeepVoice): { from: number; len: number; e: BeepEv }[] =>
    song.beeps.filter((b) => b.voice === v).map((e) => ({ from: Math.round((e.t - start) * BEEP_RATE), len: Math.round(e.dur * BEEP_RATE), e }));
  const T = { lead: track('lead'), arp: track('arp'), bass: track('bass'), kick: track('kick'), snare: track('snare'), hat: track('hat'), pixel: track('pixel') };
  const ix = { lead: -1, arp: -1, bass: -1, kick: -1, snare: -1, hat: -1, pixel: -1, echo: -1 };
  const rng = new Rng(48);
  let pl1 = 0, pl2 = 0.3, pa = 0, pb = 0, pb2 = 0, pk = 0, pe = 0, px = 0, ps = 0;
  let noise = 0, nclk = 0;
  let leadF = 587;
  const echoDelay = Math.round(0.28125 * BEEP_RATE); // three sixteenths
  for (let i = 0; i < n; i++) {
    for (const v of ['lead', 'arp', 'bass', 'kick', 'snare', 'hat', 'pixel'] as const) while (ix[v] + 1 < T[v].length && T[v][ix[v] + 1].from <= i) ix[v]++;
    while (ix.echo + 1 < T.lead.length && T.lead[ix.echo + 1].from + echoDelay <= i) ix.echo++;
    const slot = i % 4;

    // The last voice standing: a pulse that widens from a pinprick to a full square.
    const P = T.pixel[ix.pixel];
    if (P) {
      const u = (i - P.from) / P.len;
      if (u < 1) {
        px += mtof(P.e.note + (P.e.to - P.e.note) * u * u) / BEEP_RATE;
        px -= Math.floor(px);
        bits[i] = px < 0.012 + 0.488 * u * u * u ? 1 : 0;
      }
      continue;
    }

    // Drums seize the whole output. Nothing else gets a turn until they let go.
    const K = T.kick[ix.kick];
    const kt = K ? (i - K.from) / BEEP_RATE : 9;
    if (kt < 0.058) {
      pk += (44 + 640 * Math.exp(-kt / 0.0075) + 90 * Math.exp(-kt / 0.03)) / BEEP_RATE;
      pk -= Math.floor(pk);
      bits[i] = pk < 0.5 ? 1 : 0;
      continue;
    }
    const N = T.snare[ix.snare];
    const nt = N ? (i - N.from) / BEEP_RATE : 9;
    const nlen = N ? 0.05 * N.e.vel : 0;
    nclk += nt < 0.12 ? 1 / (6 + 260 * nt) : 1 / 5;
    if (nclk >= 1) { nclk -= 1; noise = rng.bi() > 0 ? 1 : 0; }
    if (nt < nlen) {
      ps += (190 + 420 * Math.exp(-nt / 0.008)) / BEEP_RATE;
      ps -= Math.floor(ps);
      bits[i] = i % 2 ? noise : ps < 0.5 ? 1 : 0;
      continue;
    }

    let b = 0;
    const L = T.lead[ix.lead];
    if (slot === 0) {
      if (L && i - L.from < L.len) {
        const u = (i - L.from) / L.len;
        const t = (i - L.from) / BEEP_RATE;
        const goal = mtof(L.e.note + (L.e.to - L.e.note) * Math.max(0, u * 2 - 1) + 0.28 * Math.min(1, t / 0.12) * Math.sin(t * 44));
        leadF += (goal - leadF) * 0.0013;
        const duty = 0.5 - 0.32 * u;
        // Two pulses a hair apart in pitch, crossed with XOR, sweep against each other like a chorus.
        pl1 += (leadF * 4) / BEEP_RATE; pl1 -= Math.floor(pl1);
        pl2 += (leadF * 1.0045 * 4) / BEEP_RATE; pl2 -= Math.floor(pl2);
        b = (pl1 < 0.5 ? 1 : 0) ^ (pl2 < 0.13 * (0.3 + duty) ? 1 : 0);
      }
    } else if (slot === 1) {
      const B = T.bass[ix.bass];
      if (B && i - B.from < B.len) {
        const u = (i - B.from) / B.len;
        pb += (mtof(B.e.note) * 4) / BEEP_RATE; pb -= Math.floor(pb);
        pb2 += (mtof(B.e.note + 12) * 1.004 * 4) / BEEP_RATE; pb2 -= Math.floor(pb2);
        b = (pb < 0.5 ? 1 : 0) ^ (pb2 < 0.3 - 0.27 * u ? 1 : 0);
      }
    } else if (slot === 2) {
      const A = T.arp[ix.arp];
      if (A && i - A.from < A.len) {
        const u = (i - A.from) / A.len;
        // Each step splits in two: the note, then the note an octave up. Fading duty stands in for volume.
        pa += (mtof(A.e.note + (u > 0.5 ? 12 : 0)) * 4) / BEEP_RATE; pa -= Math.floor(pa);
        b = pa < A.e.vel * (0.34 - 0.28 * ((u * 2) % 1)) ? 1 : 0;
      }
    } else {
      const H = T.hat[ix.hat];
      const ht = H ? (i - H.from) / BEEP_RATE : 9;
      const E = T.lead[ix.echo];
      if (ht < 0.018 * (H ? H.e.vel : 0)) b = noise;
      else if (nt < 0.12 && N) b = noise & (rng.uni() < 1 - nt / 0.12 ? 1 : 0);
      else if (kt < 0.13) { pk += ((44 + 20 * Math.exp(-kt / 0.03)) * 4) / BEEP_RATE; pk -= Math.floor(pk); b = pk < 0.5 ? 1 : 0; }
      else if (E && i - E.from - echoDelay < E.len) { pe += (mtof(E.e.note) * 4) / BEEP_RATE; pe -= Math.floor(pe); b = pe < 0.07 ? 1 : 0; }
    }
    bits[i] = b;
  }
  return bits;
}

/** The final output filter: the speaker, the cabinet it is screwed to, and nothing else. */
export function renderBeeper(): Stereo {
  const bits = beeperBits();
  const out = stereo(BEEP_LEN);
  const dec = new Decimator(X, 14);
  const dc = new OnePole(30);
  const cone = Biquad.make('peak', 2300, 0.7, 3.5);
  const box = Biquad.make('lowshelf', 120, 0.7, -1.5);
  const top = Biquad.make('lp', 13000, 0.6);
  // Start settled, as if the speaker had been resting at "off".
  for (let i = 0; i < 200; i++) dec.push(-1);
  dc.z = -1;
  for (let i = 0; i < BEEP_LEN; i++) {
    for (let k = 0; k < X; k++) dec.push(bits[i * X + k] ? 1 : -1);
    const y = top.run(box.run(cone.run(dc.hp(dec.out()))));
    out.L[i] = y;
    out.R[i] = y;
  }
  return out;
}
