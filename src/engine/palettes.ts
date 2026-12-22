// Palettes are authored in OKLCH as 16 ramps of 16 shades, and mixed in OKLab.
import { clamp, mix } from './math.ts';
import { RAMP } from './ramps.ts';

/** 256 OKLab colors: L, a, b. */
export type Palette = Float32Array;

export interface RampSpec {
  /** Hue in degrees in the shadows, the middle and the highlights. */
  h: readonly [number, number, number];
  /** Peak chroma. */
  c: number;
  /** Lightness of the darkest and brightest shade. */
  l: readonly [number, number];
  /** Where chroma peaks, 0..1 along the ramp. */
  peak?: number;
  /** Chroma left in the brightest shade, 0..1 of peak. */
  tip?: number;
}

const hueMix = (a: number, b: number, t: number): number => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

function writeRamp(out: Palette, ramp: number, s: RampSpec): void {
  const peak = s.peak ?? 0.6;
  const tip = s.tip ?? 0.35;
  for (let i = 0; i < 16; i++) {
    const x = i / 15;
    const L = mix(s.l[0], s.l[1], Math.pow(x, 1.06));
    const h = x < 0.5 ? hueMix(s.h[0], s.h[1], x * 2) : hueMix(s.h[1], s.h[2], x * 2 - 1);
    const rise = clamp(x / peak);
    const fall = clamp((x - peak) / (1 - peak));
    const c = s.c * (x < peak ? 0.25 + 0.75 * Math.sin((rise * Math.PI) / 2) : mix(1, tip, fall * fall)) * (i === 0 ? 0.6 : 1);
    const o = (ramp * 16 + i) * 3;
    out[o] = L;
    out[o + 1] = c * Math.cos((h * Math.PI) / 180);
    out[o + 2] = c * Math.sin((h * Math.PI) / 180);
  }
}

export type PaletteSpec = readonly RampSpec[];
export function buildPalette(spec: PaletteSpec): Palette {
  if (spec.length !== 16) throw new Error(`A palette needs 16 ramps, got ${spec.length}`);
  const p = new Float32Array(768);
  spec.forEach((s, i) => writeRamp(p, i, s));
  return p;
}

const r = (h0: number, h1: number, h2: number, c: number, l0: number, l1: number, peak?: number, tip?: number): RampSpec => ({
  h: [h0, h1, h2], c, l: [l0, l1], peak, tip,
});

// Ramp order: rock, slate, steel, rust, sodium, cold, hazard, vein A, B, C, acid, flesh, hull, trim, phosphor, white.
const MINE: PaletteSpec = [
  r(20, 55, 75, 0.032, 0.085, 0.80), // rock: grey-brown, warm highlights
  r(265, 245, 220, 0.030, 0.085, 0.80), // slate
  r(270, 250, 90, 0.014, 0.09, 0.90), // steel
  r(15, 38, 58, 0.105, 0.09, 0.76), // rust
  r(46, 63, 86, 0.150, 0.09, 0.94, 0.74, 0.55), // sodium
  r(275, 252, 225, 0.115, 0.09, 0.90, 0.6, 0.4), // cold blue
  r(50, 82, 100, 0.135, 0.09, 0.90, 0.7, 0.6), // hazard
  r(335, 350, 10, 0.17, 0.10, 0.84, 0.6, 0.5), // vein A: magenta
  r(210, 195, 175, 0.12, 0.10, 0.88, 0.6, 0.5), // vein B: turquoise
  r(300, 290, 280, 0.16, 0.10, 0.82, 0.6, 0.5), // vein C: violet
  r(150, 135, 115, 0.15, 0.09, 0.90, 0.6, 0.5), // acid
  r(10, 25, 45, 0.075, 0.09, 0.80), // flesh
  r(255, 240, 95, 0.022, 0.09, 0.95), // hull: pale grey
  r(22, 27, 42, 0.20, 0.10, 0.84, 0.58, 0.55), // trim: signal red, also the red access door
  r(165, 155, 130, 0.12, 0.09, 0.93, 0.6, 0.45), // phosphor
  r(60, 80, 95, 0.02, 0.09, 0.985), // white
];

const shift = (spec: PaletteSpec, f: (s: RampSpec, i: number) => Partial<RampSpec>): PaletteSpec =>
  spec.map((s, i) => ({ ...s, ...f(s, i) }));
const turn = (s: RampSpec, d: number): RampSpec['h'] => [s.h[0] + d, s.h[1] + d, s.h[2] + d];

export const PALETTES = {
  /** Scene 1. Rust, slate, sodium and one cold blue. */
  mine: buildPalette(MINE),
  /** The mine with its last warmth gone, for deep sections of scene 1. */
  mineCold: buildPalette(shift(MINE, (s, i) => (i <= 3 ? { c: s.c * 0.7, h: turn(s, -20) } : {}))),
  /** After the blackout on bar 39. Everything is lit correctly and colored wrongly. */
  wrong: buildPalette([
    r(300, 330, 5, 0.075, 0.09, 0.80),
    r(170, 160, 140, 0.065, 0.09, 0.80),
    r(290, 210, 150, 0.045, 0.09, 0.90),
    r(320, 350, 20, 0.14, 0.09, 0.76),
    r(130, 118, 105, 0.19, 0.10, 0.94, 0.68, 0.6),
    r(320, 345, 5, 0.17, 0.09, 0.90, 0.6, 0.5),
    r(330, 350, 20, 0.17, 0.09, 0.90, 0.7, 0.6),
    r(120, 110, 100, 0.18, 0.10, 0.88, 0.6, 0.6),
    r(20, 40, 60, 0.17, 0.10, 0.86, 0.6, 0.5),
    r(200, 185, 170, 0.13, 0.10, 0.88, 0.6, 0.5),
    r(130, 120, 108, 0.2, 0.09, 0.93, 0.6, 0.6),
    r(330, 350, 15, 0.13, 0.09, 0.80),
    r(300, 200, 120, 0.05, 0.09, 0.95),
    r(110, 105, 100, 0.19, 0.10, 0.92, 0.6, 0.6),
    r(345, 355, 10, 0.17, 0.09, 0.90, 0.6, 0.5),
    r(320, 130, 110, 0.035, 0.09, 0.985),
  ]),
  /** Full acid. Violet shadows, green light. */
  acid: buildPalette([
    r(285, 300, 330, 0.12, 0.09, 0.80), r(265, 280, 320, 0.13, 0.09, 0.80),
    r(280, 200, 130, 0.09, 0.09, 0.90), r(310, 335, 0, 0.17, 0.09, 0.78),
    r(150, 130, 112, 0.21, 0.10, 0.94, 0.68, 0.7), r(290, 315, 340, 0.21, 0.09, 0.88, 0.6, 0.5),
    r(100, 108, 112, 0.19, 0.09, 0.93, 0.7, 0.7), r(345, 5, 30, 0.21, 0.10, 0.84, 0.6, 0.6),
    r(200, 180, 160, 0.15, 0.10, 0.90, 0.6, 0.6), r(55, 75, 95, 0.17, 0.10, 0.90, 0.6, 0.6),
    r(145, 128, 112, 0.23, 0.09, 0.94, 0.6, 0.7), r(320, 345, 15, 0.17, 0.09, 0.82),
    r(280, 210, 130, 0.08, 0.09, 0.95), r(330, 350, 10, 0.22, 0.10, 0.88, 0.6, 0.6),
    r(140, 125, 112, 0.2, 0.09, 0.94, 0.6, 0.6), r(290, 140, 112, 0.06, 0.09, 0.985),
  ]),
  /** Hot counterpart of acid: teal shadows, orange and pink light. */
  meat: buildPalette([
    r(195, 10, 30, 0.12, 0.09, 0.80), r(210, 350, 20, 0.12, 0.09, 0.80),
    r(200, 40, 70, 0.08, 0.09, 0.90), r(0, 20, 40, 0.18, 0.09, 0.78),
    r(355, 25, 60, 0.21, 0.10, 0.93, 0.68, 0.6), r(210, 195, 180, 0.14, 0.09, 0.90, 0.6, 0.6),
    r(20, 50, 80, 0.18, 0.09, 0.92, 0.7, 0.7), r(190, 185, 175, 0.14, 0.10, 0.90, 0.6, 0.6),
    r(60, 80, 95, 0.17, 0.10, 0.92, 0.6, 0.7), r(320, 340, 0, 0.2, 0.10, 0.84, 0.6, 0.5),
    r(175, 170, 160, 0.14, 0.09, 0.93, 0.6, 0.6), r(355, 15, 40, 0.18, 0.09, 0.84),
    r(210, 60, 80, 0.06, 0.09, 0.95), r(195, 185, 175, 0.14, 0.10, 0.92, 0.6, 0.6),
    r(20, 40, 70, 0.19, 0.09, 0.93, 0.6, 0.6), r(200, 60, 85, 0.05, 0.09, 0.985),
  ]),
  /** Bars 44-47: cold night rock, and color running through it like lava. */
  rivers: buildPalette([
    r(285, 262, 225, 0.060, 0.08, 0.78), r(280, 255, 215, 0.075, 0.08, 0.78),
    r(280, 250, 200, 0.050, 0.09, 0.90), r(300, 335, 10, 0.13, 0.09, 0.76),
    r(262, 232, 196, 0.13, 0.09, 0.93, 0.6, 0.45), r(300, 330, 0, 0.17, 0.09, 0.90, 0.6, 0.5),
    r(20, 40, 65, 0.17, 0.09, 0.90, 0.7, 0.6), r(15, 38, 70, 0.21, 0.10, 0.90, 0.62, 0.7),
    r(345, 0, 25, 0.22, 0.10, 0.86, 0.6, 0.6), r(50, 78, 98, 0.18, 0.10, 0.94, 0.66, 0.7),
    r(30, 55, 85, 0.20, 0.09, 0.94, 0.62, 0.7), r(290, 320, 350, 0.13, 0.08, 0.80),
    r(270, 240, 95, 0.03, 0.09, 0.95), r(10, 25, 50, 0.21, 0.10, 0.90, 0.6, 0.6),
    r(40, 65, 90, 0.17, 0.09, 0.94, 0.6, 0.6), r(270, 230, 95, 0.03, 0.09, 0.985),
  ]),
  /** Bars 56-59: three inks on a dark ground. Vermilion, turquoise, warm yellow. */
  inks: buildPalette([
    r(330, 345, 20, 0.060, 0.08, 0.78), r(320, 335, 10, 0.070, 0.08, 0.78),
    r(310, 340, 60, 0.040, 0.09, 0.90), r(10, 28, 45, 0.16, 0.09, 0.78),
    r(40, 62, 88, 0.15, 0.09, 0.94, 0.68, 0.5), r(215, 200, 185, 0.13, 0.09, 0.91, 0.6, 0.5),
    r(50, 80, 98, 0.16, 0.09, 0.92, 0.7, 0.6), r(12, 32, 50, 0.23, 0.10, 0.87, 0.6, 0.6),
    r(220, 196, 178, 0.14, 0.10, 0.90, 0.6, 0.5), r(62, 86, 98, 0.18, 0.10, 0.95, 0.66, 0.65),
    r(200, 185, 165, 0.15, 0.09, 0.93, 0.6, 0.5), r(320, 335, 5, 0.085, 0.07, 0.74),
    r(320, 20, 80, 0.03, 0.09, 0.95), r(10, 30, 48, 0.21, 0.10, 0.89, 0.6, 0.6),
    r(70, 88, 98, 0.16, 0.09, 0.95, 0.6, 0.6), r(330, 60, 90, 0.03, 0.09, 0.985),
  ]),
  /** Bars 60-63: liquid metal. Blue-black to silver, with hot spots of red and poison green. */
  mercury: buildPalette([
    r(265, 245, 220, 0.045, 0.07, 0.80), r(262, 240, 210, 0.055, 0.07, 0.80),
    r(262, 238, 200, 0.045, 0.07, 0.97), r(5, 22, 40, 0.18, 0.09, 0.80),
    r(230, 205, 180, 0.10, 0.09, 0.95, 0.6, 0.35), r(160, 145, 125, 0.16, 0.09, 0.93, 0.6, 0.5),
    r(5, 22, 45, 0.21, 0.09, 0.88, 0.62, 0.6), r(355, 15, 35, 0.22, 0.10, 0.86, 0.6, 0.6),
    r(165, 145, 122, 0.17, 0.10, 0.92, 0.6, 0.6), r(250, 225, 200, 0.12, 0.10, 0.93, 0.6, 0.4),
    r(160, 140, 118, 0.20, 0.09, 0.94, 0.6, 0.6), r(268, 248, 225, 0.070, 0.07, 0.80),
    r(262, 238, 95, 0.025, 0.09, 0.96), r(0, 20, 42, 0.21, 0.10, 0.88, 0.6, 0.6),
    r(158, 140, 120, 0.17, 0.09, 0.94, 0.6, 0.6), r(262, 235, 95, 0.02, 0.09, 0.985),
  ]),
  /** Inside the reactor. Nearly black, so the sphere owns the frame. */
  reactor: buildPalette([
    r(270, 265, 250, 0.045, 0.06, 0.74), r(275, 260, 240, 0.055, 0.06, 0.74),
    r(270, 255, 230, 0.03, 0.07, 0.86), r(300, 330, 0, 0.12, 0.08, 0.76),
    r(35, 62, 88, 0.17, 0.09, 0.95, 0.65, 0.6), r(270, 245, 215, 0.15, 0.08, 0.92, 0.6, 0.5),
    r(70, 90, 105, 0.16, 0.09, 0.94, 0.65, 0.7), r(340, 355, 15, 0.2, 0.09, 0.86, 0.6, 0.6),
    r(205, 190, 170, 0.14, 0.09, 0.91, 0.6, 0.6), r(300, 295, 290, 0.2, 0.09, 0.84, 0.6, 0.6),
    r(150, 140, 122, 0.19, 0.09, 0.93, 0.6, 0.6), r(320, 340, 0, 0.14, 0.08, 0.82),
    r(260, 240, 95, 0.022, 0.09, 0.95), r(20, 38, 62, 0.18, 0.10, 0.90, 0.6, 0.5),
    r(165, 155, 130, 0.13, 0.09, 0.93, 0.6, 0.5), r(270, 260, 95, 0.02, 0.07, 0.985),
  ]),
  /** Bare black and paper. The last two colors. */
  paper: buildPalette(MINE.map(() => r(80, 80, 90, 0.012, 0.10, 0.955))),
} satisfies Record<string, Palette>;
export type PaletteName = keyof typeof PALETTES;

/** Let other modules register more named palettes before playback. */
export const extraPalettes = new Map<string, Palette>();

export const mixPalettes = (out: Palette, a: Palette, b: Palette, t: number): Palette => {
  if (t <= 0) out.set(a);
  else if (t >= 1) out.set(b);
  else for (let i = 0; i < 768; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
};

/** Move whole ramps along a ring of ramp numbers. `steps` may be fractional for a smooth slide. */
export function cycleRamps(p: Palette, ring: readonly number[], steps: number): void {
  const n = ring.length;
  const src = ring.map((k) => p.slice(k * 48, k * 48 + 48));
  const base = Math.floor(steps);
  const f = steps - base;
  for (let i = 0; i < n; i++) {
    const a = src[(((i + base) % n) + n) % n];
    const b = src[(((i + base + 1) % n) + n) % n];
    const o = ring[i] * 48;
    for (let k = 0; k < 48; k++) p[o + k] = f === 0 ? a[k] : a[k] + (b[k] - a[k]) * f;
  }
}

/** Rotate colors within one ramp: classic color cycling for liquid and glow. */
export function cycleShades(p: Palette, ramp: number, steps: number, from = 2, to = 14): void {
  const n = to - from;
  const src = p.slice(ramp * 48, ramp * 48 + 48);
  for (let i = 0; i < n; i++) {
    const x = (((i + steps) % n) + n) % n;
    const a = Math.floor(x);
    const f = x - a;
    for (let k = 0; k < 3; k++) {
      p[(ramp * 16 + from + i) * 3 + k] = mix(src[(from + a) * 3 + k], src[(from + ((a + 1) % n)) * 3 + k], f);
    }
  }
}

/** Mean lightness of a palette, weighted toward the shades that fill most of a frame. */
export function meanLightness(p: Palette): number {
  let s = 0;
  let w = 0;
  for (let rr = 0; rr < 12; rr++) {
    for (let i = 1; i < 12; i++) {
      s += p[(rr * 16 + i) * 3];
      w++;
    }
  }
  return s / w;
}

// The escape: which ramp each ramp collapses into.
const TO8 = [0, 0, 2, 4, 4, 5, 6, 7, 5, 7, 10, 7, 2, 4, 10, 2];
const TO4 = [2, 2, 2, 4, 4, 5, 4, 7, 5, 7, 5, 7, 2, 4, 5, 2];
export const survivorRamp = (ramp: number, ramps: number): number =>
  ramps >= 16 ? ramp : ramps >= 8 ? TO8[ramp] : ramps >= 4 ? TO4[ramp] : RAMP.WHITE;
export const survivorShade = (shade: number, shades: number): number =>
  shades >= 16 ? shade : Math.round((Math.round((shade / 15) * (shades - 1)) * 15) / (shades - 1));

/** Slide every color toward its survivor. k = 0 keeps the palette, k = 1 leaves ramps*shades colors. */
export function reducePalette(p: Palette, ramps: number, shades: number, k: number): void {
  if (k <= 0) return;
  const src = p.slice();
  for (let rr = 0; rr < 16; rr++) {
    for (let s = 0; s < 16; s++) {
      const o = (rr * 16 + s) * 3;
      const q = (survivorRamp(rr, ramps) * 16 + survivorShade(s, shades)) * 3;
      for (let c = 0; c < 3; c++) p[o + c] = src[o + c] + (src[q + c] - src[o + c]) * k;
    }
  }
}

/** Light becomes dark and dark becomes light. Hues stay, and so does the number of colors. */
export function invertPalette(p: Palette): void {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
  for (let i = 0; i < p.length; i += 3) p[i] = lo + hi - p[i];
}

/** Two-worlds palettes. A colors by the high four bits, B by the low four. */
export function packedPalette(source: Palette, rampOf: (shade: number) => number, high: boolean): Palette {
  const p = new Float32Array(768);
  for (let hi = 0; hi < 16; hi++) {
    for (let lo = 0; lo < 16; lo++) {
      const s = high ? hi : lo;
      const q = (rampOf(s) * 16 + s) * 3;
      const o = (hi * 16 + lo) * 3;
      p[o] = source[q];
      p[o + 1] = source[q + 1];
      p[o + 2] = source[q + 2];
    }
  }
  return p;
}

const toSrgb = (x: number): number => {
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(clamp(v) * 255) / 255;
};

/** Convert to 8-bit sRGB, pulling chroma in until the color fits the display. */
export function paletteToSrgb(p: Palette, out: Float32Array, offset: number): void {
  for (let i = 0; i < 256; i++) {
    const L = p[i * 3];
    let a = p[i * 3 + 1];
    let b = p[i * 3 + 2];
    let R = 0, G = 0, B = 0;
    for (let k = 0; k < 14; k++) {
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
      const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
      const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      R = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
      G = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
      B = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
      if (R >= -0.001 && G >= -0.001 && B >= -0.001 && R <= 1.001 && G <= 1.001 && B <= 1.001) break;
      a *= 0.92;
      b *= 0.92;
    }
    const o = offset + i * 4;
    out[o] = toSrgb(R);
    out[o + 1] = toSrgb(G);
    out[o + 2] = toSrgb(B);
    out[o + 3] = 1;
  }
}

/** The two palettes in use for one frame. Mutable scratch, rewritten every frame. */
export interface PaletteFrame {
  a: Palette;
  b: Palette;
}
export const newPaletteFrame = (): PaletteFrame => ({ a: new Float32Array(768), b: new Float32Array(768) });
