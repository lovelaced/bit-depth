// Scene 4: the lamps of the twist, the windows beside it, and the hall around one square pillar.
//
// The hall is a ring of quarter turns, cut along the diagonals from the pillar's corners to the
// corners of the room. Four quarters make a circuit in ordinary space. Here twelve do: each circuit
// is a different room, and the thirteenth quarter is the first room again. Nothing in the renderer
// knows about this. It is only the way the segments are linked.
import { ypr } from '../engine/math.ts';
import type { Basis, V3 } from '../engine/math.ts';
import { RAMP } from '../engine/ramps.ts';
import { FLAG, ROOM_SHIFT } from './mine.ts';
import type { Mine, Quad, Seg, Style } from './mine.ts';
import { CIRCUIT } from './speed.ts';

/** Keep these in step with wgsl/mine_rooms_core.wgsl. */
export const HALL = {
  /** Radius of our circle around the pillar. */
  R: CIRCUIT / (Math.PI * 2),
  /** Half the width of the pillar and of the room. */
  PILLAR: 4,
  ROOM: 19,
  WATER: -1.45,
  TOP: 6.5,
  /** The upside-down room: its floor overhead and its ceiling below. */
  HOME_TOP: 4.8,
  HOME_LOW: -4.6,
} as const;
export const ROOM = { FLOODED: 0, FROZEN: 1, HOME: 2 } as const;
const QUARTER = Math.PI / 2;

/** A quarter turn to the right around the pillar: pose at t = 0..1, in the segment's own space. */
export function cornerAt(t: number): { pos: V3; basis: Basis } {
  const a = t * QUARTER;
  return { pos: [HALL.R * (1 - Math.cos(a)), 0, HALL.R * Math.sin(a)], basis: ypr(a, 0) };
}

/**
 * A point in the hall, given by the angle flown around the pillar (radians since bar 80, so the third
 * room starts at 4 pi), the distance from the pillar's axis and the height, in the space of quarter `k`.
 */
export const hallPoint = (k: number, angle: number, radius: number, y: number): V3 => {
  const a = angle - k * QUARTER;
  return [HALL.R - radius * Math.cos(a), y, radius * Math.sin(a)];
};
/** Upright frame at that angle: f along the direction of flight, r toward the pillar. */
export const hallFrame = (k: number, angle: number): Basis => ypr(angle - k * QUARTER, 0);

/** A line of lamps along one edge, so the helix can be read at a glance. The escape keeps it. */
export function lightTwist(twist: readonly Seg[]): void {
  for (const s of twist) s.flags |= FLAG.NEON;
}

/** Windows on the left from bar 73.6 to bar 78, with a second corridor behind the glass. */
export function buildGallery(twist: readonly Seg[]): void {
  for (const s of twist.slice(4, 15)) s.flags |= FLAG.GALLERY;
}

const style: Style = {
  mats: ['floor', 'steel', 'panel_b', 'concrete'], w: 8, h: 8, facet: 0, jitter: 0, frame: false,
  lampRamp: RAMP.WHITE, lampLum: 0, lampEvery: 1e9, pipes: false, cables: false,
};
/** Lamps of each room: distance from the pillar, position along the wall, height, brightness, ramp. */
const LAMPS: Record<number, [number, number, number, number, number][]> = {
  [ROOM.FLOODED]: [[16.6, -4.75, 2.7, 15, RAMP.ACID], [9.6, 1.5, 5.7, 9, RAMP.COLD]],
  [ROOM.FROZEN]: [[14, -5, 5.2, 34, RAMP.COLD], [9.5, 3, 5.6, 16, RAMP.WHITE]],
  [ROOM.HOME]: [[15.5, -4, 1.2, 12, RAMP.SODIUM], [9.4, 2.5, -2.6, 4.5, RAMP.SODIUM]],
};

/** Append the hall to the end of the twist and return its segments in flying order. */
export function buildHall(m: Mine): number[] {
  const keep = m.route;
  m.route = [m.fork];
  const { R, PILLAR, ROOM: H } = HALL;
  // The cut from the pillar's corner to the room's corner. The pillar is on our right.
  const x0 = R - H * Math.SQRT2;
  const x1 = R - PILLAR * Math.SQRT2;
  const cut: Quad = [[x0, -7], [x1, -7], [x1, HALL.TOP], [x0, HALL.TOP]];
  const rooms = [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 0, 0, 0, 0];
  const ring = rooms.map((room, k) => {
    const s = m.extend(style, CIRCUIT / 4, 90, 0, 0, 4);
    s.entry = cut;
    s.exit = cut;
    s.exitPos = [R, 0, R];
    s.flags = FLAG.ROUTE | FLAG.RING | FLAG.LAMP_A | FLAG.LAMP_B | (room << ROOM_SHIFT);
    if (k === 0) s.flags |= FLAG.HALL_DOOR;
    if (k > 0 && rooms[k - 1] !== room) s.flags |= FLAG.GATE_IN;
    if (rooms[(k + 1) % 16 || 4] !== room) s.flags |= FLAG.GATE_OUT;
    // Lamp positions are given along the wall of this quarter: u away from the pillar, v forward.
    s.lamps = LAMPS[room].map(([u, v, y, lum, ramp]) => ({
      pos: [R + (v - u) * Math.SQRT1_2, y, (u + v) * Math.SQRT1_2] as V3, lum, ramp, flicker: 0,
    }));
    s.sign = { text: 'you_are_here', wall: 1, along: 0, across: 0, scale: 0.86 };
    return s;
  });
  // The loop closes: after the last corner of the first room comes the frozen room again.
  ring[15].next = ring[4].id;
  m.pillar = ring.map((s) => s.id);
  const out = [...m.pillar];
  m.route = keep;
  return out;
}
