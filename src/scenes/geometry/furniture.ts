// The third room: everything that stood on its floor is overhead, and some of it has let go.
import { GFLAG } from '../../engine/meshlayer.ts';
import type { MeshLayer } from '../../engine/meshlayer.ts';
import { RAMP } from '../../engine/ramps.ts';
import type { FrameState } from '../../engine/types.ts';
import { VERTEX_STRIDE } from '../../meshes/mesh.ts';
import type { MeshData } from '../../meshes/mesh.ts';
import { FURNITURE_NAMES, PROPS } from '../../meshes/props.ts';
import { HALL, hallFrame, hallPoint } from '../../world/hall.ts';
import { CIRCUIT, distanceAtBar } from '../../world/speed.ts';
import { BAR } from '../../timeline.ts';
import { TAU, add, hash, mulB, noise1, smooth, sub, xform, ypr } from '../util.ts';
import type { Basis } from '../util.ts';

type Name = (typeof FURNITURE_NAMES)[number];
/** Stands where it always stood, on the overhead floor. `turn` counts circuits around the pillar, 2 to 3 here. */
interface Still { mesh: Name; turn: number; radius: number; scale: number; yaw: number }
/**
 * Adrift. It turns around the pillar the way we do, at a third of our speed, so we have time to see it.
 * `at` is the bar at which it hangs 85 degrees ahead of us, in the open view beside the pillar.
 */
interface Loose { mesh: Name; at: number; radius: number; y: number; scale: number; yaw: number; tilt: number; spin: number; pitch?: number }

/** How far each piece reaches below its own origin, so it can stand on the overhead floor. */
const FOOT: Record<Name, number> = { table: 0.45, chair: 0.5, floor_lamp: 0.9, bookshelf: 1.05, bathtub: 0.52, piano: 0.8 };

const STILL: Still[] = [
  { mesh: 'floor_lamp', turn: 2.06, radius: 15.5, scale: 1.7, yaw: 0 },
  { mesh: 'bookshelf', turn: 2.13, radius: 18.6, scale: 1.9, yaw: 0 },
  { mesh: 'floor_lamp', turn: 2.33, radius: 15, scale: 1.7, yaw: 0 },
  { mesh: 'table', turn: 2.30, radius: 18, scale: 1.8, yaw: 0.4 },
  { mesh: 'chair', turn: 2.27, radius: 16.6, scale: 1.8, yaw: 2.0 },
  { mesh: 'bookshelf', turn: 2.375, radius: 22, scale: 1.9, yaw: 0.8 },
  { mesh: 'floor_lamp', turn: 2.62, radius: 16.5, scale: 1.7, yaw: 0 },
  { mesh: 'bookshelf', turn: 2.74, radius: 18.4, scale: 1.9, yaw: 0 },
  { mesh: 'floor_lamp', turn: 2.88, radius: 15.5, scale: 1.7, yaw: 0 },
];
const LOOSE: Loose[] = [
  { mesh: 'bathtub', at: 85.0, radius: 9.2, y: 0.2, scale: 1.7, yaw: 0.5, tilt: 0.35, spin: 0.35 },
  { mesh: 'chair', at: 85.35, radius: 14.5, y: 1.4, scale: 1.7, yaw: 1, tilt: 0.7, spin: 0.7 },
  { mesh: 'piano', at: 86.0, radius: 14.9, y: 0.7, scale: 2.2, yaw: 0.8, tilt: 0.15, spin: 0.2, pitch: 0.7 },
  { mesh: 'chair', at: 86.0, radius: 9, y: -1.0, scale: 1.7, yaw: 4, tilt: 0.8, spin: -0.8 },
  { mesh: 'floor_lamp', at: 86.2, radius: 15.5, y: 0.9, scale: 1.6, yaw: 0, tilt: 0.9, spin: 0.5 },
  { mesh: 'table', at: 86.6, radius: 15.6, y: 0.5, scale: 1.6, yaw: 0.2, tilt: 0.5, spin: -0.35 },
  { mesh: 'chair', at: 86.65, radius: 9.2, y: 1.6, scale: 1.6, yaw: 2.2, tilt: 0.6, spin: 0.6 },
];
const SWIRL = (32 * Math.PI) / 180; // radians per second

/** In this room slate is the red of the wallpaper, so the piano's case takes the warm black of steel. */
function lacquered(m: MeshData): MeshData {
  const b = new Uint8Array(m.vertices.slice(0));
  for (let o = 24; o < b.length; o += VERTEX_STRIDE) if (b[o] === RAMP.SLATE) b[o] = RAMP.STEEL;
  return { vertices: b.buffer, count: m.count };
}

export function addFurniture(l: MeshLayer): void {
  for (const n of FURNITURE_NAMES) l.add(n, n === 'piano' ? lacquered(PROPS[n].build()) : PROPS[n].build(), [...STILL, ...LOOSE].filter((i) => i.mesh === n).length);
}

/**
 * Place what can be seen from quarter `k` when we have flown `turn` circuits. `swell` lifts the lamps
 * with the kick, `note` makes the piano answer the organ, `other` is true while we are still outside.
 */
export function drawFurniture(l: MeshLayer, s: FrameState, k: number, turn: number, t: number, swell: number, note: number, other: boolean): void {
  const flags = other ? GFLAG.ALT : 0;
  const put = (mesh: Name, i: number, circuits: number, radius: number, y: number, scale: number, turnBy: Basis): void => {
    const ahead = circuits - turn;
    // Farther ahead the pillar is in the way, or it is another room. Nothing leaves through the gates.
    if (ahead < -0.12 || ahead > 0.42 || circuits < 2.01 || circuits > 2.985) return;
    const angle = circuits * TAU;
    const pos = hallPoint(k, angle, radius, y);
    // Half a turn of roll: their down is our up.
    const basis = mulB(hallFrame(k, angle), mulB(ypr(0, 0, Math.PI), turnBy));
    const lamp = mesh === 'floor_lamp';
    l.push(mesh, { pos, basis, scale, seed: hash(i * 17 + 3), id: i + 5, flags, emit: lamp ? 1 + 0.35 * swell : 1, flash: mesh === 'piano' ? 0.12 * note : 0 });
    if (lamp) {
      const at = add(pos, xform(basis, [0, 0.5 * scale, 0]));
      // A lamp right outside the canopy would bleach the dash, so it dims as we pass.
      const near = smooth(3, 11, Math.hypot(...sub(at, s.shipPos)));
      s.lights.push({ pos: at, range: 15, lum: 3 * near * (1 + 0.3 * swell), ramp: RAMP.SODIUM });
    }
  };
  STILL.forEach((q, i) => put(q.mesh, i, q.turn, q.radius, HALL.HOME_TOP - FOOT[q.mesh] * q.scale, q.scale, ypr(q.yaw, 0)));
  LOOSE.forEach((q, i) => {
    const age = t - q.at * BAR;
    const best = (distanceAtBar(q.at) - distanceAtBar(80)) / CIRCUIT + 85 / 360;
    const a = q.spin * age;
    put(q.mesh, i + STILL.length, best + (SWIRL * age) / TAU, q.radius, q.y + 0.35 * noise1(t * 0.4, i + 30), q.scale,
      ypr(q.yaw + a, (q.pitch ?? 0) + q.tilt * Math.sin(a * 0.9 + i), q.tilt * Math.cos(a * 0.7 + i * 2)));
  });
}
