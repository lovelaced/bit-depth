// The song. 192 bars at 160 BPM over a D root, written as data.
// Until bar 176 no pitched part uses E natural or F sharp. Those two notes are what makes the
// exit sound like the sun coming up, so nothing is allowed to spend them early.
import { Rng, clamp, curve } from '../audio/dsp.ts';
import { degree } from '../audio/scale.ts';
import {
  acidPattern, chops, n, st, steps,
  type AcidEv, type ChopEv, type Edit, type FxEv, type HitEv, type HitKind, type KickEv, type KickKind,
  type MetalEv, type MetalKind, type NoteEv,
} from './parts.ts';
import { PICKUP, markers } from './markers.ts';

export const MOTIF_STEPS = [0, 3, 6, 10, 12] as const;
export const MOTIF_MINE = ['D4', 'Eb4', 'A4', 'G4', 'Eb4'].map(n);
export const MOTIF_EXIT = ['D4', 'E4', 'A4', 'F#4', 'D4'].map(n);

export type BeepVoice = 'lead' | 'arp' | 'bass' | 'kick' | 'snare' | 'hat' | 'pixel';
export interface BeepEv { t: number; dur: number; voice: BeepVoice; note: number; to: number; vel: number }

/** What is left of the renderer changes how the guns sound. */
export type Style = 'raw' | 'fold' | 'slam' | 'flat' | 'vector';
export interface SongFx extends FxEv {
  /** Played on the weapons bus, which the folded bars do not touch. */
  direct?: boolean;
  accent?: boolean;
  style?: Style;
  /** How close a shot comes, 0..1. */
  near?: number;
  /** Velocity on the lane, when it is not the same as `vel`: how loud the start of it is. */
  heard?: number;
}
/** Turns the level of a shot's loudest 50 ms, in dB, into a lane velocity. The tests hold the weapons to this. */
export const heardVel = (level: number): number => clamp((level + 24) / 22, 0.05, 1);

export interface Song {
  kicks: KickEv[]; chops: ChopEv[]; hits: HitEv[]; metals: MetalEv[]; acids: AcidEv[]; subs: NoteEv[];
  leads: NoteEv[]; chords: NoteEv[]; fx: SongFx[]; edits: Edit[]; beeps: BeepEv[];
}

function build(): Song {
  const s: Song = { kicks: [], chops: [], hits: [], metals: [], acids: [], subs: [], leads: [], chords: [], fx: [], edits: [], beeps: [] };
  const rng = new Rng(1993);

  const kick = (bar: number, list: readonly (number | readonly [number, number])[], kind: KickKind, drive = 0.3, tune = 0): void => {
    for (const k of list) {
      const [step, vel] = typeof k === 'number' ? [k, 1] : k;
      s.kicks.push({ t: st(bar, step), vel, kind, drive, tune });
    }
  };
  const hit = (bar: number, step: number, kind: HitKind, vel = 1, pan = 0, send = 0.1): void => {
    s.hits.push({ t: st(bar, step), kind, vel, pan, send });
  };
  const metal = (bar: number, step: number, kind: MetalKind, note: number, vel = 1, pan = 0, send = 0.4): void => {
    s.metals.push({ t: st(bar, step), kind, note, vel, pan, send });
  };
  const chop = (bar: number, src: string, o: Partial<ChopEv> = {}): void => {
    for (const c of chops(src).steps) {
      s.chops.push({
        t: st(bar, c.at), src: c.src, step: c.step, len: c.len, rev: c.rev, semis: c.semis + (o.semis ?? 0),
        vel: c.vel * (o.vel ?? 1), pan: o.pan ?? 0, lp: o.lp ?? 20000, hp: o.hp ?? 20, send: o.send ?? 0.08,
      });
    }
  };
  const acid = (bar: number, pattern: string, o: Partial<AcidEv> & { transpose?: number; from?: number; to?: number } = {}): void => {
    for (const a of acidPattern(pattern).steps) {
      if (a.step < (o.from ?? 0) || a.step >= (o.to ?? 999)) continue;
      const where = bar + a.step / 16;
      s.acids.push({
        t: st(bar, a.step), dur: steps(a.len), note: a.note + (o.transpose ?? 0), accent: a.accent, slide: a.slide,
        voice: o.voice ?? 0, wave: o.wave ?? 0, open: o.open ?? acidOpen(where), res: o.res ?? acidRes(where),
        env: o.env ?? 0.5, decay: o.decay ?? 0.22, drive: o.drive ?? 0.4, vel: o.vel ?? 1, bend: o.bend ?? 0, send: o.send ?? 0.25,
      });
    }
  };
  const sub = (bar: number, step: number, len: number, note: string, vel = 1, to = note): void => {
    s.subs.push({ t: st(bar, step), dur: steps(len), note: n(note), vel, kind: 'sub', value: 0, to: n(to) });
  };
  const lead = (bar: number, step: number, len: number, note: number, kind: string, vel = 1, value = 0.5, to = note): void => {
    s.leads.push({ t: st(bar, step), dur: steps(len), note, vel, kind, value, to });
  };
  const chord = (bar: number, step: number, len: number, names: string, kind: string, vel = 1, value = 0.5): void => {
    for (const name of names.split(' ')) s.chords.push({ t: st(bar, step), dur: steps(len), note: n(name), vel, kind, value, to: n(name) });
  };
  const fx = (bar: number, kind: string, dur: number, vel = 1, value = 0, pan = 0): void => {
    s.fx.push({ t: st(bar), dur: steps(dur * 16), kind, vel, value, pan });
  };

  // ---------------------------------------------------------------- Scene 1: Descent, bars 0-23
  // Half-time machine grind. The motif is only ever heard as something being struck far away.
  const far = (bar: number, vel: number, send: number, drop = 12): void =>
    MOTIF_STEPS.forEach((p, i) => metal(bar, p, 'clank', MOTIF_MINE[i] - drop, vel * (i === 2 ? 1 : 0.8), i % 2 ? 0.35 : -0.35, send));
  far(1, 0.28, 1.0);
  far(3, 0.36, 0.95);
  for (let b = 4; b < 24; b++) {
    if (b < 8) kick(b, [0], 'mine');
    else if (b < 16) kick(b, b % 2 ? [0, [10, 0.7]] : [0, [7, 0.5], [10, 0.7]], 'mine');
    else if (b < 23) kick(b, [0, [6, 0.6], [10, 0.85]], 'mine', 0.45);
    else kick(b, [0, [3, 0.6], [6, 0.8]], 'mine', 0.5);
    // The slab: a half-time backbeat made of a steel plate and a wall of noise.
    if (b !== 23) hit(b, 8, 'slab', b < 8 ? 0.7 : 0.95, 0, 0.5);
    if (b !== 23) metal(b, 8, 'anvil', n('D3') + (b % 4 === 3 ? 1 : 0), 0.6, 0.1, 0.45);
    if (b >= 6 && b < 23) for (const p of b % 2 ? [3, 5, 11, 14] : [2, 6, 11, 13]) metal(b, p, 'rail', n('A4') + (p % 5), 0.24 + 0.1 * rng.uni(), p % 4 < 2 ? -0.6 : 0.6, 0.3);
    if (b >= 12 && b < 23) for (let p = 0; p < 16; p += 2) hit(b, p, 'steam', p % 4 === 2 ? 0.5 : 0.22, p % 8 < 4 ? -0.4 : 0.4, 0.2);
    if (b % 4 === 1 || (b >= 16 && b % 2 === 1 && b < 23)) far(b, b < 12 ? 0.42 : 0.5, 0.7, b >= 16 ? 0 : 12);
    if (b % 4 === 2) metal(b, 13, 'chain', n('D5'), 0.35, 0.5, 0.5);
    // Drills chew in the rhythm of the motif.
    if (b >= 16 && b < 23) {
      MOTIF_STEPS.forEach((p, i) => fxAt(b, p, 'drill', i === 2 ? 3 : 2, 0.45 + 0.03 * (b - 16), MOTIF_MINE[i] - 24, b % 2 ? 0.3 : -0.3));
    }
    if (b < 8) sub(b, 0, 7, 'D1', 0.75);
    else if (b % 4 === 3) { sub(b, 0, 5, 'D1', 0.9); sub(b, 10, 5, 'Eb1', 0.9, 'D1'); }
    else { sub(b, 0, 6, 'D1', 0.9); sub(b, 10, 4, 'D1', 0.7); }
  }
  function fxAt(bar: number, step: number, kind: string, len: number, vel: number, value: number, pan = 0): void {
    s.fx.push({ t: st(bar, step), dur: steps(len), kind, vel, value, pan });
  }
  // The two tones each access lock answers with. Blue and yellow open upwards. Red falls a tritone.
  const LOCKS: Record<number, readonly [string, string]> = { 2: ['D5', 'A5'], 3: ['Eb5', 'Bb5'], 4: ['A5', 'Eb5'] };
  for (const d of markers('door')) {
    const lock = LOCKS[d.value];
    if (lock) {
      // Lock release on the two sixteenths before the downbeat, then a longer and heavier door.
      lock.forEach((name, i) => s.fx.push({ t: st(d.bar, i - 2), dur: steps(1), kind: 'lock', vel: 0.5, value: d.value, pan: i ? 0.25 : -0.25, note: n(name) }));
      metal(d.bar, 0, 'door', n('A1'), 1.15, 0, 0.8);
      metal(d.bar, 0, 'gong', n('D2'), 0.4, 0, 0.7);
      fx(d.bar, 'hydraulic', 0.9, 0.85, d.value);
      fx(d.bar + 0.5, 'doorslam', 0.4, 0.95, d.value);
      continue;
    }
    metal(d.bar, 0, 'door', n('D2'), d.bar < 24 ? 0.9 : 0.7, 0, 0.75);
    fx(d.bar, 'servo', 0.42, 0.55, 0, 0.1);
    fx(d.bar + 0.4375, 'doorstop', 0.12, 0.6, 0, -0.1);
  }
  // Pickups. The three keys spell the first three notes of the motif, one door at a time.
  // From scene 3 they land on kicks, take their pitch from the acid motif, and slowly go bad.
  const KEYS: Record<number, string> = { [PICKUP.KEY_BLUE]: 'D6', [PICKUP.KEY_YELLOW]: 'Eb6', [PICKUP.KEY_RED]: 'A6' };
  const KINDS: Record<number, readonly [string, string]> = { [PICKUP.ENERGY]: ['energy', 'D5'], [PICKUP.SHIELD]: ['shield', 'A4'], [PICKUP.MISSILES]: ['ammo', 'G5'] };
  let infected = 0;
  for (const p of markers('pickup')) {
    const warp = p.bar < 40 ? 0 : clamp(0.12 + (p.bar - 40) / 36, 0, 1);
    const [kind, name] = KINDS[p.value] ?? ['key', KEYS[p.value]];
    const note = warp > 0 ? MOTIF_MINE[infected++ % 5] + (kind === 'shield' ? 0 : 12) : n(name);
    s.fx.push({
      t: st(p.bar), dur: steps(4), kind, vel: p.bar < 24 ? (kind === 'key' ? 0.5 : 0.36) : p.bar < 40 ? 0.34 : 0.5 + 0.2 * warp,
      value: p.value, pan: warp > 0 ? (infected % 2 ? 0.35 : -0.35) : 0, note, warp,
    });
  }
  // Bar 23: the machine stumbles and stops so the acid can enter alone.
  [8, 9, 10, 12, 13].forEach((p, i) => metal(23, p, 'anvil', n('D3') + i, 0.5 + i * 0.08, i % 2 ? 0.4 : -0.4, 0.6));
  fx(23.75, 'suck', 0.25, 0.5);

  // ---------------------------------------------------------- Scene 2: First contact, bars 24-39
  const LONE = 'D3! . . Eb3 . . A3! . . . G3 . Eb3 . . .';
  for (let b = 24; b < 39; b++) {
    if (b === 32) {
      // One long breath: a single held note swells and settles, and nothing else plays.
      s.acids.push({ t: st(32), dur: steps(15), note: n('D3'), accent: false, slide: false, voice: 0, wave: 0, open: 0.16, res: 0.62, env: 0, decay: 1, drive: 0.3, vel: 0.9, bend: 0, send: 0.6 });
      fx(32, 'breath', 1, 0.8);
      continue;
    }
    const after = b > 32;
    acid(b, LONE, { bend: after ? -0.14 : 0, res: 0.66, env: 0.42, decay: 0.26, drive: 0.25, send: 0.55 });
    if (b % 4 === 3 && b !== 31) acid(b, '. . . . . . . . . . . . . . F3 D3', { bend: after ? -0.14 : 0, vel: 0.7, send: 0.55 });
    if (b >= 25) kick(b, after ? [0, [10, 0.5]] : [0], 'mine', 0.3);
    if (b >= 28 && b !== 31) hit(b, 8, 'slab', 0.55, 0, 0.55);
    if (b >= 28) for (const p of [2, 6, 10, 14]) hit(b, p, 'tick', 0.3, p % 8 === 2 ? -0.5 : 0.5, 0.25);
    if (b >= 26) sub(b, 0, 6, 'D1', 0.65);
    if (after && b % 2 === 0) sub(b, 12, 3, 'Eb1', 0.5);
  }
  for (const p of [8, 10, 12, 13, 14, 15]) hit(38, p, 'roll', 0.25 + (p - 8) * 0.06, 0, 0.3);
  fx(39, 'powerdown', 0.5, 1);
  fx(39.0, 'relay', 0.05, 0.9);
  [0.36, 0.41, 0.45].forEach((o, i) => fx(39 + o, 'tube', 0.03, 0.4 + 0.15 * i, i, i - 1));
  fx(39.5, 'relight', 0.5, 1);
  fx(39.5, 'riser', 0.5, 0.8);

  // -------------------------------------------------------------- Scene 3: Infection, bars 40-71
  const P1 = [
    'D2! . D3 Eb3! . D2 A3!~ G3 . D2 G3! . Eb3! D2 . D3',
    'D2! D2 . Eb3! . D3 A3! . D2~ D3 G3! . Eb3!~ D3 C3 .',
    'D2! . D3 Eb3! . D2 A3!~ Bb3 . A3 G3! . Eb3! . F3~ D3',
    'D2! D2 . Eb3! . D3 A3! . D2~ D3 G3! F3 Eb3!~ D3 C3~ D3',
  ];
  const P2 = [
    'D2! D3 D2 Eb3! D2 D3 A3!~ D4 D2 D3 G3! G2 Eb3!~ D3 D2 C3',
    'D2! D3 . Eb3! D2 F3 A3! A2~ A3 . G3! F3 Eb3! D2 D4!~ D3',
    'D2! D3 D2 Eb3! D2 D3 A3!~ D4 C4 D3 G3! G2 Eb3!~ F3 D2 D3',
    'D2! D3 . Eb3! D2 F3 A3! Bb3~ A3 . G3! F3 Eb3! Eb4~ D4! C4',
  ];
  const P3 = [
    'D3!~ D4 D2 Eb3!~ Eb4 D2 A3!~ A4 A3 D2 G3!~ G4 Eb3!~ D3 D4~ D2',
    'D3! D2 D4~ Eb3! D2 D3 A3!~ Bb3 A3 D2 G3! D2 Eb3!~ D3 F3~ D3',
  ];
  const ANSWER = [
    '. . . . . . . . D4! . Eb4! . . A4!~ G4 Eb4',
    '. . . . . . . . A4!~ G4 . Eb4! . F4~ Eb4 D4',
  ];
  const mineBar = (b: number, level: 0 | 1 | 2): void => {
    kick(b, [0, 4, 8, 12], 'acid', 0.35 + level * 0.12);
    for (const p of [2, 6, 10, 14]) hit(b, p, 'open', 0.55 + level * 0.1, 0.12, 0.1);
    for (let p = 0; p < 16; p++) if (p % 4 !== 2) hit(b, p, 'hat', (p % 4 === 0 ? 0.22 : 0.36) + 0.12 * rng.uni(), p % 2 ? -0.3 : 0.3, 0.06);
    if (level > 0) for (const p of [4, 12]) hit(b, p, 'clap', 0.8, 0, 0.28);
    // Rolling sub in the gaps between kicks.
    const root = b % 8 === 7 ? 'Eb1' : b % 8 === 6 && level === 2 ? 'F1' : 'D1';
    for (const q of [0, 4, 8, 12]) { sub(b, q + 2, 1.6, root, 0.85); if (level > 0) sub(b, q + 3.5, 0.5, root, 0.5); }
  };
  for (let b = 40; b < 64; b++) {
    const level = b < 48 ? 0 : b < 56 ? 1 : 2;
    if (b === 47 || b === 55 || b === 63) {
      kick(b, b === 63 ? [0, 4, [8, 0.8], [10, 0.8], [12, 0.9], [13, 0.9], [14, 1]] : [0, 4], 'acid', 0.5);
      for (const p of [8, 10, 11, 12, 13, 14, 15]) hit(b, p, 'roll', 0.3 + (p - 8) * 0.07, (p % 3) * 0.3 - 0.3, 0.2);
      for (const p of [2, 6]) hit(b, p, 'open', 0.6, 0.12, 0.1);
      sub(b, 0, 7, 'D1', 0.9, b === 63 ? 'Eb1' : 'D1');
      fx(b + 0.5, 'riser', 0.5, b === 63 ? 1 : 0.6);
    } else mineBar(b, level);
    acid(b, level === 0 ? P1[b % 4] : level === 1 ? P2[b % 4] : P3[b % 2], { drive: 0.35 + level * 0.15, env: 0.5 + level * 0.08 });
    if (level === 2) acid(b, ANSWER[(b >> 1) % 2], { voice: 1, wave: 1, vel: 0.62, open: 0.5 + (b - 56) * 0.03, res: 0.7, drive: 0.5, send: 0.5 });
    // Broken beats creep in under the straight kick.
    if (b >= 52 && b !== 55 && b !== 63) chop(b, b % 2 ? 'C16:4 C4:4 C24:4 C12:4' : 'C0:4 C4:4 C8:4 C12:4', { hp: level === 2 ? 260 : 700, vel: level === 2 ? 0.7 : 0.45 });
    if (b % 8 === 0) hit(b, 0, 'crash', 0.6, -0.2, 0.3);
  }
  for (const m of markers('blink')) fx(m.bar, 'blink', 0.2, 0.7, 0, 0.2);
  // Bars 64-71: one arrangement seen as two places. Same chords, same notes, different world.
  const CAVERN = ['D3 A3 D4 F4 C5', 'Eb3 Bb3 D4 G4 C5', 'D3 A3 C4 F4 A4', 'C3 G3 Eb4 G4 Bb4'];
  const cavernBar = (b: number, i: number, vel = 1): void => {
    kick(b, [0, [10, 0.7]], 'tom', 0.1);
    chord(b, 0, 16, CAVERN[i % 4], 'choir', vel, 0.6);
    MOTIF_STEPS.forEach((p, k) => metal(b, p, 'glass', MOTIF_MINE[k] + 12, 0.34 * vel, k % 2 ? 0.7 : -0.7, 0.9));
    sub(b, 0, 14, i % 4 === 1 ? 'Eb1' : i % 4 === 3 ? 'C1' : 'D1', 0.8);
    chop(b, i % 2 ? 'B0:4r B4:4 _:4 B12:4' : 'B0:2 _:2 B4:4 _:2 B10:2 B12:4', { lp: 5200, vel: 0.4, send: 0.6 });
  };
  const slam = (b: number): void => {
    mineBar(b, 2);
    acid(b, P3[b % 2], { drive: 0.7, env: 0.65 });
    chop(b, 'A0:4 A4:4 A8:4 A12:4', { hp: 200, vel: 0.75 });
    hit(b, 0, 'crash', 0.7, 0.2, 0.25);
  };
  kick(64, [0, 4, 8, 12], 'acid', 0.5);
  acid(64, P3[0], { vel: 0.85, send: 0.5 });
  acid(65, P3[1], { vel: 0.5, send: 0.9, open: 0.35 });
  chord(64, 0, 32, 'D3 A3 D4 F4', 'choir', 0.7, 0.4);
  kick(65, [0, [8, 0.7]], 'tom', 0.1);
  sub(64, 0, 14, 'D1', 0.8); sub(65, 0, 14, 'D1', 0.8);
  fx(64, 'dissolve', 2, 0.8, 1);
  cavernBar(66, 0); cavernBar(67, 1);
  slam(68); cavernBar(69, 2); slam(70); cavernBar(71, 3);
  for (const m of markers('worlds')) if (m.bar >= 68) fx(m.bar, 'swap', 0.25, 0.8, m.value);

  // ------------------------------------------------------ Scene 4: Geometry gives up, bars 72-95
  // Three against four. The acid counts in fives, the kick in sixes, the breaks run backwards.
  const FIVES = [n('D3'), n('Eb3'), n('A3'), n('G3'), n('Eb3')];
  let k5 = 0;
  for (let b = 72; b < 80; b++) {
    const base = ((b - 72) % 4) * 16;
    const ks: number[] = [];
    for (let p = 0; p < 16; p++) if ((base + p) % 6 === 0) ks.push(p);
    kick(b, ks, 'acid', 0.45);
    chop(b, ['A4:4r A0:4r _:2 A12:4r A8:2', 'C8:3r C0:3r C12:4r A4:4 C0:2r', 'B4:4r B12:4r A0:2 A4:4r _:2', 'C0:4r C4:2 C4:2r C12:3r C8:3r A12:2'][b % 4], { vel: 0.85, send: 0.25 });
    for (let p = 0; p < 16; p++) {
      if ((base + p) % 3 !== 0) continue;
      const note = FIVES[k5 % 5] + (k5 % 10 >= 5 ? 12 : 0);
      s.acids.push({ t: st(b, p), dur: steps(1.6), note, accent: k5 % 5 === 0 || k5 % 5 === 2, slide: false, voice: 0, wave: 1, open: 0.42 + 0.2 * Math.sin(b * 1.3), res: 0.74, env: 0.5, decay: 0.16, drive: 0.4, vel: 0.85, bend: 0, send: 0.6 });
      k5++;
    }
    sub(b, 0, 7, b % 4 === 3 ? 'Eb1' : 'D1', 0.8); sub(b, 9, 6, b % 4 === 1 ? 'F1' : 'D1', 0.7, b % 4 === 3 ? 'D1' : 'C1');
    if (b % 2 === 0) hit(b, 0, 'ride', 0.4, 0.3, 0.2);
  }
  fx(72, 'twist', 8, 0.7);
  // Three rooms, 40 sixteenths each.
  // Flooded.
  for (let i = 0; i < 40; i += 8) { kick(80, [[i, 0.9]], 'acid', 0.2); sub(80, i, 6, i === 32 ? 'Eb1' : 'D1', 0.9); }
  chop(80, 'A0:4 A4:4 A8:4 A12:4 B0:4 B4:4 B8:4 B12:4 A20:4 A24:4', { vel: 0.9, send: 0.4 });
  [0, 3, 6, 10, 12, 20, 23, 26, 30, 32].forEach((p, i) => { lead(80, p, 5, MOTIF_MINE[i % 5] - 12, 'sonar', 0.6); });
  for (let i = 0; i < 14; i++) fxAt(80, rng.range(0, 38), 'bubble', 2, 0.35 + 0.3 * rng.uni(), rng.range(300, 900), rng.bi() * 0.8);
  // Frozen.
  [0, 3, 6, 10, 12, 16, 19, 22, 26, 28, 32, 35, 38].forEach((p, i) => { metal(82.5, p, 'glass', MOTIF_MINE[i % 5] + 24, 0.6, i % 2 ? 0.7 : -0.7, 0.9); });
  for (let p = 0; p < 40; p++) if (p % 5 !== 3) hit(82.5, p, 'tick', p % 4 === 0 ? 0.5 : 0.25, p % 2 ? 0.8 : -0.8, 0.5);
  for (const p of [8, 24]) hit(82.5, p, 'clap', 0.5, 0, 0.8);
  chord(82.5, 0, 38, 'D5 Eb5 A5', 'ice', 0.5, 0.8);
  sub(82.5, 0, 30, 'D1', 0.5);
  // Upside down. Played forwards here, then turned around by the edits below.
  for (let i = 0; i < 40; i += 4) kick(85, [i], 'acid', 0.5);
  chop(85, 'A0:4 A4:4 A8:4 A12:4 A16:4 A20:4 A24:4 A28:4 C0:4 C4:4', { vel: 1 });
  MOTIF_STEPS.forEach((p, i) => { for (const o of [0, 20]) lead(85, p + o, 3, MOTIF_MINE[i], 'organ', 0.6); });
  sub(85, 0, 18, 'D1', 0.9); sub(85, 20, 18, 'Eb1', 0.9);
  s.edits.push({ dst: 85, src: 85, len: 1.25, rev: true }, { dst: 86.25, src: 86.25, len: 1.25, rev: true });
  fx(87.5, 'swap', 0.5, 0.9);
  hit(87.5, 0, 'crash', 0.7, 0, 0.6);
  // The automap: phosphor blips that turn out to be drawing our own ship.
  const net = ['D5', 'A5', 'Eb5', 'G5', 'D6', 'C6', 'Bb5', 'A5'].map(n);
  // After the last slam everything holds its breath until the ship powers up on 92.
  const HUSH = 91.4;
  for (let b = 88; b < 92; b++) {
    for (let p = 0; p < 16; p++) {
      const on = b < 90 ? p % 3 === 0 : p % 2 === 0 || p % 5 === 0;
      const vel = on ? 0.3 + 0.2 * rng.uni() : 0;
      if (on && b + p / 16 < HUSH) lead(b, p, 1.2, net[(p * 5 + b * 3) % 8], 'blip', vel, (p % 7) / 7);
    }
    for (const p of [0, 8]) if (b + p / 16 < HUSH) hit(b, p, 'tick', 0.4, 0, 0.7);
    // The sub leaves before the slams, which bring their own low end.
    if (b < 91) sub(b, 0, b === 90 ? 11 : 15, 'D1', 0.55);
  }
  chord(90, 0, 21, 'D3 A3 Eb4', 'choir', 0.45, 0.2);
  // It powers up, we go in through its canopy, and there is another one inside. And another.
  for (const m of markers('eyes')) { fx(m.bar, 'eyes', 1, 1); chord(m.bar, 0, 32, 'D3 A3 D4 G4 A4', 'grid', 1, 0.6); sub(m.bar, 0, 15.5, 'D1', 0.8); }
  for (const m of markers('dive')) { s.fx.push({ t: st(m.bar), dur: steps(m.dur * 16), kind: 'dive', vel: 1, value: m.value, pan: 0, heard: 0.25 }); sub(m.bar, 0, 15.5, 'D1', 0.9, 'F1'); }
  const nests = markers('nest').sort((a, b) => a.bar - b.bar);
  // The bass walks down one floor per ship, and the last step is the reactor's own note.
  const FLOORS = ['D2', 'Bb1', 'A1', 'G1', 'Eb1', 'D1'];
  nests.forEach((m, i) => {
    const len = ((nests[i + 1]?.bar ?? 96) - m.bar) * 16;
    s.fx.push({ t: st(m.bar), dur: steps(len), kind: 'nest', vel: 0.7 + 0.05 * i, value: m.value, pan: 0 });
    sub(m.bar, 0, len > 8 ? 9 : len * 0.92, FLOORS[Math.min(i, 5)], len > 8 ? 0.7 : 0.85);
  });

  // ---------------------------------------------------------------- Scene 5: Reactor, bars 96-103
  // One hum playing the motif at one note per bar, and one heartbeat.
  for (let b = 96; b < 103; b++) kick(b, [[0, 0.5], [3, 0.32]], 'heart', 0);
  [0, 1, 2, 3, 4].forEach((i) => lead(96 + i, 0, i === 4 ? 30 : 17, MOTIF_MINE[i] - 12, 'hum', 0.5));
  lead(102, 0, 16, n('D3'), 'hum', 0.4);
  fx(102, 'missile', 1, 0.45, 0, 0);
  fx(103, 'crackhit', 0.25, 1);

  // ------------------------------------------------------ Scene 6: The warship, 104-151
  const horn = (bar: number, step: number, len: number, note: string, vel = 1, to = note, throttle = 0.5): void => lead(bar, step, len, n(note), 'warhorn', vel, throttle, n(to));
  // It wakes. The motif is now a horn the size of a building, and it stops one note short.
  fx(104, 'burst', 1, 1);
  horn(104, 0, 5.6, 'D2', 1, 'D2', 0.35); horn(104, 6, 5.6, 'Eb2', 0.95, 'Eb2', 0.45);
  horn(104, 12, 7.6, 'A2', 1, 'A2', 0.8); horn(105, 4, 3.8, 'G2', 0.9, 'G2', 0.6);
  // While its weapons unfold the horn is silent. The missing note comes when they have all locked.
  horn(107, 0, 14, 'Eb2', 1.1, 'D2', 1);
  kick(104, [0, 6, 10], 'boss', 0.7); kick(105, [0, 6, 10, 14], 'boss', 0.75);
  kick(106, [0, 4, 8, 10, 12], 'boss', 0.8); kick(107, [0, 4, 8, 10, 12, 13, 14, 15], 'boss', 0.85);
  for (const b of [104, 105, 106]) hit(b, 8, 'slab', 1, 0, 0.12);
  chop(106, 'A0:4 A4:4 A8:2 A8:2 A12:4', { vel: 0.8 });
  chop(107, 'A16:4 A20:4 A28:1 A28:1 A28:1 A28:1 A28:0.5 A28:0.5 A28:0.5 A28:0.5 A28:1 A28:1', { vel: 0.95 });
  for (let b = 104; b < 108; b++) { sub(b, 0, 9, 'D1', 1); sub(b, 10, 5, b % 2 ? 'C1' : 'Eb1', 1, 'D1'); }

  // Color phase: every shockwave tears the filter open.
  const Q = [
    'D3! D3 D4!~ Eb4 D3 D3 A4!~ D3 D3 D4 G4!~ D3 Eb4! D3 F3 Eb3',
    'D3! Eb4!~ D4 Eb3! D3 D4 A3!~ A4 . A3 Bb4!~ A4 G4! Eb4 D4~ D3',
    'Eb3! Eb3 Eb4!~ D4 Eb3 Eb3 Bb4!~ Eb3 Eb3 Eb4 A4!~ Eb3 G4! Eb3 D3 Eb3',
    'C3! C4!~ C3 Eb3! C3 C4 G3!~ G4 . A3 Bb4!~ A4 G4! Eb4 D4! Eb4',
  ];
  const BOSS_CHOPS = [
    'A0:4 A4:3 A6:1 A8:2 C10:2 A12:4',
    'A0:2 A0:2 A4:4 A26:2 A8:2 A12:2 C14:2',
    'C0:4 A4:4 A7:1 A7:1 A10:2 A12:3 A12:1',
    'A16:4 A20:4 A10:2 A10:1r A10:1 A28:1 A28:1 A29:2',
  ];
  const bossBar = (b: number, i: number, o: { acidVel?: number; hats?: boolean } = {}): void => {
    kick(b, i % 4 === 3 ? [0, 4, 8, [11, 0.8], 12, [14, 0.8]] : i % 2 ? [0, 4, 8, 12, [14, 0.7]] : [0, 4, 8, 12], 'boss', 0.85);
    chop(b, BOSS_CHOPS[i % 4], { vel: 0.95, hp: 140 });
    acid(b, Q[i % 4], { vel: o.acidVel ?? 0.95, drive: 0.9, res: 0.8, env: 0.55, decay: 0.15, send: 0.18 });
    const root = i % 4 === 2 ? 'Eb1' : i % 4 === 3 ? 'C1' : 'D1';
    for (const q of [0, 4, 8, 12]) sub(b, q + 1.6, 2.2, root, 0.95);
    if (o.hats !== false) for (const p of [2, 6, 10, 14]) hit(b, p, 'open', 0.7, -0.15, 0.05);
  };
  for (let b = 108; b < 115; b++) bossBar(b, b - 108);
  horn(110, 0, 6, 'Eb2', 0.7, 'Eb2', 0.6); horn(113, 0, 7, 'D2', 0.85, 'C2', 0.8);
  // Bar 115: the guard drops, everything stops for half a bar, and the shot lands.
  kick(115, [0, 4], 'boss', 0.85); chop(115, 'A0:4 A4:3 A7:1', { vel: 1 }); acid(115, Q[1], { to: 7, vel: 1, drive: 0.95, res: 0.85 });
  sub(115, 0, 6, 'D1', 1);
  horn(115, 9, 6, 'A2', 1.05, 'D2', 1);

  // Texture phase: half speed, and the mix itself starts to run (see the smear in the mix stage).
  for (let b = 116; b < 120; b++) {
    kick(b, b % 2 ? [0, [7, 0.7]] : [0], 'boss', 0.55);
    chop(b, b % 2 ? 'A16:4-12 _:4 A20:4-12 _:4' : 'A0:4-12 _:4 A4:4-12 _:2 A14:2-12', { vel: 0.9, send: 0.4 });
    sub(b, 0, 15, ['D1', 'C1', 'Eb1', 'D1'][b - 116], 1, ['C1', 'Eb1', 'D1', 'C1'][b - 116]);
  }
  horn(116, 0, 15, 'D2', 0.95, 'C2', 0.5); horn(118, 0, 9, 'Eb2', 0.6, 'D2', 0.3);
  fx(116, 'stretch', 4, 0.7);
  // Watched from every side: hollow tones, and toms in the rhythm of the motif.
  for (let b = 120; b < 124; b++) {
    kick(b, MOTIF_STEPS.map((p, i) => [p, i === 2 ? 1 : 0.75] as const), 'tom', 0.5, 3);
    MOTIF_STEPS.forEach((p, i) => lead(b, p, i === 4 ? 4 : 3, MOTIF_MINE[i] - (b % 2 ? 0 : 12), 'stare', 0.7, i / 4));
    chord(b, 0, 16, b % 2 ? 'Eb3 G3 D4' : 'D3 F3 A3', 'choir', 0.36, 0.3);
    sub(b, 0, 14, b % 2 ? 'Eb1' : 'D1', 0.9);
    chop(b, 'C0:4r C8:4r C16:4r C24:4r', { vel: 0.5, lp: 3000, send: 0.5 });
  }
  fx(123.5, 'suck', 0.5, 0.8);
  // Storms.
  for (let b = 124; b < 127; b++) {
    fx(b, 'storm', 1, 1, 0, b % 2 ? 0.5 : -0.5);
    kick(b, [0, [6, 0.8], 10], 'boss', 0.8);
    chop(b, ['A0:4 A4:4 A8:2 C10:2 A12:4', 'C0:2 C2:2 A4:4 C8:2 C10:2 A12:3 A15:1', 'A16:4 A20:4 C22:2 C22:2r A28:4'][b - 124], { vel: 1 });
    acid(b, Q[b % 4], { vel: 0.55 + (b - 124) * 0.15, drive: 0.7, res: 0.74, send: 0.5 });
    sub(b, 0, 5, 'D1', 1); sub(b, 6, 3, 'D1', 0.9); sub(b, 10, 5, b === 126 ? 'F1' : 'Eb1', 1);
  }
  kick(127, [0, 4], 'boss', 0.8); chop(127, 'A0:4 A4:3 A4:1', { vel: 1 }); sub(127, 0, 7, 'D1', 1, 'Eb1');
  horn(127, 9, 6, 'G2', 0.95, 'D2', 0.9);

  // Geometry phase. Written straight, then folded by the edits.
  for (let b = 128; b < 134; b++) { bossBar(b, b - 128, { acidVel: 0.85 }); }
  horn(130, 0, 7, 'Eb2', 0.75, 'Eb2', 0.8);
  const E = (dst: number, src: number, len: number, rev = false): void => { s.edits.push({ dst: 128 + dst / 16, src: 128 + src / 16, len: len / 16, rev }); };
  E(8, 0, 8, true); // 128: the bar folds in half
  E(20, 16, 4, true); E(28, 24, 4, true); // 129: in quarters
  E(34, 32, 2, true); E(38, 36, 2, true); E(40, 16, 4); E(44, 16, 4, true); // 130: eighths, and an older bar shows through
  // 131 plays flat so the ear can find the floor again
  E(68, 64, 4, true); E(74, 72, 2, true); E(77, 76, 1, true); E(79, 78, 1, true); // 132: smaller and smaller
  E(88, 80, 3); E(91, 80, 3); E(94, 80, 1); E(95, 80, 0.5); E(95.5, 80, 0.5); // 133: stutter into the blast
  // 134: the blast. It rings for 0.19 s, then the mix stage freezes it until bar 138.
  chord(134, 0, 24, 'D2 A2 Eb3 G3 D4 A4', 'choir', 1.2, 1);
  horn(134, 0, 20, 'D2', 1, 'D2', 1);
  sub(134, 0, 8, 'D1', 1);
  // 138: time slams back.
  for (const b of [138, 139]) {
    kick(b, b === 138 ? [0, 3, 6, 8, 10, 12, 14] : [0, 3, 6, 8, 10, 12, 13, 14, 15], 'boss', 1);
    chop(b, b === 138 ? 'A0:3 A0:3 A4:2 A8:2 C10:2 A12:2 A14:2' : 'A16:3 A20:3 A28:2 A12:1 A12:1 A12:1 A12:1 A28:4', { vel: 1.1 });
    acid(b, Q[b === 138 ? 0 : 3], { vel: 1, drive: 1, res: 0.86, open: 0.86 });
    sub(b, 0, 15, 'D1', 1, b === 139 ? 'Eb1' : 'D1');
    if (b === 138) horn(b, 0, 7, 'D2', 0.85, 'D2', 0.9);
  }
  hit(138, 0, 'crash', 1, 0, 0.2);
  // Desperation: it strips the renderer, and the band goes with it.
  for (const b of [140, 141]) { kick(b, [0, 4, 8, 12], 'boss', 0.6); acid(b, Q[b % 2], { vel: 0.75, drive: 0.5, open: 0.5 }); chop(b, 'A0:4 A4:4 A8:4 A12:4', { lp: 1800, vel: 0.8 }); sub(b, 1.6, 12, 'D1', 0.9); }
  for (const b of [142, 143]) { kick(b, [0, 8], 'boss', 0.35); acid(b, LONE, { vel: 0.6, drive: 0.2, open: 0.26, res: 0.6, send: 0 }); sub(b, 1.6, 12, b === 143 ? 'C1' : 'D1', 0.9); }
  for (let b = 140; b < 149; b++) for (let p = 0; p < 16; p++) if (p % 4 !== 1 || b < 144) hit(b, p, 'hat', (p % 4 === 2 ? 0.7 : 0.36) * (b < 144 ? 0.8 : 1), p % 2 ? -0.4 : 0.4, 0);
  // Only hats and sub are left, and the sub is playing the motif.
  const LOW = ['D1', 'Eb1', 'A1', 'G1', 'Eb1'];
  for (const b of [144, 145, 146, 147]) MOTIF_STEPS.forEach((p, i) => sub(b, p, [2.6, 2.6, 3.6, 1.7, 3.6][i], LOW[i], 1));
  sub(148, 0, 30, 'D1', 0.9, 'C1');
  fx(150, 'finalhit', 1.5, 1);
  horn(150, 2, 14, 'A2', 1, 'D1', 0.9);
  fx(150.25, 'drain', 1.75, 1);
  fx(151, 'alarm', 1, 0.8);
  for (let p = 0; p < 16; p++) hit(151, p, 'roll', 0.2 + p * 0.05, (p % 2 ? 1 : -1) * 0.2, 0.15);
  for (const p of [8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5]) hit(151, p, 'roll', 0.3 + p * 0.03, 0, 0.1);
  kick(151, [0, [4, 0.8], 8, 10, 12, 13, 14, 15], 'jungle', 0.7);
  // ---- The weapons. All of them come from the shared marker list.
  const style = (bar: number): Style => (bar < 128 ? 'raw' : bar < 134 ? 'fold' : bar < 140 ? 'slam' : bar < 144 ? 'flat' : 'vector');
  /** Level of each weapon at full velocity, in dB, measured from the dry sound. */
  const LOUD: Record<string, number> = {
    arm: -8, beam: -14, winding: -30, watch: -3.6, slow: -10.7, charge: -40, plasma: -1.5, plasmahit: -2.5,
    plasmaburst: -3.8, salvo: -11.3, target: -13.2, missile: -7.6, shotdown: -6.6,
  };
  const fire = (bar: number, step: number, kind: string, dur: number, vel: number, value: number, o: Partial<SongFx> = {}): void => {
    const loud = kind === 'laser' ? (value === 3 ? -8.3 : -10.8) : kind === 'armlock' ? 1.7 * value - 7 : LOUD[kind];
    if (loud === undefined && o.heard === undefined) throw new Error(`No loudness for "${kind}"`);
    s.fx.push({ t: st(bar, step), dur, kind, vel, value, pan: 0, direct: true, style: style(bar), heard: o.heard ?? heardVel(loud + 20 * Math.log10(vel)), ...o });
  };
  /**
   * One line per burst, in scale steps above D. "!" marks the shots that hit hardest: mostly
   * three, three, two against the straight kick. Where bursts follow each other they answer.
   */
  const RIFFS = [
    '0! 0 0 1! 0 0 4! 3', '1! 0 0 1! 0 0 5! 4', '0! 1 2! 3 4! 5 6! 7!', // left, right, then both climb
    '-1! -1 3 1! -1 -1 4! 3', '6! 3 1 -1! 6 3 1! -1',
    '0! 0 1! 4!', // quad: the last chord is the one time stops on
    '1! 1 1 5! 1 1 4! 3',
    '7! 4 1 0! 0! 1 4 7!', '0! 4 3 1! 1! 3 4 0!', // folded bars get riffs that read the same both ways
    '-1! -1 3 -1! 1 1 4! 3',
    '0! 0 1! 1 3! 3! 4! 5!', // into the blast
    '0! 0 0 4! 0 0 5! 4', '4! 4 5 4! 1 1 0! 0',
    '0! 0 3 0! 0 3 1! 0',
    '0! 1 4! 3 1! 0 1! 4', '4! 3 1! 0', // vector: the motif, played with guns
    '0! 1 3! 4 5! 7 8! 11!', '11! 8 7! 4!',
  ];
  markers('laser').sort((a, b) => a.bar - b.bar).forEach((m, k) => {
    const riff = RIFFS[k % RIFFS.length].split(' ');
    const count = Math.round(m.dur * 16);
    const quad = m.value === 3;
    const look = style(m.bar);
    for (let i = 0; i < count; i++) {
      const tok = riff[i % riff.length];
      const accent = tok.endsWith('!');
      const near = 0.45 + (0.55 * (i + 1)) / count; // each burst walks towards us
      const loud = (accent ? 1 : quad ? 0.66 : 0.6) * (0.78 + 0.22 * near) * (look === 'flat' ? 0.8 : look === 'vector' ? 0.85 : 1);
      fire(m.bar, i, 'laser', steps(0.9), quad ? loud : loud * 0.86, m.value, { note: degree(parseInt(tok, 10), quad ? 62 : 74), accent, near });
    }
  });
  for (const m of markers('arm')) {
    // It locks on the sixth sixteenth of eight, clear of the next weapon starting to move.
    const travel = m.dur * 12;
    fire(m.bar, 0, 'arm', steps(travel), 0.7 + 0.1 * m.value, m.value);
    fire(m.bar, travel, 'armlock', steps(4), 0.7 + 0.1 * m.value, m.value);
  }
  for (const m of markers('beam')) fire(m.bar, 0, 'beam', steps(m.dur * 16), 0.9, m.value, { note: n('D3') });
  for (const m of markers('watch')) fire(m.bar, 0, 'watch', steps(m.dur * 16), 0.9, m.value);
  for (const m of markers('slow')) fire(m.bar, 0, 'slow', steps(m.dur * 16), 0.8, m.value);
  const shots = markers('plasma').sort((a, b) => a.bar - b.bar);
  for (const m of markers('charge')) {
    const shot = shots.find((p) => p.bar >= m.bar + m.dur);
    // value carries how long it holds its breath before the shot, in seconds.
    fire(m.bar, 0, 'charge', steps(m.dur * 16), 0.6 + 0.3 * (shot?.value ?? 1), shot ? (shot.bar - m.bar - m.dur) * 1.5 : 0);
  }
  const CROSSING = 0.75; // bars from muzzle to wall
  for (const m of shots) {
    fire(m.bar, 0, 'plasma', steps(CROSSING * 16), m.value, m.value);
    // Where our missile meets it, the big impact is already the burst. This only adds the splash.
    const met = markers('impact').some((i) => Math.abs(i.bar - m.bar - CROSSING) < 1e-6);
    fire(m.bar + CROSSING, 0, 'plasmahit', steps(8), met ? 0.4 : m.value, m.value);
  }
  for (const m of markers('plasmaburst')) fire(m.bar, 0, 'plasmaburst', steps(8), style(m.bar) === 'vector' ? 0.75 : 0.9, m.value);
  for (const m of markers('salvo')) {
    const gap = (m.dur * 16) / m.value;
    for (let i = 0; i < m.value; i++) {
      // Launch notes run down the scale in fours. The first of every beat's worth is the loud one.
      const accent = i === 0 || (i * gap) % 4 < gap - 1e-9;
      const vel = (accent ? 0.85 : 0.55) * (8 / Math.max(8, m.value)) ** 0.35;
      fire(m.bar, i * gap, 'salvo', steps(6), vel, m.value, { note: degree(11 - (i % 4) * 2 - ((i >> 2) % 3), 62), accent, pan: (i % 2 ? 1 : -1) * (0.45 + 0.5 * ((i * 5) % 7) / 6) });
    }
  }
  for (const m of markers('target')) {
    // Quarters, eighths, sixteenths, thirty-seconds.
    const len = m.dur * 16;
    for (let p = 0; p < len - 1e-9;) {
      const u = p / len;
      fire(m.bar, p, 'target', steps(0.5), 0.45 + 0.4 * u, m.value, { note: degree(u < 0.83 ? 11 : 14, 62), pan: 0.8 * (1 - u) * (Math.round(p * 2) % 4 < 2 ? 1 : -1) });
      p += u < 1 / 3 - 1e-9 ? 4 : u < 2 / 3 - 1e-9 ? 2 : u < 5 / 6 - 1e-9 ? 1 : 0.5;
    }
  }
  // The map becomes a cable, and the cable becomes our ship, from tail (left) to nose (right).
  const slams = markers('lock').sort((a, b) => a.bar - b.bar);
  /** Each slam is tuned to the lead note it lands on. */
  const under = (bar: number): number => s.leads.find((e) => Math.abs(e.t - st(bar)) < 1e-6)?.note ?? n('D5');
  if (slams.length) fire(90.2, 0, 'winding', steps((slams[0].bar - 90.2) * 16), 0.9, 1, { note: under(slams[0].bar) - 24 });
  // Levels set by what comes out of the finished mix, where a low note counts for more than a high one.
  const WEIGHT = [0.52, 0.6, 0.8, 0.7, 1.3, 1.45];
  const HEARD = [0.52, 0.66, 0.75, 0.82, 0.93, 1];
  for (const m of slams) fire(m.bar, 0, 'clamp', steps(2), WEIGHT[m.value - 1] ?? 1, m.value, { note: under(m.bar), pan: -0.75 + (1.5 * (m.value - 1)) / 5, heard: HEARD[m.value - 1] ?? 1 });
  for (const m of markers('shotdown')) fire(m.bar, 0, 'shotdown', steps(5), 0.5, m.value, { pan: 0.5 });
  for (const m of markers('missile')) if (m.bar > 104) fire(m.bar, 0, 'missile', steps(m.bar >= 148 ? 24 : 12), 0.8, 1, { pan: m.bar % 4 < 2 ? -0.4 : 0.4 });

  // The acid steps back while the guns are talking.
  const talking = [...markers('laser'), ...markers('beam'), ...markers('salvo'), ...markers('plasmaburst').map((m) => ({ ...m, dur: 0.375 }))];
  for (const a of s.acids) if (talking.some((m) => a.t >= st(m.bar) - 1e-9 && a.t < st(m.bar + m.dur) - 1e-9)) a.vel *= 0.56;

  // Bullet time: the kick alone keeps counting, two beats and their echoes, and the band waits.
  for (const m of markers('slow')) {
    const from = st(m.bar), to = st(m.bar + m.dur), first = st(m.bar, 1);
    const during = (e: { t: number }): boolean => e.t >= from - 1e-9 && e.t < to - 1e-9;
    s.kicks = s.kicks.filter((k) => !during(k));
    s.chops = s.chops.filter((c) => !(during(c) && c.t >= first - 1e-9));
    s.hits = s.hits.filter((h) => !(during(h) && h.t >= first - 1e-9));
    for (let p = 0; p < m.dur * 16; p += 4) kick(m.bar, [[p, p ? 0.8 : 0.95], [p + 2, 0.3]], 'mine', 0.35);
    // And everyone is there when it ends.
    if (m.bar + m.dur < 150) { hit(m.bar + m.dur, 0, 'crash', 0.85, 0.15, 0.15); if (!s.kicks.some((k) => Math.abs(k.t - to) < 1e-6)) kick(m.bar + m.dur, [0], 'boss', 0.85); }
  }

  for (const m of markers('impact')) if (m.bar > 104 && m.bar < 148) fx(m.bar, m.bar === 134 ? 'blast' : 'impact', 1, m.value);
  for (const m of markers('shockwave')) fx(m.bar, 'shock', 1.5, m.bar < 108 ? 1 : 0.8);
  for (const m of markers('fold')) fx(m.bar, 'fold', 1, 0.7, m.value);

  // ----------------------------------------------------------------- Scene 7: Escape, 152-175
  // A four-bar tune: Dm, Bb, Gm, Eb to A. It plays six times and never changes. The machine does.
  const TUNE: readonly (readonly (readonly [number, number, string, string?])[])[] = [
    [[0, 3, 'D5'], [3, 3, 'Eb5'], [6, 4, 'A5'], [10, 2, 'G5'], [12, 4, 'Eb5']],
    [[0, 3, 'D5'], [3, 3, 'Eb5'], [6, 4, 'Bb5'], [10, 2, 'A5'], [12, 4, 'F5', 'G5']],
    [[0, 3, 'G5'], [3, 3, 'A5'], [6, 4, 'D6'], [10, 2, 'C6'], [12, 4, 'Bb5']],
    [[0, 3, 'Bb5'], [3, 3, 'A5'], [6, 4, 'G5'], [10, 2, 'Eb5'], [12, 4, 'A5', 'Bb5']],
  ];
  const ARPS = [
    'D3! A3 D4 F4! D3 A3 D4! A3 D3 F4 A4! F4 D4! A3 F3 D3',
    'Bb2! F3 Bb3 D4! Bb2 F3 Bb3! F3 Bb2 D4 F4! D4 Bb3! F3 D3 Bb2',
    'G2! D3 G3 Bb3! G2 D3 G3! D3 G2 Bb3 D4! Bb3 G3! D3 Bb2 G2',
    'Eb3! Bb3 Eb4 G4! Eb3 Bb3 Eb4! Bb3 A2 Eb3 A3! C4 A3! Eb3 C3 A2',
  ];
  const STABS = ['D4 F4 A4 C5', 'D4 F4 Bb4', 'D4 G4 Bb4', 'Eb4 G4 Bb4 D5'];
  const ROOTS: readonly (readonly [number, number, string, string?])[][] = [
    [[0, 5.5, 'D1'], [6, 3.5, 'D1'], [10, 5.5, 'D1', 'F1']],
    [[0, 5.5, 'Bb0'], [6, 3.5, 'Bb1', 'Bb0'], [10, 5.5, 'Bb0']],
    [[0, 5.5, 'G1'], [6, 3.5, 'G1'], [10, 5.5, 'G1', 'F1']],
    [[0, 7.5, 'Eb1'], [8, 7.5, 'A1', 'C1']],
  ];
  const RUN = [
    // 152: the full kit
    ['A0:4 A4:3 A7:1 A8:2 C10:2 A12:4', 'A0:2 A2:2 A4:4 A26:2 C9:2 A12:2 A14:2', 'C0:4 A4:4 A7:1 A7:1 A10:2 A12:3 A12:1', 'A16:4 A20:4 A10:1 A10:1 A8:2 A28:1 A28:1 A28:0.5 A28:0.5 A30:1'],
    ['C0:2 A2:2 A4:4 A10:2 B10:2 A12:4', 'A16:4 A20:3 A23:1 B8:2 C10:2 A12:2 A28:2r', 'B0:4 A4:4 C8:2 C10:2 A12:4', 'A0:4 A4:2 A4:2r A28:2 A28:1 A28:1 A12:1 A12:1 A12:0.5 A12:0.5 A12:0.5 A12:0.5'],
    ['A0:3 A0:3 A4:2 A8:2 A10:2 A12:4', 'A0:2 A10:2 A4:4 C24:4 A12:4', 'C16:4 A4:4 A26:2 A10:2 A12:2 C14:2', 'A16:3 A20:3 A28:2 A28:1 A28:1 A29:2 A12:2 A28:2+3'],
    // 164: sparse and square, so four bits can still carry it
    ['A0:4 A4:4 A10:4 A12:4', 'A0:4 A4:4 A26:4 A12:4', 'A0:3 A0:3 A4:4 A10:2 A12:4', 'A0:4 A4:2 A4:2 A10:2 A12:2 A28:2 A28:2'],
    ['A0:4 A4:4 A10:4 A12:4', 'A0:4 A4:4 A10:2 A10:2 A12:4', 'A0:4 A4:4 A10:4 A12:4', 'A0:2 A4:2 A0:2 A4:2 A12:1 A12:1 A12:1 A12:1 A28:2 A28:2'],
  ];
  // A second line answers the siren while there are still enough colors to carry two.
  const COUNTER = [
    '. . D4! . . F4 . . . D4! . F4 . . A4!~ F4',
    '. . D4! . . F4 . . . Bb3! . D4 . . F4!~ D4',
    '. . Bb3! . . D4 . . . G4! . F4 . . D4!~ Bb3',
    '. . Eb4! . . G4 . . . A3! . C4 . . Eb4!~ C4',
  ];
  for (let b = 156; b < 164; b++) acid(b, COUNTER[b % 4], { voice: 1, wave: 1, vel: b < 160 ? 0.55 : 0.75, open: 0.58, res: 0.72, drive: 0.6, env: 0.4, decay: 0.14, send: 0.35 });
  for (let b = 152; b < 172; b++) {
    const stage = (b - 152) >> 2;
    const i = (b - 152) % 4;
    TUNE[i].forEach(([p, len, a, to]) => lead(b, p, len * 0.94, n(a), 'siren', stage === 0 && i < 2 ? 0.85 : 1, stage / 5, n(to ?? a)));
    acid(b, ARPS[i], { voice: 0, vel: stage < 3 ? 0.75 : 0.5, open: [0.55, 0.62, 0.7, 0.6, 0.55][stage], res: 0.68, drive: 0.7, env: 0.45, decay: 0.12, send: 0.2 });
    ROOTS[i].forEach(([p, len, a, to]) => {
      sub(b, p, len, a, 1, to ?? a);
      if (stage < 4) s.acids.push({ t: st(b, p), dur: steps(len), note: n(a) + 12, accent: false, slide: false, voice: 2, wave: 0, open: 0.4, res: 0.25, env: 0, decay: 1, drive: 0.6, vel: 0.7, bend: 0, send: 0 });
    });
    if (stage < 3) for (const p of i % 2 ? [2, 5, 10, 13] : [3, 6, 11, 14]) chord(b, p, 1.4, STABS[i], 'stab', 0.75, 0.4 + stage * 0.15);
    chop(b, RUN[stage][i], { vel: 1, semis: stage < 3 ? 1 : 0, send: stage < 3 ? 0.1 : 0 });
    kick(b, i === 3 ? [0, [8, 0.9]] : [0, [10, 0.9]], 'jungle', stage < 3 ? 0.6 : 0.9);
    if (stage < 3) for (let p = 2; p < 16; p += 4) hit(b, p, 'ride', 0.4, 0.3, 0.1);
    if (i === 0) hit(b, 0, 'crash', 0.8, stage % 2 ? 0.3 : -0.3, 0.2);
  }
  for (const m of markers('countdown')) if (m.bar > 152 && m.bar < 172) { fx(m.bar - 0.25, 'approach', 0.25, 0.8); fx(m.bar, 'gate', 0.75, 1, m.value); }
  fx(152, 'gate', 0.75, 1, 256);
  for (const m of markers('burst')) if (m.bar >= 153) fx(m.bar, 'pipe', 0.5, 0.7, 0, m.bar % 3 < 1.5 ? -0.7 : 0.7);
  for (let b = 152; b < 164; b += 2) fx(b, 'alarm', 2, 0.28);

  // Bars 172-175: the same tune for a computer that can only click a speaker.
  const beep = (b: number, p: number, len: number, voice: BeepVoice, note: number, vel = 1, to = note): void => {
    s.beeps.push({ t: st(b, p), dur: steps(len), voice, note, to, vel });
  };
  const BASS1 = [['D2', 'D3'], ['Bb1', 'Bb2'], ['G1', 'G2'], ['Eb2', 'A1']];
  const TRIADS = ['D4 F4 A4 D5', 'D4 F4 Bb4 D5', 'D4 G4 Bb4 D5', 'Eb4 G4 A4 C5'].map((c) => c.split(' ').map(n));
  for (let i = 0; i < 4; i++) {
    const b = 172 + i;
    const end = i === 3 ? 12 : 16;
    TUNE[i].forEach(([p, len, a, to]) => { if (p < end) beep(b, p, Math.min(len, end - p) * 0.96, 'lead', n(a), 1, n(to ?? a)); });
    for (let p = 0; p < end; p++) beep(b, p, 1, 'arp', TRIADS[i][(p * 3 + (p >> 2)) % 4], i === 3 ? 0.7 + p * 0.025 : 0.7);
    for (let p = 0; p < end; p += 2) beep(b, p, p % 4 === 2 ? 1.8 : 1.4, 'bass', n(BASS1[i][i === 3 ? (p >= 8 ? 1 : 0) : p % 8 === 6 || p % 8 === 2 ? 1 : 0]));
    const kicks = [[0, 3, 10], [0, 2, 7, 10], [0, 3, 6, 10], [0, 4, 6]][i];
    const snares = [[4, 12], [4, 12, 15], [4, 12, 14], [2]][i];
    for (const p of kicks) beep(b, p, 1, 'kick', n('D3'), 1);
    for (const p of snares) beep(b, p, 1, 'snare', 0, 1);
    for (let p = 1; p < end; p++) if (!kicks.includes(p) && !snares.includes(p)) beep(b, p, 0.3, 'hat', 0, p % 2 ? 0.5 : 0.8);
  }
  // Bar 175: a roll that doubles its speed twice, then one voice, then nothing.
  for (let p = 7; p < 12; p += p < 9 ? 1 : p < 10.99 ? 0.5 : 0.25) beep(175, p, p < 9 ? 0.8 : 0.4, 'snare', 0, 0.5 + (p - 7) * 0.1);
  beep(175, 12, 3.5, 'pixel', n('D5'), 1, n('D7'));

  // ------------------------------------------------------------------- Scene 8: Exit, 176-191
  chord(176, 0, 32, 'D2 A2 D3 A3 D4 F#4 A4 E5', 'pad', 1.15, 1);
  chord(178, 0, 32, 'D2 G2 D3 B3 D4 G4 B4 F#5', 'pad', 1, 0.85);
  chord(180, 0, 16, 'B1 F#2 D3 A3 D4 F#4 B4 E5', 'pad', 1, 0.8);
  chord(181, 0, 16, 'C#2 A2 E3 A3 C#4 E4 A4 E5', 'pad', 1, 0.8);
  chord(182, 0, 16, 'G1 D2 G2 B3 D4 F#4 A4 D5', 'pad', 1, 0.78);
  chord(183, 0, 16, 'A1 E2 A2 A3 D4 E4 A4 D5', 'pad', 0.95, 0.74);
  chord(184, 0, 48, 'D2 A2 D3 A3 D4 F#4 A4', 'pad', 0.85, 0.6);
  chord(187, 0, 32, 'D2 A2 D3 A3 E4', 'pad', 0.6, 0.4);
  chord(189, 0, 24, 'D2 A2 D3', 'pad', 0.42, 0.22);
  sub(176, 0, 31, 'D1', 1); sub(178, 0, 31, 'D1', 0.9); sub(180, 0, 15.5, 'B0', 0.9); sub(181, 0, 15.5, 'C#1', 0.9);
  sub(182, 0, 15.5, 'G1', 0.8); sub(183, 0, 15.5, 'A1', 0.8); sub(184, 0, 60, 'D1', 0.7);
  fx(176, 'sunrise', 6, 1);
  // The motif finally comes home. Twice as slow, then again an octave up, then one last time alone.
  const home = (bar: number, stretch: number, up: number, vel: number, kind: string, hold: number): void =>
    MOTIF_STEPS.forEach((p, i) => lead(bar, p * stretch, (i === 4 ? hold : (MOTIF_STEPS[i + 1] - p) * stretch) * 1.02, MOTIF_EXIT[i] + up, kind, vel, i / 4));
  home(176, 2, 12, 1, 'horn', 8);
  home(180, 2, 12, 0.95, 'horn', 8);
  home(184, 4, 12, 0.6, 'bell', 16);
  for (const [b, p, a] of [[178, 4, 'B5'], [178, 12, 'A5'], [179, 4, 'F#5'], [182, 6, 'D6'], [183, 4, 'E6'], [183, 10, 'C#6'], [188, 8, 'A5'], [189, 8, 'D5']] as const) lead(b, p, 6, n(a), 'bell', b > 187 ? 0.32 : 0.5);

  const byT = (a: { t: number }, b: { t: number }): number => a.t - b.t;
  for (const list of Object.values(s)) if (list !== s.edits) (list as { t: number }[]).sort(byT);
  s.acids.forEach((a) => { a.open = clamp(a.open, 0, 1); });
  return s;
}

/** How far the acid filter is open across the song, by bar. */
export const acidOpen = (bar: number): number => curve([
  [24, 0.12], [31, 0.24], [33, 0.2], [38.9, 0.34], [40, 0.24], [47, 0.44], [48, 0.36], [55, 0.62], [56, 0.44], [63.9, 0.86],
  [64, 0.7], [72, 0.6], [80, 0.4], [104, 0.4], [108, 0.46], [115, 0.62], [124, 0.4], [127, 0.62], [128, 0.55], [134, 0.74], [152, 0.55],
], bar);
export const acidRes = (bar: number): number => curve([[24, 0.6], [40, 0.66], [56, 0.74], [63, 0.8], [72, 0.72], [108, 0.8], [152, 0.68]], bar);

export const song: Song = build();
