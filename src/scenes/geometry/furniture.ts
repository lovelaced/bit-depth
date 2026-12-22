// The third room: everything that stood on its floor is overhead, and some of it has let go.
import { GFLAG } from '../../engine/meshlayer.ts';
import type { MeshInstance, MeshLayer } from '../../engine/meshlayer.ts';
import { RAMP } from '../../engine/ramps.ts';
import type { FrameState } from '../../engine/types.ts';
import { FURNITURE_NAMES, PROPS } from '../../meshes/props.ts';
import { HALL, hallFrame, hallPoint } from '../../world/hall.ts';
import { TAU, add, hash, mulB, noise1, xform, ypr } from '../util.ts';

type Name = (typeof FURNITURE_NAMES)[number];
interface Item {
  mesh: Name;
  /** Circuits flown around the pillar, 2 to 3 for this room. */
  turn: number;
  radius: number;
  /** Meters below the overhead floor, or null when it still stands there. */
  drop: number | null;
  scale: number;
  yaw: number;
  /** Tumble in radians per second. */
  spin?: number;
}
/** How far each piece reaches below its own origin, so it can stand on the overhead floor. */
const FOOT: Record<Name, number> = { table: 0.45, chair: 0.5, floor_lamp: 0.9, bookshelf: 1.05, bathtub: 0.52, piano: 0.8 };

const ITEMS: Item[] = [
  // Still standing, on the ceiling.
  { mesh: 'floor_lamp', turn: 2.06, radius: 15.5, drop: null, scale: 1.7, yaw: 0 },
  { mesh: 'bookshelf', turn: 2.13, radius: 18.6, drop: null, scale: 1.9, yaw: 0 },
  { mesh: 'table', turn: 2.22, radius: 17.5, drop: null, scale: 1.8, yaw: 0.4 },
  { mesh: 'chair', turn: 2.19, radius: 16, drop: null, scale: 1.8, yaw: 2.0 },
  { mesh: 'floor_lamp', turn: 2.33, radius: 15, drop: null, scale: 1.7, yaw: 0 },
  { mesh: 'bookshelf', turn: 2.375, radius: 22, drop: null, scale: 1.9, yaw: 0.8 },
  { mesh: 'table', turn: 2.52, radius: 17, drop: null, scale: 1.8, yaw: 1.2 },
  { mesh: 'chair', turn: 2.55, radius: 15.4, drop: null, scale: 1.8, yaw: 3.6 },
  { mesh: 'floor_lamp', turn: 2.62, radius: 16.5, drop: null, scale: 1.7, yaw: 0 },
  { mesh: 'bookshelf', turn: 2.74, radius: 18.4, drop: null, scale: 1.9, yaw: 0 },
  { mesh: 'floor_lamp', turn: 2.88, radius: 15.5, drop: null, scale: 1.7, yaw: 0 },
  // Adrift. The piano comes past first and the bathtub follows it.
  { mesh: 'chair', turn: 2.10, radius: 8.6, drop: 3.4, scale: 1.7, yaw: 1, spin: 0.7 },
  { mesh: 'piano', turn: 2.27, radius: 16.6, drop: 3.4, scale: 1.9, yaw: 2.4, spin: 0.22 },
  { mesh: 'chair', turn: 2.36, radius: 9, drop: 6.6, scale: 1.7, yaw: 4, spin: -0.8 },
  { mesh: 'bathtub', turn: 2.47, radius: 16.4, drop: 4.2, scale: 2.0, yaw: 0.6, spin: 0.3 },
  { mesh: 'floor_lamp', turn: 2.56, radius: 9, drop: 2.6, scale: 1.6, yaw: 0, spin: 0.5 },
  { mesh: 'table', turn: 2.68, radius: 16.5, drop: 4.8, scale: 1.8, yaw: 0.2, spin: -0.35 },
  { mesh: 'piano', turn: 2.83, radius: 17, drop: 3.6, scale: 1.9, yaw: 5.2, spin: -0.2 },
  { mesh: 'chair', turn: 2.90, radius: 9.2, drop: 3.2, scale: 1.7, yaw: 2.2, spin: 0.6 },
];

export function addFurniture(l: MeshLayer): void {
  for (const n of FURNITURE_NAMES) l.add(n, PROPS[n].build(), ITEMS.filter((i) => i.mesh === n).length);
}

/**
 * Place what can be seen from quarter `k` when we have flown `turn` circuits. `swell` lifts the lamps
 * with the kick, `note` makes the pianos answer the organ, `other` is true while we are still outside.
 */
export function drawFurniture(l: MeshLayer, s: FrameState, k: number, turn: number, t: number, swell: number, note: number, other: boolean): void {
  ITEMS.forEach((q, i) => {
    const ahead = q.turn - turn;
    if (ahead < -0.12 || ahead > 0.42) return; // beyond that, the pillar is in the way or it is another room
    const h = hash(i * 17 + 3);
    const loose = q.drop !== null;
    const drift = loose ? noise1(t * 0.35 + h * 40, i) : 0;
    const y = loose ? HALL.HOME_TOP - q.drop! + drift * 0.5 : HALL.HOME_TOP - FOOT[q.mesh] * q.scale;
    const angle = q.turn * TAU + (loose ? 0.05 * noise1(t * 0.27 + h * 9, i + 50) : 0);
    const spin = (q.spin ?? 0) * (t - 127.5);
    const frame = hallFrame(k, angle);
    const inst: MeshInstance = {
      pos: hallPoint(k, angle, q.radius, y),
      // Roll by half a turn: their down is our up.
      basis: mulB(frame, mulB(ypr(q.yaw + spin * 0.6, loose ? 0.35 * Math.sin(spin + h * 6) : 0, Math.PI + (loose ? 0.5 * Math.sin(spin * 0.8 + h * 9) : 0)), ypr(0, 0))),
      scale: q.scale, seed: h, id: i + 5, flags: other ? GFLAG.ALT : 0,
      emit: q.mesh === 'floor_lamp' ? 1 + 0.35 * swell : 1,
      flash: q.mesh === 'piano' ? 0.10 * note : 0,
    };
    l.push(q.mesh, inst);
    if (q.mesh === 'floor_lamp') {
      s.lights.push({ pos: add(inst.pos, xform(inst.basis!, [0, 0.5 * q.scale, 0])), range: 17, lum: 7.5 * (1 + 0.3 * swell), ramp: RAMP.SODIUM });
    }
  });
}
