// Places the spinning pickups along the way in. Each sits exactly where the ship will be at its marker.
import type { MeshInstance } from '../engine/meshlayer.ts';
import { TAU, add, clamp, hash, smooth, xform } from './util.ts';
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

/** This one hangs right in front of an eye. It comes out of the pupil as it opens, instead of covering it up. */
const BORN = 50;

const grow = (o: MeshInstance, k: number): void => {
  const q = o.scale ?? 1;
  o.scale = typeof q === 'number' ? q * k : [q[0] * k, q[1] * k, q[2] * k];
};

export function placePickups(ctx: Ctx, s: FrameState, now: Flight, t: number): void {
  const bar = t / BAR;
  const out: { mesh: string; inst: MeshInstance }[] = [];
  let flash = 0;
  for (const p of LIST) {
    const ahead = p.bar - bar;
    if (ahead < -0.4 || ahead > (p.bar === BORN ? 0.34 : 2.6)) continue;
    if (ahead <= 0) { // collected: a short flare of its color in the cockpit
      const k = Math.exp(ahead * BAR * 9) * (ctx.calm ? 0.35 : 1);
      if (p.kind <= PICKUP.KEY_RED) flash = Math.max(flash, k);
      const ramp = p.kind <= PICKUP.KEY_RED ? KEY_RAMP[p.kind] : [RAMP.PHOSPHOR, RAMP.COLD, RAMP.SODIUM][p.kind - 3];
      // Mostly inside the cockpit. Only a little spills onto the walls, or the whole frame would turn one color.
      const pos = add(s.cam.pos, xform(s.cam.basis, [0, -0.2, 1.2]));
      s.lights.push({ pos, range: 8, lum: 2.2 * k, ramp, meshOnly: true }, { pos, range: 9, lum: 0.5 * k, ramp });
      continue;
    }
    const f = flightAt(ctx.world, p.bar, ctx.calm);
    const pose = relate(ctx.world, f, now);
    const at = add(pose.pos, xform(pose.basis, [0, -0.35, 0]));
    const from = out.length;
    pickupInstances(at, pose.basis, p.kind, t, p.seed, p.wild, out);
    // Infected pickups come apart into copies of themselves that whirl around the real one and close in as we reach it.
    const copies = ctx.calm || p.wild < 0.05 ? 0 : p.wild < 0.35 ? 2 : p.wild < 0.7 ? 3 : 5;
    for (let c = 0; c < copies; c++) {
      const a = TAU * (c / copies + (p.seed > 0.5 ? 1 : -1) * (t / BAR) * (0.8 + p.wild * 1.2));
      const r = (0.9 + 1.5 * p.wild) * smooth(0.02, 0.5, ahead) * (1 + 0.25 * Math.sin(t * 5 + c));
      const q = add(at, xform(pose.basis, [Math.cos(a) * r, Math.sin(a) * r * 0.8, 0.8 * Math.sin(a * 2 + c)]));
      const k = out.length;
      pickupInstances(q, pose.basis, p.kind, t + c * 0.11, (p.seed + c * 0.31) % 1, p.wild, out);
      for (let j = k; j < out.length; j++) grow(out[j].inst, 0.5);
    }
    // They collapse into the ship at the last moment, or they would fill the frame with light and cut through the dash.
    const size = (p.kind <= PICKUP.KEY_RED ? 1.55 : 1.25) * (smooth(0, p.wild > 0 ? 0.2 : 0.24, ahead) + 0.02) * (p.bar === BORN ? 1 - smooth(0.22, 0.34, ahead) : 1);
    for (let j = from; j < out.length; j++) grow(out[j].inst, size);
    if (ahead < 0.03) out.length = from; // inside the nose by now. Its light stays on until the flash takes over.
    const ramp = p.kind <= PICKUP.KEY_RED ? KEY_RAMP[p.kind] : [RAMP.PHOSPHOR, RAMP.COLD, RAMP.SODIUM][p.kind - 3];
    s.lights.push({ pos: at, range: 12, lum: 2.4 * smooth(2.6, 2.2, ahead), ramp });
  }
  for (const o of out) ctx.props.push(o.mesh, o.inst);
  ctx.cockpit.view.keys = keysAt(bar);
  ctx.cockpit.view.keyFlash = flash;
}
