// The master timeline. Everything in the demo, sound and picture, is placed with these units.
// Bars are numbered from 0. "Bar 104" is the downbeat of bar 104.

export const BPM = 160;
export const SAMPLE_RATE = 48000;
export const BEAT = 60 / BPM; // 0.375 s
export const BAR = BEAT * 4; // 1.5 s
export const SIXTEENTH = BEAT / 4; // 0.09375 s
export const TOTAL_BARS = 192;
export const DURATION = TOTAL_BARS * BAR; // 288 s
export const TOTAL_SAMPLES = DURATION * SAMPLE_RATE; // 13,824,000
export const BAR_SAMPLES = BAR * SAMPLE_RATE; // 72,000
export const SIXTEENTH_SAMPLES = SIXTEENTH * SAMPLE_RATE; // 4,500

/** Seconds at a (fractional) bar. */
export const barT = (bar: number): number => bar * BAR;
/** Seconds at bar + beat (0..3) + sixteenth within the beat (0..3). */
export const at = (bar: number, beat = 0, six = 0): number =>
  bar * BAR + beat * BEAT + six * SIXTEENTH;
/** Fractional bar at a time in seconds. */
export const barOf = (t: number): number => t / BAR;

export interface SceneDef {
  id: number;
  name: string;
  start: number; // first bar
  end: number; // one past the last bar
}

export const SCENES: readonly SceneDef[] = [
  { id: 1, name: 'Descent', start: 0, end: 24 },
  { id: 2, name: 'First contact', start: 24, end: 40 },
  { id: 3, name: 'Infection', start: 40, end: 72 },
  { id: 4, name: 'Geometry gives up', start: 72, end: 96 },
  { id: 5, name: 'Reactor', start: 96, end: 104 },
  { id: 6, name: 'The Palette Keeper', start: 104, end: 152 },
  { id: 7, name: 'Escape', start: 152, end: 176 },
  { id: 8, name: 'Exit', start: 176, end: 192 },
];

export const sceneAt = (t: number): SceneDef => {
  const b = Math.min(TOTAL_BARS - 1e-9, Math.max(0, t / BAR));
  return SCENES.find((s) => b >= s.start && b < s.end)!;
};

/** The escape loses colors in six stages. Picture and sound both read this table. */
export interface EscapeStage {
  bar: number; // downbeat where the stage takes effect
  colors: number;
  ramps: number;
  shades: number;
  bits: number;
  rate: number;
}
export const ESCAPE_STAGES: readonly EscapeStage[] = [
  { bar: 152, colors: 256, ramps: 16, shades: 16, bits: 16, rate: 48000 },
  { bar: 156, colors: 128, ramps: 16, shades: 8, bits: 12, rate: 24000 },
  { bar: 160, colors: 64, ramps: 8, shades: 8, bits: 8, rate: 16000 },
  { bar: 164, colors: 16, ramps: 4, shades: 4, bits: 4, rate: 12000 },
  { bar: 168, colors: 4, ramps: 1, shades: 4, bits: 2, rate: 8000 },
  { bar: 172, colors: 2, ramps: 1, shades: 2, bits: 1, rate: 48000 },
];
