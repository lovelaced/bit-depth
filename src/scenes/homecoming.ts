// Bars 187 to 192. The planet turns out to be a picture on our own map display. The camera backs away
// from the glass into the pilot's seat, and the ship is hovering at the mine mouth, as in bar 0.
// The view around the glass is the opening scene at negative time, so the last frame runs into the first.
import { add, clamp, mix, mul, smooth, smoother, xform } from '../engine/math.ts';
import type { GlassPlane } from '../engine/indexed.ts';
import type { FrameState } from '../engine/types.ts';
import { COCKPIT_GLASS } from '../meshes/cockpit.ts';
import type { CockpitView } from '../meshes/cockpit.ts';
import { BAR, DURATION } from '../timeline.ts';
import { leanToGlass } from './seat.ts';

export const HOME = {
  from: 186.9, // the edge of the glass comes into view
  seated: 190.6,
  pixel: 190, // from here the planet is one pixel, and the whole frame is indexed
} as const;

/** Song time of the opening scene that belongs to time t of the ending. */
export const wrapped = (t: number): number => t - DURATION;

/** Turn the opening's state (at `wrapped(t)`) into the ending's. Returns where the planet is shown. */
export function homecoming(t: number, s: FrameState, v: CockpitView): GlassPlane {
  const lean = (b: number): number => 1 - smoother(HOME.from, HOME.seated, b);
  const bar = t / BAR;
  s.cam = leanToGlass(s.cam, v, lean(bar));
  s.prevCam = leanToGlass(s.prevCam, v, lean(bar - 1 / 90));
  // The color came out with us, so the rock starts gray. It seeps back in as we settle.
  const color = smooth(189, 191.7, bar);
  for (let i = 0; i < 256; i++) {
    s.palette.a[i * 3 + 1] *= color;
    s.palette.a[i * 3 + 2] *= color;
  }
  const G = COCKPIT_GLASS;
  const center = add(v.pos, xform(v.basis, G.center));
  // Planet light on the bezel and the dash.
  const shine = (1 - smooth(187.6, 189.6, bar)) * mix(1, 0.5, clamp(bar - 187));
  if (shine > 0) {
    s.lights.push({ pos: add(center, xform(v.basis, mul(G.basis.f, -0.16))), range: 0.9, lum: 0.9 * shine, ramp: 0, meshOnly: true });
  }
  return {
    center,
    basis: { r: xform(v.basis, G.basis.r), u: xform(v.basis, G.basis.u), f: xform(v.basis, G.basis.f) },
    halfW: G.halfW, halfH: G.halfH,
    ignoreMask: lean(bar) > 0.9999,
  };
}
