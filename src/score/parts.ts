// Data types for each instrument, and the tiny notations the song is written in.
import { BAR_SAMPLES, SAMPLE_RATE, SIXTEENTH_SAMPLES } from '../timeline.ts';

/** Seconds at bar + sixteenth (fractions allowed), snapped to a whole sample. */
export const st = (bar: number, step = 0): number =>
  Math.round(bar * BAR_SAMPLES + step * SIXTEENTH_SAMPLES) / SAMPLE_RATE;
/** Length of n sixteenths in seconds. */
export const steps = (n: number): number => Math.round(n * SIXTEENTH_SAMPLES) / SAMPLE_RATE;

const NOTE: Record<string, number> = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11, 'C#': 1 };
export function n(name: string): number {
  const m = name.match(/^([A-G](?:b|#)?)(-?\d)$/);
  if (!m) throw new Error(`Bad note ${name}`);
  return NOTE[m[1]] + (Number(m[2]) + 1) * 12;
}

export type KickKind = 'mine' | 'acid' | 'boss' | 'jungle' | 'tom' | 'heart';
export interface KickEv { t: number; vel: number; kind: KickKind; drive: number; tune: number }

export type BreakId = 'A' | 'B' | 'C';
export interface ChopEv {
  t: number; src: BreakId; step: number; len: number; rev: boolean; semis: number; vel: number; pan: number;
  /** Low-pass and high-pass in Hz. */
  lp: number; hp: number; send: number;
}
export type HitKind = 'slab' | 'clap' | 'hat' | 'open' | 'tick' | 'crash' | 'ride' | 'roll' | 'steam';
export interface HitEv { t: number; kind: HitKind; vel: number; pan: number; send: number }

export type MetalKind = 'clank' | 'anvil' | 'door' | 'rail' | 'tick' | 'chain' | 'glass' | 'pipe' | 'gong';
export interface MetalEv { t: number; kind: MetalKind; note: number; vel: number; pan: number; send: number }

export interface AcidEv {
  t: number; dur: number; note: number; accent: boolean; slide: boolean;
  voice: 0 | 1 | 2; // 0 main, 1 answering voice, 2 low growl
  wave: 0 | 1; // saw, square
  open: number; // 0..1
  res: number; env: number; decay: number; drive: number; vel: number; bend: number; send: number;
}
export interface NoteEv { t: number; dur: number; note: number; vel: number; kind: string; value: number; to: number }
export interface FxEv {
  t: number; dur: number; kind: string; vel: number; value: number; pan: number;
  /** MIDI note for the few tuned effects. */
  note?: number;
  /** 0 = clean, 1 = fully infected: bent and stuttering. */
  warp?: number;
}

/** Rearranges the finished mix: play src..src+len at dst, optionally backwards. All in bars. */
export interface Edit { dst: number; src: number; len: number; rev: boolean }

export interface AcidStep { step: number; len: number; note: number; accent: boolean; slide: boolean }
/**
 * Sixteen or more tokens separated by spaces: a note, "." for a rest, "-" to hold.
 * "!" accents, "~" slides into the next note.
 */
export function acidPattern(src: string): { steps: AcidStep[]; length: number } {
  const out: AcidStep[] = [];
  const toks = src.trim().split(/\s+/);
  let slideNext = false;
  toks.forEach((tok, i) => {
    if (tok === '.') { slideNext = false; return; }
    if (tok === '-') { if (out.length) out[out.length - 1].len = i + 1 - out[out.length - 1].step; return; }
    const m = tok.match(/^([A-G](?:b|#)?-?\d)([!~]*)$/);
    if (!m) throw new Error(`Bad acid token ${tok}`);
    const s: AcidStep = { step: i, len: 0.56, note: n(m[1]), accent: m[2].includes('!'), slide: slideNext };
    slideNext = m[2].includes('~');
    if (slideNext) s.len = 1.05;
    out.push(s);
  });
  return { steps: out, length: toks.length };
}

export interface ChopStep { at: number; src: BreakId; step: number; len: number; rev: boolean; semis: number; vel: number }
/**
 * Break chops: "A0:4" plays four sixteenths of break A from step 0. Suffixes: r reverses,
 * +n / -n repitches, *n sets level in tenths. "_:4" is silence.
 */
export function chops(src: string): { steps: ChopStep[]; length: number } {
  const out: ChopStep[] = [];
  let at = 0;
  for (const tok of src.trim().split(/\s+/)) {
    const m = tok.match(/^(?:([ABC])(\d+)|_):([\d.]+)(r?)([+-]\d+)?(?:\*(\d+))?$/);
    if (!m) throw new Error(`Bad chop ${tok}`);
    const len = Number(m[3]);
    if (m[1]) {
      out.push({
        at, src: m[1] as BreakId, step: Number(m[2]), len, rev: m[4] === 'r',
        semis: Number(m[5] ?? 0), vel: m[6] ? Number(m[6]) / 10 : 1,
      });
    }
    at += len;
  }
  return { steps: out, length: at };
}

/** The source breaks, two bars each, written per drum. Digits are velocity in ninths. */
export interface BreakDef { kick: string; snare: string; ghost: string; hat: string; open: string; ride: string; crash: string; swing: number }
export const BREAKS: Record<BreakId, BreakDef> = {
  // Hard and square with a late second kick.
  A: {
    kick:  '9..4..7...8.....' + '9..7......8.3...',
    snare: '....9.......9...' + '....9........9..',
    ghost: '..2...3..3....24' + '.2....3..4.3..35',
    hat:   '7.4.7.4.7.4.7.4.' + '7.4.7.4.7.4.7.4.',
    open:  '..............5.' + '..........6.....',
    ride:  '................' + '................',
    crash: '8...............' + '................',
    swing: 0.10,
  },
  // Loose and busy, ride on top.
  B: {
    kick:  '9....6..8.......' + '..9...7....8....',
    snare: '....9.......9...' + '....9.......9.7.',
    ghost: '.2.3...4.23..2.3' + '.3.2...3.4.2.3.4',
    hat:   '................' + '................',
    open:  '......5.........' + '................',
    ride:  '8.5.7.5.8.5.7.55' + '8.5.7.5.8.557.5.',
    crash: '................' + '9...............',
    swing: 0.16,
  },
  // Rolling: snare never quite stops.
  C: {
    kick:  '9.........9.....' + '9..6......9..5..',
    snare: '....9.......9...' + '....9.......9...',
    ghost: '.32..34.4.34.354' + '.43..43.34.5.456',
    hat:   '8565756585657565' + '8565756585657565',
    open:  '................' + '......6.........',
    ride:  '................' + '................',
    crash: '................' + '................',
    swing: 0.06,
  },
};
export const BREAK_STEPS = 32;
/** How late the odd sixteenths of a break sit, in seconds. */
export const swingOf = (id: BreakId, step: number): number => (step & 1 ? BREAKS[id].swing * steps(1) : 0);
