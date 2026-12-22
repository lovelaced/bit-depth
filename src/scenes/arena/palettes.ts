// Extra palettes for the fight. Ramps run in this order everywhere:
// rock, slate, steel, rust, sodium, cold, hazard, vein A, B, C, acid, flesh, hull, trim, phosphor, white.
import { buildPalette, extraPalettes } from '../../engine/palettes.ts';
import type { Palette, RampSpec } from '../../engine/palettes.ts';

type H = readonly [number, number, number];
const r = (h: H, c: number, l0: number, l1: number, peak = 0.6, tip = 0.5): RampSpec => ({ h, c, l: [l0, l1], peak, tip });

/** Two-hue scheme: shadows of one hue, light of another, accents spread around the wheel. */
function scheme(shadow: number, light: number, accent: readonly number[], chroma: number): RampSpec[] {
  const s = (c: number, l1 = 0.8): RampSpec => r([shadow, (shadow + light) / 2, light], c * chroma, 0.075, l1, 0.55, 0.45);
  const a = (i: number, c: number, l1 = 0.9): RampSpec => r([accent[i] - 22, accent[i], accent[i] + 22], c, 0.09, l1, 0.62, 0.55);
  return [
    s(0.1), s(0.12), s(0.07, 0.9), r([light - 25, light, light + 15], 0.16 * chroma, 0.08, 0.78),
    a(0, 0.2, 0.94), a(1, 0.18), a(2, 0.18, 0.92), a(3, 0.21, 0.86), a(4, 0.16), a(5, 0.2, 0.85), a(6, 0.2, 0.93),
    r([light - 10, light + 5, light + 25], 0.15 * chroma, 0.08, 0.82), r([shadow, light, 95], 0.05, 0.09, 0.95),
    a(7, 0.21), a(8, 0.18, 0.93), r([shadow, light, 95], 0.03, 0.08, 0.985),
  ];
}

const SPECS: Record<string, RampSpec[]> = {
  /** Shockwave palettes, color phase. Each one flips shadow and light hue against the last. */
  warshipEmber: scheme(300, 40, [45, 330, 80, 0, 200, 290, 130, 20, 165], 1),
  warshipToxic: scheme(255, 135, [120, 330, 100, 350, 190, 60, 135, 340, 140], 1),
  warshipRose: scheme(200, 350, [15, 190, 60, 340, 175, 300, 150, 185, 20], 1),
  warshipGold: scheme(270, 85, [75, 260, 95, 10, 215, 310, 125, 250, 90], 1),
  warshipIce: scheme(290, 220, [45, 210, 85, 340, 190, 270, 150, 30, 200], 1),
  /** The liquid phase: wet green blacks with skin-pink light. */
  warshipLiquid: scheme(185, 10, [30, 170, 65, 350, 185, 320, 145, 175, 25], 1.15),
  /** Out of the lens again: green-black rock, hot eyes, hot missiles. */
  warshipHunt: scheme(205, 165, [55, 25, 90, 5, 330, 300, 120, 25, 60], 1.05),
  /** Bullet time: nearly no color in the room, all of it in what flies. */
  warshipStill: scheme(275, 265, [60, 200, 90, 0, 150, 320, 130, 35, 95], 0.55),
  /** What the warship sees. Hunter's false color: everything cold, the ship burning. */
  warshipSight: [
    r([285, 275, 250], 0.13, 0.08, 0.74), r([280, 265, 235], 0.14, 0.08, 0.74), r([285, 250, 200], 0.12, 0.08, 0.8), r([300, 320, 350], 0.17, 0.09, 0.74),
    r([20, 60, 95], 0.19, 0.12, 0.95), r([250, 225, 200], 0.14, 0.09, 0.9), r([30, 70, 100], 0.18, 0.12, 0.94), r([330, 350, 15], 0.21, 0.1, 0.86),
    r([200, 185, 165], 0.14, 0.1, 0.9), r([290, 285, 280], 0.2, 0.09, 0.84), r([150, 135, 115], 0.2, 0.1, 0.93), r([290, 262, 215], 0.15, 0.07, 0.74),
    r([25, 65, 100], 0.2, 0.2, 0.97), r([10, 40, 80], 0.22, 0.2, 0.95), r([25, 60, 95], 0.19, 0.12, 0.95), r([30, 75, 105], 0.12, 0.1, 0.985),
  ],
  /** The folding room: blueprint blue against orange edges. */
  warshipFold: scheme(265, 245, [55, 235, 75, 20, 205, 285, 140, 40, 60], 1.1),
};

export const PHASE_PALETTES: Record<string, Palette> = {};
for (const [name, spec] of Object.entries(SPECS)) {
  const p = buildPalette(spec);
  PHASE_PALETTES[name] = p;
  extraPalettes.set(name, p);
}
