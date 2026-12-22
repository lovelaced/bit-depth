// Colors for the two worlds. Each world has 16 colors, one per brightness level, and the hue travels
// as it gets brighter. Written in OKLCH, mixed in OKLab.
import { extraPalettes, packedPalette } from '../../engine/palettes.ts';
import type { Palette } from '../../engine/palettes.ts';
import { clamp, smooth } from '../../engine/math.ts';

type Key = readonly [shade: number, L: number, C: number, h: number];
/** 16 OKLab colors. */
export type Sixteen = Float32Array;

function sixteen(keys: readonly Key[]): Sixteen {
  const out = new Float32Array(48);
  const lab = (k: Key) => [k[1], k[2] * Math.cos((k[3] * Math.PI) / 180), k[2] * Math.sin((k[3] * Math.PI) / 180)];
  for (let i = 0; i < 16; i++) {
    let j = 0;
    while (j < keys.length - 2 && i > keys[j + 1][0]) j++;
    const x = clamp((i - keys[j][0]) / (keys[j + 1][0] - keys[j][0]));
    const a = lab(keys[j]);
    const b = lab(keys[j + 1]);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = a[c] + (b[c] - a[c]) * x;
  }
  return out;
}

/** The corridor: cold steel, with sodium lamps at the top end. */
export const MINE_COLORS = sixteen([
  [0, 0.085, 0.020, 275], [3, 0.225, 0.045, 268], [6, 0.385, 0.052, 255], [9, 0.545, 0.040, 238],
  [11, 0.665, 0.085, 78], [13, 0.800, 0.150, 76], [15, 0.955, 0.090, 98],
]);
/** The cathedral: ink shadows, violet bone, rose and coral membranes, gold light that ends in pale green. */
export const CATHEDRAL_COLORS = sixteen([
  [0, 0.080, 0.030, 205], [3, 0.212, 0.062, 238], [5, 0.318, 0.112, 286], [7, 0.448, 0.155, 330],
  [9, 0.592, 0.158, 10], [11, 0.728, 0.135, 45], [13, 0.860, 0.105, 85], [15, 0.970, 0.050, 130],
]);

/** All 16 ramps show the same 16 colors: an ordinary frame that looks exactly like a packed one. */
export function flat(c: Sixteen): Palette {
  const p = new Float32Array(768);
  for (let r = 0; r < 16; r++) p.set(c, r * 48);
  return p;
}

/**
 * The corridor's 16 colors as an ordinary palette. Scenes next to bars 64-71 must show exactly this
 * at bar 64.0 and at bar 72.0, so that packing starts and stops without a visible change.
 */
export const packedMine: Palette = flat(MINE_COLORS);
extraPalettes.set('packedMine', packedMine);

const A = packedPalette(packedMine, () => 0, true);
const B = packedPalette(flat(CATHEDRAL_COLORS), () => 0, false);

/**
 * The dissolve. x = 0 shows the mine, 1 the cathedral. Every entry of the palette is a pair of
 * brightnesses, one per world, so entries can change at different moments: with `stagger` the
 * brightest parts of the arriving world come through first and its shadows close in last.
 */
export function dissolve(out: Palette, x: number, stagger: number, toCathedral: boolean): Palette {
  if (x <= 0) { out.set(A); return out; }
  if (x >= 1) { out.set(B); return out; }
  const y = toCathedral ? x : 1 - x;
  for (let hi = 0; hi < 16; hi++) {
    for (let lo = 0; lo < 16; lo++) {
      const come = (toCathedral ? lo : hi) / 15;
      const late = (1 - come) * stagger;
      const k = smooth(late, late + 1 - stagger, y);
      const w = toCathedral ? k : 1 - k;
      const o = (hi * 16 + lo) * 3;
      for (let c = 0; c < 3; c++) out[o + c] = A[o + c] + (B[o + c] - A[o + c]) * w;
    }
  }
  return out;
}
