// The exit's camera, lens and staging. Pure functions of song time.
import { clamp, mix, mulB, smooth, smoother, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { BAR } from '../../timeline.ts';
import { COCKPIT_GLASS } from '../../meshes/cockpit_model.ts';

/** Width of the map display on screen from the pilot's seat (80 degree view), as a fraction of the frame. */
const GLASS_SPAN = COCKPIT_GLASS.halfW / (COCKPIT_GLASS.center[2] * Math.tan((40 * Math.PI) / 180));
const RAD = Math.PI / 180;
export const PLANET_R = 2000;
const ALT = 160; // km
/** Light comes from a little higher than the visible disc, so the ground is not lost in dusk. */
export const SUN_EL = 9 * RAD;
const SUN_SEEN_EL = 4.2 * RAD;
export const SUN_AZ = 31 * RAD;
const toward = (el: number): V3 => [Math.cos(el) * Math.sin(SUN_AZ), Math.sin(el), Math.cos(el) * Math.cos(SUN_AZ)];
export const SUN: V3 = toward(SUN_EL);
export const SUN_SEEN: V3 = toward(SUN_SEEN_EL);
/** Key light for the ship and the lettering, swung wide of the real sun so faces catch some of it. */
const KEY_EL = 20 * RAD;
const KEY_AZ = 90 * RAD;
export const KEY: V3 = [Math.cos(KEY_EL) * Math.sin(KEY_AZ), Math.sin(KEY_EL), Math.cos(KEY_EL) * Math.cos(KEY_AZ)];

export interface ExitCam {
  pos: V3; // km from the planet's center
  basis: Basis;
  fovX: number;
  exposure: number;
  white: number;
  stars: number;
  dot: number;
  dotR: number; // as a fraction of frame width
  pull: number; // 0..1 along the retreat
}

/** Rotation that carries +Y toward the horizontal direction h by angle a. */
const tilt = (h: V3, a: number): Basis => {
  const s = Math.sin(a), c = Math.cos(a), k = 1 - c;
  // axis = Y x h
  const x = h[2], z = -h[0];
  return {
    r: [c + x * x * k, z * s, x * z * k],
    u: [-z * s, c, x * s],
    f: [x * z * k, -x * s, c + z * z * k],
  };
};

export function exitCam(t: number): ExitCam {
  const b = t / BAR;
  // Orientation: come out looking up at the sun and the limb, then settle down onto the world.
  const settle = smoother(176, 178.6, b);
  let pitch = mix(-7, -17.5, settle);
  let yaw = mix(9, 1.5, smoother(176, 179.5, b));
  let roll = mix(-9, 1.5, smoother(176, 180, b));
  // Slow drift through the credits: more planet each time.
  pitch += mix(0, -2.5, smoother(179.0, 181.5, b)) + mix(0, -2.5, smoother(181.5, 183.8, b));
  yaw += mix(0, -25, smoother(178.0, 180.8, b)) + mix(0, -15, smoother(180.9, 183.6, b));
  roll += 1.2 * Math.sin((b - 178) * 0.7) * smooth(178, 180, b);
  let fov = mix(104, 66, smoother(176, 178.2, b));
  fov = mix(fov, 60, smooth(179, 184, b));

  // The retreat: rise, turn toward the planet's face, and swing to its sunlit side.
  const x = clamp((b - 183.6) / (190 - 183.6));
  // Ease in, then recede at a constant rate, then drop away in the last half bar: a small disc at 189.5, a point at 190.
  const e = (x < 0.3 ? (x * x) / 0.6 : x - 0.15) / 0.85;
  const eN = 0.74 * e + 0.26 * Math.pow(e, 12);
  fov = mix(fov, 50, smooth(184, 187, b));
  // By now this picture is on the map display, which spans 0.2 of the frame: the planet ends as one pixel of 960.
  const dEnd = PLANET_R * ((960 * GLASS_SPAN) / Math.tan(25 * RAD));
  const alt = ALT * Math.pow(dEnd / ALT, eN);
  const face = smoother(183.7, 187.1, b);
  pitch = mix(pitch, -90, face);
  yaw = mix(yaw, 0, face);
  roll = mix(roll, 0, face);

  const drift = tilt([0, 0, 1], ((b - 178) * 9.0 * BAR) / PLANET_R);
  const swing = tilt([Math.sin(SUN_AZ), 0, Math.cos(SUN_AZ)], 38 * RAD * smoother(184, 188.5, b));
  const place = mulB(swing, drift);
  const basis = mulB(place, ypr(yaw * RAD, pitch * RAD, roll * RAD));
  const pos = xform(place, [0, PLANET_R + alt, 0]);

  // Eyes adjusting: a white-out that clears within the first beat and a half.
  const s = t - 176 * BAR;
  const white = s <= 0 ? 1 : Math.exp(-Math.pow(s / 0.17, 1.6));
  const adapt = 1 + 5.5 * Math.exp(-Math.max(s, 0) / 0.24);
  const exposure = 2.6 * adapt * mix(1, 0.96, smooth(185, 187.5, b));

  // Below a few pixels, hand over to an exact disc.
  const r = PLANET_R / Math.sqrt(Math.max((PLANET_R + alt) ** 2 - PLANET_R ** 2, 1)) / Math.tan((fov / 2) * RAD) / 2;
  const dot = smooth(0.0052, 0.0022, r);
  return {
    pos, basis, fovX: fov * RAD, exposure, white,
    stars: 1 - smooth(186.5, 189, b),
    dot: b > 187 ? dot : 0,
    dotR: Math.max(r, 0.5 / 960),
    pull: x,
  };
}
