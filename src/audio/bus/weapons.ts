// Everything the warship fires, plus our own missiles during the fight, and the six slams that
// build our ship on the map.
// This bus joins the mix after the folded bars, so a shot is always heard exactly on its marker.
import { score } from '../../score/index.ts';
import { song, type SongFx, type Style } from '../../score/song.ts';
import { BAR } from '../../timeline.ts';
import { Decimator, Ducker, SR, Svf, blep, clamp, lerp, mtof, sat, sin1, smooth, type Stereo } from '../dsp.ts';
import { climb } from '../scale.ts';
import { FULL, S, foldTail, rooms } from './common.ts';
import { makeKit } from './kit.ts';

type Kit = ReturnType<typeof makeKit>;

interface Gun { sweep: number; tau: number; fm: number; drive: number; top: number; floor: number; decay: number; noise: number; wet: number }
/** One gun, five states of the renderer. */
const GUNS: Record<Style, Gun> = {
  raw: { sweep: 1.6, tau: 0.012, fm: 2.8, drive: 2.4, top: 8200, floor: 1700, decay: 0.042, noise: 0.45, wet: 0.2 },
  fold: { sweep: 1.3, tau: 0.017, fm: 2, drive: 2, top: 6600, floor: 1300, decay: 0.038, noise: 0.25, wet: 0.35 },
  slam: { sweep: 2, tau: 0.01, fm: 3.8, drive: 3.6, top: 9500, floor: 2100, decay: 0.05, noise: 0.6, wet: 0.1 },
  flat: { sweep: 1.25, tau: 0.02, fm: 0, drive: 1, top: 4800, floor: 4800, decay: 0.042, noise: 0, wet: 0 },
  vector: { sweep: 1.5, tau: 0, fm: 0, drive: 1, top: 5600, floor: 5600, decay: 0.048, noise: 0, wet: 0 },
};

/** One bolt: a pitch that falls onto its note and is gone before the next sixteenth is over. */
function bolt(kit: Kit, t0: number, note: number, level: number, from: number, to: number, style: Style, near: number, long = 1): void {
  const g = GUNS[style];
  const plain = style === 'flat' || style === 'vector';
  const decay = g.decay * long;
  const size = S(plain ? decay * 2.4 : decay * 4.5);
  const n0 = S(t0);
  const f0 = mtof(note);
  const dec = new Decimator(2, 12);
  const lp = new Svf(4000, 0.9), nf = new Svf(3100, 1.1);
  let seed = kit.nextSeed() * 0x9e3779b1 | 1;
  let p = 0, pan = from;
  const norm = ((style === 'flat' ? 1.15 : 1.95) * level) / (0.55 + 0.45 * Math.min(2, g.drive * 0.6));
  for (let i = 0; i < size; i++) {
    const t = i / SR;
    let oct = style === 'vector' ? g.sweep * Math.max(0, 1 - t / 0.065) : g.sweep * Math.exp(-t / g.tau);
    if (style === 'flat') oct = Math.round(oct * 4) / 4;
    const dt = Math.min(0.4, (f0 * 2 ** oct) / (SR * 2));
    const idx = g.fm * Math.exp(-t / 0.018);
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    nf.run(seed * 4.656612873077393e-10);
    for (let o = 0; o < 2; o++) {
      p += dt;
      if (p >= 1) p -= 1;
      const saw = 2 * p - 1 - blep(p, dt);
      let x: number;
      if (style === 'flat') {
        const q = p >= 0.5 ? p - 0.5 : p + 0.5;
        x = ((p < 0.5 ? 1 : -1) + blep(p, dt) - blep(q, dt)) * 0.7;
      } else if (style === 'vector') x = saw * 0.45 + (1 - 4 * Math.abs(p - 0.5)) * 0.55;
      else x = saw * 0.5 + sin1(p + 5 + idx * 0.5 * sin1(2 * p)) * 0.7;
      dec.push(sat(x * g.drive));
    }
    if ((i & 15) === 0) {
      lp.set(clamp(near * (g.floor + (g.top - g.floor) * Math.exp(-t / 0.022)), 300, 16000), 0.95);
      pan = lerp(from, to, smooth(0, size, i));
    }
    const amp = Math.min(1, i / 24) * (plain ? Math.max(0, 1 - i / size) : Math.exp(-t / decay)) * Math.min(1, (size - i) / 96);
    const y = (lp.run(dec.out()) + nf.bp * g.noise * Math.exp(-t / 0.004)) * amp * norm;
    kit.put(n0 + i, y * (1 - pan), y * (1 + pan), g.wet);
  }
}

function laser(kit: Kit, e: SongFx): void {
  const { t, vel: v, value: side, note = 74, style = 'raw', near = 1 } = e;
  const cut = 0.45 + 0.55 * near;
  if (side === 3) {
    // Four bolts: a stacked chord thrown across the whole width, with a kick of air behind it.
    const at = [-0.92, -0.38, 0.38, 0.92];
    [0, 3, 4, 7].forEach((up, k) => bolt(kit, t, climb(note, up), 0.21 * v, at[k], at[k] * 1.05, style, cut, 1.35));
    if (style !== 'vector') kit.tone(t, 0.09, (x) => 74 + 170 * Math.exp(-x / 0.012), (x) => 0.34 * v * Math.exp(-x / 0.026), { push: 1.8, wet: 0 });
  } else if (side === 2) {
    bolt(kit, t, note, 0.29 * v, -0.72, -0.9, style, cut);
    bolt(kit, t, climb(note, -3), 0.29 * v, 0.72, 0.9, style, cut);
  } else {
    const s = side === 0 ? -1 : 1;
    bolt(kit, t, note, 0.42 * v, s * 0.55, s * 0.92, style, cut);
    // Folded space: it leaves through one wall and comes back in through the opposite one.
    if (style === 'fold') bolt(kit, t + 0.046875, note, 0.2 * v, -s * 0.95, -s * 0.4, style, cut * 0.6);
  }
  if (GUNS[style].wet > 0 && e.accent) {
    // The accented ones go past our ear: a falling whistle that crosses to the other side.
    const s = side === 1 ? 1 : -1;
    kit.tone(t + 0.045, 0.15, (_, u) => mtof(climb(note, -7)) * 2 ** ((3 - 8 * u) / 12), (_, u) => 0.075 * v * near * Math.sin(Math.PI * u), { shape: 1, lp: () => 1700, pan: (_, u) => s * (0.9 - 1.7 * u), wet: 0.3 });
  }
}

/** The cutting beam: a hard-synced saw torn open and shut as it swings across the room. */
function beam(kit: Kit, e: SongFx): void {
  const n0 = S(e.t), size = S(e.dur);
  const dec = new Decimator(2, 12);
  const lp = new Svf(3000, 1.1), body = new Svf(880, 1.2);
  const f = mtof(e.note ?? 50);
  let m = 0, s = 0, hz = f, ratio = 2, pan = 0, gate = 1;
  for (let i = 0; i < size; i++) {
    const t = i / SR, u = i / size;
    if ((i & 15) === 0) {
      pan = -0.95 * Math.cos(Math.PI * u * 2);
      ratio = 1.6 + 2.9 * Math.sin(Math.PI * u) ** 1.5 + 0.5 * sin1(t * 0.9);
      hz = f * (1 + 0.004 * sin1(t * 6.3));
      // It pulses on the sixteenths, so it plays with the drums and not across them.
      const step = (t / BAR) * 16;
      gate = 0.55 + 0.45 * Math.exp(-(step - Math.floor(step)) * 2.2);
      lp.set(1500 + 3600 * (1 - Math.abs(pan)) + 700 * Math.sin(Math.PI * u), 1.3);
    }
    for (let o = 0; o < 2; o++) {
      m += hz / (SR * 2);
      s += (hz * ratio) / (SR * 2);
      if (m >= 1) { m -= 1; s = (m * ratio) % 1; }
      if (s >= 1) s -= 1;
      dec.push(sat((2 * s - 1) * (1 - m * 0.65) * 1.9 + 0.35 * sin1(m)));
    }
    const x = lp.run(dec.out());
    body.run(x);
    const env = Math.min(1, i / 400) * Math.min(1, (size - i) / 240) * (0.6 + 0.4 * (1 - Math.abs(pan)));
    const y = (x * 0.75 + body.bp * 0.5) * env * gate * e.vel * 0.5;
    kit.put(n0 + i, y * (1 - pan), y * (1 + pan), 0.22);
  }
  kit.air(e.t, 0.12, () => 4200, 1.4, (x) => 0.5 * e.vel * Math.exp(-x / 0.02), { wet: 0.3, pan: () => -0.8 });
  kit.air(e.t, e.dur, (_, u) => 2600 + 1800 * Math.sin(Math.PI * u), 2.5, (_, u) => 0.09 * e.vel * Math.sin(Math.PI * u) ** 0.5, { push: 2, pan: (_, u) => -0.95 * Math.cos(Math.PI * u * 2), wet: 0.3 });
  kit.rubble(e.t + e.dur, 0.35, 0.5 * e.vel, 0.4);
}

/** Three things that unfold: rails for the lasers, lids for the missiles, and the cannon. */
function arm(kit: Kit, e: SongFx): void {
  const { t, dur: d, vel: v, value: size } = e;
  kit.hit(t, 'anvil', 50 - size * 5, 0.3 * v, -0.3, 0.25);
  kit.boom(t, 120, 48, 0.05 + 0.03 * size, 0.4 * v, 0.15);
  const teeth = [6, 6, 12][size - 1] ?? 6;
  for (let i = 1; i < teeth; i++) {
    const side = (i % 2 ? 0.6 : -0.6) * (1 - i / teeth);
    kit.hit(t + (d * i) / teeth, size === 2 ? 'door' : 'rail', size === 2 ? 45 + (i % 3) * 3 : 74 - size * 9 + i, (size === 2 ? 0.16 : 0.22) * v, side, 0.25);
  }
  kit.tone(t, d, (_, u) => (58 - 9 * size) * (1 + 1.5 * smooth(0, 0.8, u)), (_, u) => (0.13 + 0.05 * size) * v * Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 0.5, { shape: 1, push: 5, lp: (_, u) => 380 + 900 * u, wet: 0.2 });
  kit.air(t, d, (_, u) => 1900 - 900 * u, 1.6, (_, u) => 0.12 * v * u, { wet: 0.3 });
}
/** The end of the travel: everything slams home. */
function armLock(kit: Kit, e: SongFx): void {
  const { t, vel: v, value: size } = e;
  const k = size / 3;
  kit.boom(t, 170 + 40 * size, 46 - 5 * size, 0.07 + 0.06 * size, (0.5 + 0.3 * k) * v, 0.2, 2 + size * 0.5);
  kit.hit(t, 'door', 38 - size * 3, (0.3 + 0.18 * k) * v, 0, 0.35);
  kit.hit(t + 0.011, 'anvil', 57 - size * 4, 0.3 * v, 0.35, 0.3);
  if (size === 3) { kit.hit(t, 'gong', 38, 0.34 * v, 0, 0.5); kit.rubble(t, 0.3, 0.3 * v, 0.3); }
}

/** The cannon breathes in: the room's own sound is pulled away by the mix stage while this grows. */
function charge(kit: Kit, e: SongFx): void {
  const { t, dur: d, vel: v, value: hold } = e;
  const all = d + hold;
  const at = (x: number): number => Math.min(1, x / d);
  const pull = (x: number): number => at(x) ** (d > 2 ? 2.6 : 1.7);
  // A flutter that speeds up from four to twenty-six beats a second.
  const flutter = (x: number): number => 0.62 + 0.38 * sin1(4 * x + (11 * Math.min(x, d) ** 2) / d + 22 * Math.max(0, x - d));
  for (const s of [-1, 1]) {
    kit.air(t, all, (x) => 320 * 11 ** at(x), 1.7, (x) => 0.36 * v * pull(x) * flutter(x), { pan: (x) => s * 0.95 * (1 - at(x)), wet: 0.12 });
    kit.tone(t, all, (x) => 440 * 2 ** ((s * 9 * (1 - at(x)) ** 1.5) / 12), (x) => 0.1 * v * pull(x) * flutter(x), { shape: 1, push: 2, lp: (x) => 500 + 2600 * at(x), pan: (x) => s * 0.9 * (1 - at(x)), wet: 0.12 });
  }
  kit.tone(t, all, (x) => 36.7 * 2 ** (at(x) ** 1.6), (x) => 0.3 * v * pull(x), { push: 1.6, wet: 0 });
  kit.tone(t, all, (x) => 293.7 * 2 ** at(x), (x) => 0.12 * v * pull(x) ** 1.4, { fm: [1.5, 0.35], wet: 0.2 });
}

/** The big one: a launch you feel, then something heavy rolling towards you. */
function plasma(kit: Kit, e: SongFx): void {
  const { t, dur: d, vel: v } = e;
  kit.boom(t, 240, 34, 0.24, 0.95 * v, 0.1, 3);
  kit.tone(t, 0.55, (x) => 830 * Math.exp(-x / 0.075) + 58, (x) => 0.42 * v * Math.exp(-x / 0.12), { shape: 1, push: 4, lp: (x) => 5200 * Math.exp(-x / 0.12) + 260, wet: 0.2 });
  kit.air(t, 0.4, (x) => 5600 * Math.exp(-x / 0.07) + 420, 0.8, (x) => 0.7 * v * Math.exp(-x / 0.07), { push: 2, wet: 0.25 });
  const near = (u: number): number => 0.16 + 0.84 * u ** 1.7;
  const roll = (x: number): number => 0.55 + 0.45 * sin1(4.5 * x + (5.5 * x * x) / d);
  kit.tone(t + 0.05, d - 0.05, (_, u) => 55 * 2 ** (0.42 * u), (x, u) => 0.42 * v * near(u) * roll(x), { shape: 1, push: 3, lp: (_, u) => 160 + 620 * u * u, pan: (x) => 0.3 * sin1(1.7 * x), wet: 0.1 });
  kit.air(t + 0.05, d - 0.05, (x, u) => 260 + 900 * u * roll(x), 1.8, (x, u) => 0.5 * v * near(u) * roll(x), { push: 1.7, pan: (x) => 0.6 * sin1(1.7 * x + 0.25), wet: 0.15 });
  kit.tone(t + 0.1, d - 0.1, (x) => 587.3 * (1 + 0.03 * sin1(11 * x)), (x, u) => 0.09 * v * u * u * roll(x), { fm: [0.5, 0.6], wet: 0.2 });
}
function plasmaHit(kit: Kit, e: SongFx): void {
  const { t, vel: v } = e;
  kit.boom(t, 210, 31, 0.3, 0.9 * v, 0.2, 2.8);
  kit.air(t, 1.1, (x) => 4600 * Math.exp(-x / 0.16) + 330, 0.8, (x) => 0.95 * v * Math.exp(-x / 0.13), { push: 2, wet: 0.4 });
  // It is a liquid: the splash breaks into drops that run down the wall.
  for (let k = 0; k < 15; k++) {
    const u = k / 15;
    kit.tone(t + 0.03 + 0.8 * u ** 1.4, 0.13, (x) => (240 + ((k * 397) % 620)) * (1 + 6 * x), (x) => 0.2 * v * (1 - u * 0.7) * Math.min(1, x / 0.004) * Math.exp(-x / 0.03), { pan: () => 0.85 * Math.sin(k * 2.4), wet: 0.45 });
  }
  kit.air(t + 0.05, 1.2, (_, u) => 6400 - 3500 * u, 3, (x) => 0.1 * v * Math.exp(-x / 0.4) * (0.5 + 0.5 * sin1(x * 31)), { wet: 0.4, pan: (x) => 0.7 * sin1(x * 1.3) });
}

/** A round, rubbery burst, then the balls whirl past. More balls, more passes per beat. */
function ring(kit: Kit, e: SongFx): void {
  const { t, dur: d, value: n, style = 'raw' } = e;
  const v = e.vel * 1.5;
  const plain = style === 'flat' || style === 'vector';
  const wet = plain ? 0 : 0.22;
  kit.tone(t, 0.5, (x) => 92 * (1 + 1.7 * Math.exp(-x / 0.025) + 0.5 * Math.exp(-x / 0.11) * Math.cos(x * 82)), (x) => 0.62 * v * Math.exp(-x / 0.13), { push: plain ? undefined : 1.9, wet: wet * 0.4 });
  kit.tone(t, 0.3, (x) => 370 * (1 + 0.9 * Math.exp(-x / 0.03) + 0.3 * Math.exp(-x / 0.09) * Math.cos(x * 82)), (x) => 0.24 * v * Math.exp(-x / 0.07), { shape: plain ? 2 : 0, lp: plain ? () => 2600 : undefined, wet });
  if (!plain) kit.air(t, 0.25, (x) => 2400 * Math.exp(-x / 0.06) + 500, 1.2, (x) => 0.45 * v * Math.exp(-x / 0.045), { wet });
  const spin = 2 / BAR; // one turn in half a bar, so n balls pass n/8 times per sixteenth
  const each = (0.46 * v) / Math.sqrt(n);
  for (let k = 0; k < n; k++) {
    const ph = 0.25 + k / n;
    const note = climb(62, [0, 4, 7, 3, 8, 11, 5, 9][k % 8]);
    const swing = (x: number): number => spin * x * (1 + 0.35 * (x / d)) + ph;
    kit.tone(t + 0.02, d * 1.5, (x) => mtof(note) * (1 - 0.05 * sin1(swing(x)) - 0.04 * (x / d)),
      (x, u) => each * Math.min(1, x / 0.05) * (1 - u) ** 1.3 * (0.12 + 0.88 * Math.max(0, sin1(swing(x) + 0.25)) ** 3),
      { fm: plain ? undefined : [1, 0.22], shape: plain ? 1 : 0, lp: plain ? () => 2800 : undefined, pan: (x) => 0.95 * sin1(swing(x)), wet });
  }
}

/** One missile of a salvo. The song decides how many and how tightly packed. */
function swarm(kit: Kit, e: SongFx): void {
  const { t, note = 74, pan, style = 'raw' } = e;
  const v = e.vel * 1.8;
  const plain = style === 'flat' || style === 'vector';
  const wet = plain ? 0 : 0.28;
  kit.tone(t, 0.07, (x) => 88 + 190 * Math.exp(-x / 0.01), (x) => 0.36 * v * Math.exp(-x / 0.018), { push: 1.8, pan: () => pan * 0.5, wet: 0 });
  kit.air(t, 0.11, (x) => 5200 * Math.exp(-x / 0.05) + 900, 1.1, (x) => 0.5 * v * Math.exp(-x / 0.022), { pan: () => pan, wet });
  // Each trail hunts: it overshoots, corrects, and overshoots the other way.
  const hunt = 5 + ((note * 7) % 5) * 0.8;
  kit.tone(t + 0.02, e.dur, (x, u) => mtof(note) * 2 ** ((5 * Math.sin(Math.PI * u) - 6 * u * u + 1.4 * sin1(hunt * x)) / 12),
    (_, u) => 0.13 * v * Math.min(1, u * 9) * (1 - u) ** 1.2, { shape: 1, lp: (_, u) => 2700 - 1300 * u, pan: (x, u) => clamp(pan * (1 - 1.6 * u) + 0.35 * sin1(hunt * x * 0.5), -0.95, 0.95), wet });
  if (!plain) kit.air(t + 0.02, e.dur, (_, u) => 3000 - 1500 * u, 1.4, (_, u) => 0.09 * v * (1 - u), { pan: (_, u) => pan * (1 - 1.6 * u), wet });
}

/** The mine twisting into a cable: strands that slip and catch, faster and tighter up to the first slam. */
function winding(kit: Kit, e: SongFx): void {
  const { t, dur: d, vel: v, note = 51 } = e;
  // Slip and catch, from eight to forty a second.
  const slips = (x: number): number => 8 * x + (16 * x * x) / d;
  // It lets go 40 ms early: a gap you do not notice, but the first slam does.
  const hold = (u: number): number => 1 - smooth(0.9, 0.955, u);
  const grip = (x: number): number => Math.exp(-(slips(x) - Math.floor(slips(x))) * 3.2);
  for (const s of [-1, 1]) {
    kit.tone(t, d, (x, u) => mtof(note - 12) * 2 ** (u ** 1.6 + s * 0.012) * (1 + 0.02 * grip(x)), (x, u) => 0.17 * v * hold(u) * (0.12 + 0.88 * u ** 1.5) * (0.35 + 0.65 * grip(x)),
      { shape: 1, push: 3, lp: (_, u) => 320 + 2300 * u * u, pan: (_, u) => s * 0.85 * (1 - u) * Math.cos(u * 9), wet: 0.18 });
    kit.air(t, d, (x, u) => 700 + 2600 * u + 500 * grip(x), 5, (x, u) => 0.5 * v * hold(u) * u ** 1.3 * grip(x), { push: 1.8, pan: (_, u) => s * 0.9 * (1 - u) * Math.cos(u * 9 + 1), wet: 0.25 });
  }
  // Steel under load starts to sing on the note the first slam lands on.
  kit.tone(t, d, (_, u) => mtof(note + 24) * 2 ** ((-5 * (1 - u) ** 1.4) / 12), (x, u) => 0.07 * v * hold(u) * u ** 2.2 * (0.6 + 0.4 * grip(x)), { fm: [1.41, 0.3], wet: 0.4 });
}

/** A section of corridor clamps onto the hull. value 1..6: every one heavier and brighter, the last one final. */
function clampDown(kit: Kit, e: SongFx): void {
  const { t, vel: v, value: k, pan, note = 75 } = e;
  const b = (k - 1) / 5;
  const last = k === 6;
  const ring = last ? 0.34 : 0.16 + 0.1 * b; // choked, so the gap before the power-up stays empty
  kit.boom(t, 150 + 90 * b, 66 - 20 * b, 0.045 + 0.03 * b + (last ? 0.03 : 0), (0.5 + 0.35 * b) * v, 0.06, 2 + 1.2 * b);
  kit.hit(t, 'door', note - 36, (0.42 + 0.2 * b) * v, pan * 0.5, 0.14, ring * 1.3);
  kit.hit(t, 'clank', note - 12, (0.26 + 0.1 * b) * v, pan, 0.18, ring);
  kit.hit(t + 0.002, 'anvil', note, (0.07 + 0.2 * b) * v, pan, 0.2, ring);
  kit.air(t, 0.12, (x) => (2200 + 4600 * b) * Math.exp(-x / 0.03) + 500, 0.8, (x) => (0.7 + 0.35 * b) * v * Math.exp(-x / (0.012 + 0.012 * b)), { push: 2.4, pan: () => pan, wet: 0.14 });
  // The bolts behind it, a moment later.
  kit.hit(t + 0.026, 'rail', note, 0.24 * v, pan * 1.2, 0.2, 0.1);
  if (last) {
    // Locked. The whole hull answers from both sides at once.
    kit.hit(t, 'gong', note - 24, 0.4 * v, 0, 0.2, ring);
    kit.hit(t + 0.004, 'door', note - 31, 0.4 * v, -0.6, 0.2, ring);
    kit.hit(t + 0.052, 'anvil', note - 12, 0.3 * v, -0.4, 0.2, 0.2);
    kit.boom(t + 0.052, 190, 41, 0.05, 0.4 * v, 0.05, 2.6);
  }
}

/** Our missile caught in flight: a dry crack high above the bolts, then sparks. Nothing heavy, it never arrived. */
function shotDown(kit: Kit, e: SongFx): void {
  const { t, vel: v, pan } = e;
  kit.air(t, 0.07, (x) => 7600 * Math.exp(-x / 0.03) + 2400, 0.9, (x) => 1.5 * v * Math.exp(-x / 0.009), { push: 2.6, pan: () => pan, wet: 0.2 });
  kit.tone(t, 0.06, (x) => 3400 * Math.exp(-x / 0.008) + 420, (x) => 0.4 * v * Math.exp(-x / 0.012), { push: 2, pan: () => pan, wet: 0.15 });
  kit.boom(t, 260, 120, 0.022, 0.26 * v, 0.1);
  // The tail thins out as it falls: quick sparks at first, then the odd late one.
  for (let k = 0; k < 20; k++) {
    const u = k / 20;
    const at = 0.022 + 0.42 * u ** 1.5 + 0.006 * ((k * 7) % 5);
    const side = Math.max(-0.95, Math.min(0.95, pan + 0.7 * Math.sin(k * 2.7) * (0.3 + u)));
    kit.air(t + at, 0.022, () => 2700 + ((k * 1931) % 3900), 2.6, (x) => 1.7 * v * (1 - u) ** 0.7 * Math.exp(-x / 0.005), { push: 1.6, pan: () => side, wet: 0.25 });
  }
}

/** Eyes the size of doors open in the rock. Stone first, then a stare. */
function watch(kit: Kit, e: SongFx): void {
  const { t, dur: d, vel: v } = e;
  kit.boom(t, 78, 28, 0.42, 0.7 * v, 0.3, 2.2);
  kit.hit(t, 'door', 31, 0.42 * v, 0, 0.5);
  for (const s of [-1, 1]) {
    // Two lids of rock dragged apart, one to each side.
    kit.air(t, 1.15, (x, u) => 210 + 260 * u + 60 * sin1(x * 9), 2.2, (x, u) => 0.75 * v * Math.sin(Math.PI * u ** 0.6) * (0.55 + 0.45 * sin1(x * 23 + (s > 0 ? 0.4 : 0))), { push: 2.4, pan: (_, u) => s * (0.15 + 0.8 * u), wet: 0.35 });
    // And what is behind them follows us from wall to wall.
    [62, 69, 75].forEach((note, k) => kit.tone(t + 0.35, d - 0.35, (x) => mtof(note) * (1 + s * 0.0022 + 0.002 * sin1(x * (0.7 + k * 0.2))),
      (_, u) => 0.05 * v * smooth(0, 0.16, u) * (1 - smooth(0.82, 1, u)), { fm: [3, 0.12], pan: (x) => clamp(s * 0.35 + 0.6 * sin1((x / d) * 1.5), -0.95, 0.95), wet: 0.5 }));
  }
  kit.rubble(t + 0.05, 0.9, 0.34 * v, 0.4);
}

/** The world hits the brake. The mix stage plays this first fifth of a second for the whole of bullet time. */
function brake(kit: Kit, e: SongFx): void {
  const { t, vel: v } = e;
  kit.tone(t, 0.21, (x) => 760 * Math.exp(-x / 0.07) + 150, (x) => 0.4 * v * Math.min(1, x / 0.004) * (1 - x / 0.21) ** 0.6, { shape: 1, push: 2, lp: (x) => 4200 - 9000 * x, wet: 0 });
  kit.air(t, 0.21, (x) => 5200 - 14000 * x, 1.3, (x) => 0.4 * v * (1 - x / 0.21), { wet: 0, pan: (x) => 0.7 * sin1(x * 4) });
}

function play(kit: Kit, e: SongFx): void {
  switch (e.kind) {
    case 'laser': laser(kit, e); break;
    case 'beam': beam(kit, e); break;
    case 'arm': arm(kit, e); break;
    case 'armlock': armLock(kit, e); break;
    case 'charge': charge(kit, e); break;
    case 'plasma': plasma(kit, e); break;
    case 'plasmahit': plasmaHit(kit, e); break;
    case 'plasmaburst': ring(kit, e); break;
    case 'salvo': swarm(kit, e); break;
    case 'missile': kit.missile(e); break;
    case 'watch': watch(kit, e); break;
    case 'shotdown': shotDown(kit, e); break;
    case 'winding': winding(kit, e); break;
    case 'clamp': clampDown(kit, e); break;
    case 'slow': brake(kit, e); break;
    case 'target':
      // Two short tones a fifth apart. The song places the ticks closer and closer together.
      kit.tone(e.t, 0.05, () => mtof(e.note!), (x) => 0.2 * e.vel * (x < 0.04 ? 1 : 0.3), { shape: 2, lp: () => 4200, pan: () => e.pan, wet: 0.25 });
      kit.tone(e.t + 0.012, 0.045, () => mtof(climb(e.note!, -4)), () => 0.12 * e.vel, { shape: 2, lp: () => 2600, pan: () => -e.pan, wet: 0.25 });
      break;
    default: throw new Error(`No weapon sound for "${e.kind}"`);
  }
}

/** Dry render of a few events into a short buffer that starts at sample `origin`. The tests use this. */
export function renderDry(events: readonly SongFx[], origin: number, len: number): Stereo {
  const kit = makeKit(9000, origin, len);
  for (const e of events) play(kit, e);
  return kit.out;
}

/** Drum hits as they are finally heard, folded bars included. Weapons give way to them. */
const drums = [
  ...score.lanes.kick.events.map((e) => ({ s: S(e.t), v: e.vel })),
  ...score.lanes.snare.events.filter((e) => e.vel > 0.5).map((e) => ({ s: S(e.t), v: e.vel })),
].sort((a, b) => a.s - b.s);

export function renderWeapons(): Stereo {
  const kit = makeKit(9000, 0, FULL);
  for (const e of song.fx) if (e.direct && e.kind !== 'shotdown') play(kit, e);
  const { out, send } = kit;
  rooms(send, out);
  const duck = new Ducker(drums, 0.6, 0.045);
  for (let i = 0; i < FULL; i++) {
    const g = duck.at(i);
    out.L[i] *= g; out.R[i] *= g;
  }
  // The one shot that lands on a snare and is over at once. Ducked, it would never be heard.
  for (const e of song.fx) {
    if (e.kind !== 'shotdown') continue;
    const at = S(e.t);
    const crack = renderDry([e], at, SR);
    for (let i = 0; i < SR; i++) { out.L[at + i] += crack.L[i]; out.R[at + i] += crack.R[i]; }
  }
  return foldTail(out);
}
