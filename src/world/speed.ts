// How far along the route we are at any moment. World motion is an authored function of song time.
import { Integral, clamp, mix, smooth } from '../engine/math.ts';

// Speeds in m/s from the brief, with short ramps so velocity stays continuous.
const speed = (bar: number): number => {
  const keys: [number, number][] = [
    [0, 0], [2.6, 0.8], [4.4, 12], [23.5, 12], [24.5, 16], [39, 16], [39.25, 13], [40.25, 24], [71.5, 24], [72.5, 20], [80, 20],
  ];
  for (let i = 0; i + 1 < keys.length; i++) {
    const [a, va] = keys[i];
    const [b, vb] = keys[i + 1];
    if (bar < b) return mix(va, vb, smooth(a, b, bar));
  }
  return 20;
};
const inbound = new Integral((b) => speed(b) * 1.5, 0, 80, 3200);
/** Meters from the hover point to where we are at a bar on the way in (bars 0 to 80, then around the pillar). */
export const distanceAtBar = (bar: number): number => inbound.at(clamp(bar, 0, 80)) + (bar > 80 ? hallMeters(bar) : 0);

// ---- Scene 4: three circuits of the pillar, bars 80 to 91 -----------------------------------------
// One circuit is what 20 m/s covers in 2.5 bars. A small push in the third circuit pays for braking
// early, so the third one still closes exactly on bar 87.5 and the ship is slow and level by bar 88.
export const CIRCUIT = 75;
export const HALL_LAST_BAR = 91;
const hallSpeed = (bar: number, push: number): number => {
  const keys: [number, number][] = [[80, 20], [85.3, 20], [86.1, push], [86.4, push], [88.4, 5], [90.6, 0.8], [HALL_LAST_BAR, 0.8]];
  for (let i = 0; i + 1 < keys.length; i++) if (bar < keys[i + 1][0]) return mix(keys[i][1], keys[i + 1][1], smooth(keys[i][0], keys[i + 1][0], bar));
  return 0.8;
};
const hallFor = (push: number) => new Integral((b) => hallSpeed(b, push) * 1.5, 80, HALL_LAST_BAR, 1100);
const hall = ((): Integral => { // the distance is linear in `push`, so two samples give the exact answer
  const a = hallFor(20).at(87.5);
  const b = hallFor(24).at(87.5);
  return hallFor(20 + (4 * (3 * CIRCUIT - a)) / (b - a));
})();
const hallMeters = (bar: number): number => hall.at(clamp(bar, 80, HALL_LAST_BAR));

/** The hover point is this far from the start of the yard segment. */
export const HOVER = 25;

// The escape: 45 rising to 90 m/s over bars 152 to 176.
const ESC0 = 152;
const ESC1 = 176;
export const escapeSpeed = (bar: number): number => mix(45, 90, clamp((bar - ESC0) / (ESC1 - ESC0)));
/** Meters still to fly before the mouth, at a bar of the escape. */
export const metersToMouth = (bar: number): number => {
  const x = clamp(bar, ESC0, ESC1);
  return ((escapeSpeed(x) + 90) / 2) * (ESC1 - x) * 1.5;
};
