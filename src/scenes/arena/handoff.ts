// Bars 151 to 152.4: the last moments in the arena are flown on the escape's own flight path, seen from
// the other side of the portal. Both scenes then agree on every position, whichever one is drawing.
import { BAR } from '../../timeline.ts';
import { PALETTES, cycleRamps, mixPalettes } from '../../engine/palettes.ts';
import type { Palette } from '../../engine/palettes.ts';
import { RAMP } from '../../engine/ramps.ts';
import { add, invB, mixB, mul, mulB, sub, xform } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { flightAt, relate } from '../../world/flight.ts';
import type { MineWorld } from '../../world/route.ts';
import { escapeSpeed } from '../../world/speed.ts';
import { ARENA_EXIT } from './choreo.ts';
import type { Pose } from './choreo.ts';

/** From this bar on, the wall inside the exit portal is a real hole. The mine has to be drawn behind it. */
export const EXIT_OPEN = 150.6;
const START = 152;

/** What the mine layer needs while the camera is still in arena coordinates. Assign it onto MineFx. */
export interface MineView {
  /** 1 while the camera is on the arena's side of the portal. */
  outside: number;
  startSeg: number;
  toSeg: Pose;
}
export interface Handoff {
  mineView(bar: number): MineView;
  /** The pilot's eye in arena space: ship attitude, and the camera that lags half a step behind it. */
  ride(bar: number): { ship: Pose; cam: Pose; speed: number };
}

export function createHandoff(world: MineWorld, calm = false): Handoff {
  const last = world.mine.segs[world.escape[world.escape.length - 1]];
  const E = last.exitBasis;
  // The portal as we meet it: forward points into the mine, against the segment's own exit direction.
  const mouth: Pose = { pos: last.exitPos, basis: { r: mul(E.r, -1), u: E.u, f: mul(E.f, -1) } };
  const rot: Basis = mulB(mouth.basis, invB(ARENA_EXIT.basis));
  const toSeg: Pose = { pos: sub(mouth.pos, xform(rot, ARENA_EXIT.pos)), basis: rot };
  const back = invB(rot);
  const ref = flightAt(world, START, calm);
  const toArena = (p: { pos: V3; basis: Basis }): Pose => ({ pos: xform(back, sub(p.pos, toSeg.pos)), basis: mulB(back, p.basis) });
  const at = (bar: number): Pose => {
    const p = toArena(relate(world, flightAt(world, bar, calm), ref));
    if (bar >= START) return p;
    // The escape's distance is only defined from bar 152. Run it backwards at the same speed and acceleration.
    const x = START - bar;
    const v = (escapeSpeed(START) - ((escapeSpeed(START + 1) - escapeSpeed(START)) * x) / 2) * BAR * x;
    return { pos: add(p.pos, mul(ARENA_EXIT.basis.f, -v)), basis: p.basis };
  };
  return {
    mineView(bar) {
      const here = at(bar);
      if (here.pos[2] < ARENA_EXIT.pos[2]) return { outside: 1, startSeg: last.id, toSeg };
      // Through the portal. The camera moves from segment to segment, so the transform does too.
      const { ship } = flightAt(world, bar, calm);
      const r = mulB(ship.basis, invB(here.basis));
      return { outside: 0, startSeg: ship.seg, toSeg: { pos: sub(ship.pos, xform(r, here.pos)), basis: r } };
    },
    ride(bar) {
      const ship = at(bar);
      const late = at(bar - 0.05);
      return { ship, cam: { pos: ship.pos, basis: mixB(ship.basis, late.basis, 0.5) }, speed: escapeSpeed(bar) };
    },
  };
}

/** The palette src/scenes/escape.ts opens with. */
export function escapePalette(out: Palette, bar: number): void {
  mixPalettes(out, PALETTES.acid, PALETTES.meat, 0.5 + 0.5 * Math.sin(bar * 0.9));
  mixPalettes(out, out.slice(), PALETTES.mine, 0.45);
  cycleRamps(out, [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C], Math.floor(bar * 4 + 1e-6));
}
