// The palette is 16 ramps of 16 shades. Every named palette keeps the same meaning for each ramp,
// so a palette change recolors the world without any geometry knowing about it.
export const RAMP = {
  ROCK: 0, // grey-brown mine rock
  SLATE: 1, // cool rock
  STEEL: 2, // neutral metal
  RUST: 3,
  SODIUM: 4, // orange lamp light
  COLD: 5, // the one cold blue
  HAZARD: 6, // warning yellow
  VEIN_A: 7, // mined color
  VEIN_B: 8,
  VEIN_C: 9,
  ACID: 10,
  FLESH: 11, // organic walls and liquid
  HULL: 12, // our ship
  TRIM: 13, // ship accents and running lights
  PHOSPHOR: 14, // cockpit displays
  WHITE: 15, // white-hot, paper, eyes
} as const;
export type RampName = keyof typeof RAMP;
