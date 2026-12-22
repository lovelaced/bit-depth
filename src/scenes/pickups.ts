// Places the spinning pickups along the way in. Each sits exactly where the ship will be at its marker.
import type { MeshInstance } from '../engine/meshlayer.ts';
import { add, clamp, hash, smooth, xform } from './util.ts';
import type { FrameState } from '../engine/types.ts';
import { RAMP } from '../engine/ramps.ts';
import { KEY_RAMP, pickupInstances } from '../meshes/pickups.ts';
import { PICKUP, markers } from '../score/markers.ts';
import { BAR } from '../timeline.ts';
import { flightAt, relate } from '../world/flight.ts';
import type { Flight } from '../world/flight.ts';
import type { Ctx } from './context.ts';

const LIST = markers('pickup').map((m, i) => ({ bar: m.bar, kind: m.value, seed: hash(i * 77 + 5), wild: clamp((m.bar - 39) / 26) }));

/** Bitmask of keys held at a bar: 1 blue, 2 yellow, 4 red. */
export const keysAt = (bar: number): number =>
  LIST.reduce((k, p) => (p.kind <= PICKUP.KEY_RED && bar >= p.bar ? k | (1 << p.kind) : k), 0);

export function placePickups(ctx: Ctx, s: FrameState, now: Flight, t: number): void {
  const bar = t / BAR;
  const out: { mesh: string; inst: MeshInstance }[] = [];
  let flash = 0;
  for (const p of LIST) {
    const ahead = p.bar - bar;
    if (ahead < -0.4 || ahead > 2.6) continue;
    if (ahead <= 0) { // collected: a short flare of its color in the cockpit
      const k = Math.exp(ahead * BAR * 9);
      if (p.kind <= PICKUP.KEY_RED) flash = Math.max(flash, k);
      const ramp = p.kind <= PICKUP.KEY_RED ? KEY_RAMP[p.kind] : [RAMP.PHOSPHOR, RAMP.COLD, RAMP.SODIUM][p.kind - 3];
      s.lights.push({ pos: add(s.cam.pos, xform(s.cam.basis, [0, -0.2, 1.2])), range: 14, lum: 3.2 * k, ramp });
      continue;
    }
    const f = flightAt(ctx.world, p.bar, ctx.calm);
    const pose = relate(ctx.world, f, now);
    const at = add(pose.pos, xform(pose.basis, [0, -0.35, 0]));
    pickupInstances(at, pose.basis, p.kind, t, p.seed, p.wild, out);
    const ramp = p.kind <= PICKUP.KEY_RED ? KEY_RAMP[p.kind] : [RAMP.PHOSPHOR, RAMP.COLD, RAMP.SODIUM][p.kind - 3];
    s.lights.push({ pos: at, range: 12, lum: 2.4 * smooth(2.6, 2.2, ahead), ramp });
  }
  for (const o of out) ctx.props.push(o.mesh, o.inst);
  ctx.cockpit.view.keys = keysAt(bar);
  ctx.cockpit.view.keyFlash = flash;
}
