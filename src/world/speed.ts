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
/** Meters from the hover point to where we are at a bar on the way in (bars 0 to 80). */
export const distanceAtBar = (bar: number): number => inbound.at(clamp(bar, 0, 80));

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
