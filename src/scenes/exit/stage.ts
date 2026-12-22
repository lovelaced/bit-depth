// Where everything in local space stands, in meters. Same axes as planet space.
import { add, clamp, mix, mul, mulB, noise1, smooth, smoother, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { SHIP } from '../../meshes/ship.ts';
import { BAR } from '../../timeline.ts';

const RAD = Math.PI / 180;
const T0 = 176 * BAR;
export const dirOf = (yaw: number, pitch: number): V3 => ypr(yaw * RAD, pitch * RAD).f;

/** Direction we leave the crater in, and the surface it is cut into. */
export const FLIGHT = dirOf(8, 2);
export const MOON_NORMAL = dirOf(4, 30);

/** Meters flown since the exit: 90 m/s bleeding away to a drift. */
const flown = (s: number): number => {
  const x = Math.max(s, -0.5);
  return 90 * 0.62 * (1 - Math.exp(-x / 0.62)) + 9 * 2.4 * (1 - Math.exp(-Math.max(x, 0) / 2.4)) ;
};
const lateral = (b: number): V3 => [mix(0, -15, smoother(179.2, 184.4, b)), mix(0, -1.5, smooth(179, 184, b)), 0];

/** By the time the white clears the camera has slipped out of the cockpit and trails the ship. */
export function localCam(t: number): V3 {
  const b = t / BAR;
  const s = t - T0;
  const lift = Math.pow(clamp((b - 183.7) / 1.6), 2.2) * 260;
  return add(add(mul(FLIGHT, flown(s)), lateral(b)), [0, lift, -lift * 0.35]);
}

export interface ShipPose {
  pos: V3;
  basis: Basis;
  thrust: number;
}
export function shipAt(t: number): ShipPose {
  const b = t / BAR;
  const s = Math.max(t - T0, -0.2);
  // It pulls ahead and sinks below the horizon line, then slides left under the lettering and shrinks against the world.
  const gap = 6.5 + 9.5 * (1 - Math.exp(-Math.pow(Math.max(s, 0) / 0.95, 1.7))) + mix(0, 34, smooth(179.6, 184.6, b));
  const yaw = 4 + mix(0, -12, smoother(176.3, 177.8, b)) + mix(0, 3, smoother(178, 180, b)) + mix(0, -49, smoother(179.8, 184.2, b));
  const pitch = mix(-9, -27, smoother(176.1, 177.7, b)) + mix(0, 3, smoother(179.5, 184, b));
  const eye: V3 = [0, -1.5 * Math.exp(-Math.max(s, 0) * 2.5), -0.45];
  const pos = add(add(add(mul(FLIGHT, flown(s)), lateral(b)), mul(dirOf(yaw, pitch), gap)), eye);
  const heading = mix(8, -34, smoother(176.2, 178.6, b)) - 22 * smoother(179.5, 183, b) + noise1(t * 0.3, 3) * 2;
  const roll = -16 * smoother(176.2, 177.3, b) + 24 * smoother(177.6, 179.6, b) - 30 * smoother(179.8, 182.4, b) + noise1(t * 0.42, 7) * 2.5;
  return { pos, basis: ypr(heading * RAD, (mix(2, 7, smooth(176.5, 179, b)) + noise1(t * 0.35, 5) * 1.5) * RAD, roll * RAD), thrust: Math.exp(-Math.max(s, 0) / 0.4) };
}

export interface Sign {
  /** Small line above, large line below. */
  role: string | null;
  text: string;
  /** Bars during which every letter is in place. */
  from: number;
  to: number;
  /** Framing relative to the camera at the middle of that window. */
  yaw: number;
  pitch: number;
  dist: number;
  width: number; // m
  turn: number; // degrees turned from the camera toward the sun
  lean: number; // degrees, face tipped down toward the planet
  /** Side the letters arrive from: 1 right, -1 left. */
  side: 1 | -1;
  /** Where they go afterward, m in the sign's frame. Negative z is toward the viewer. */
  exit: V3;
}
export const signPose = (s: Sign): { pos: V3; basis: Basis } => {
  const pos = add(localCam(((s.from + s.to) / 2) * BAR), mul(dirOf(s.yaw, s.pitch), s.dist));
  // Letters are built facing -z (toward the viewer) with +x to the viewer's right.
  return { pos, basis: mulB(ypr((s.yaw - s.turn) * RAD, 0), ypr(0, s.lean * RAD)) };
};

/**
 * Letters are loose metal in free fall. They tumble in from the sunward side, line up, hold, and tumble on.
 * x, y: place in the word; order: 0..1 from left to right. Returns an offset and spin in the sign's frame.
 */
export function letterDrift(s: Sign, seed: number, order0: number, t: number): { offset: V3; spin: Basis; away: boolean } {
  const order = s.side > 0 ? order0 : 1 - order0; // the far side of the word arrives first
  const b = t / BAR;
  const h = (k: number) => noise1(seed * 7.77 + k * 3.31 + 0.5, k + 40);
  const inn = 1 - smoother(s.from - 1.0 + 0.25 * order - 0.25, s.from - 0.25 + 0.25 * order, b);
  const out = smoother(s.to + 0.2 * order0, s.to + 0.85 + 0.2 * order0, b);
  const live = (b - (s.from + s.to) / 2) * 0.5; // never quite still
  const x = s.side * inn * (s.width * 0.5 + 34) + out * s.exit[0] * (1 + 0.35 * h(2));
  const y = inn * (17 + h(1) * 9) + out * s.exit[1] * (1 + 0.3 * h(13));
  const z = inn * (h(3) * 10 + 8) + out * s.exit[2] * (1 + 0.35 * h(4));
  const yaw = -inn * (2.4 + h(5)) + out * (2.0 + h(6)) + live * 0.035 + 0.02 * h(10);
  const pitch = inn * h(7) * 2.6 + out * h(8) * 2.4 + live * 0.02 * h(11);
  return { away: inn >= 1 || out >= 1, offset: [x, y + 0.05 * Math.sin(live * 2 + seed), z], spin: ypr(yaw, pitch, (inn + out) * h(9) * 1.2 + live * 0.012 * h(12)) };
}

/** Vapor left behind by the broken engine. Each puff is born on the ship's path and then drifts. */
export const PUFFS = 120;
export function writePuffs(out: Float32Array, t: number): void {
  const step = 0.06;
  const k0 = Math.floor((t - T0) / step);
  for (let i = 0; i < PUFFS; i++) {
    const k = k0 - i;
    const born = T0 + k * step;
    const age = t - born;
    const o = i * 8;
    out.fill(0, o, o + 8);
    if (k < 4 || age < 0) continue;
    const p = shipAt(born);
    const from = add(p.pos, xform(p.basis, add(SHIP.engines[0], [0, 0.1, 0.4])));
    const vel = add(add(mul(p.basis.f, -0.9), mul(p.basis.r, -1.5)), [noise1(k * 1.7, 11) * 0.35, 0.15 + noise1(k * 2.3, 13) * 0.3, noise1(k * 1.9, 17) * 0.35]);
    const q = add(from, mul(vel, age));
    out[o] = q[0];
    out[o + 1] = q[1];
    out[o + 2] = q[2];
    out[o + 3] = 0.15 + 0.42 * Math.pow(age, 0.85);
    out[o + 4] = 0.40 * Math.exp(-age / 1.25) * smooth(0, 0.3, age) * smooth(8, 26, k) * (0.6 + 0.4 * noise1(k * 0.9, 19));
    out[o + 5] = ((k * 0.61803) % 1 + 1) % 1;
  }
}

/** Rock thrown out of the shaft with us. */
export const ROCKS = 34;
export function rockAt(i: number, t: number): { pos: V3; basis: Basis; scale: number } {
  const s = Math.max(t - T0, 0);
  const h = (k: number) => noise1(i * 13.37 + k * 5.1 + 0.5, k);
  const speed = 26 + 24 * Math.abs(h(1));
  const out: V3 = [h(2) * 0.55, h(3) * 0.42 - 0.12, 0];
  const d = add(FLIGHT, out);
  const start: V3 = [h(4) * 9, h(5) * 7 - 2, 8 + 26 * Math.abs(h(6))];
  const m = speed * 1.1 * (1 - Math.exp(-s / 1.1)) + 7 * s;
  return {
    pos: add(start, mul(d, m)), scale: 0.18 + 0.85 * Math.pow(Math.abs(h(7)), 2.2),
    basis: ypr(h(8) * 3 + s * h(9) * 2.4, h(10) * 3 + s * h(11) * 2, s * h(12)),
  };
}
