// When things happen on the map, and where its camera is. Pure functions of song time.
// The small display and the full-screen scene use the same camera, so one can become the other.
import { add, clamp, lookAt, mix, mul, mulB, norm, smooth, smoother, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import type { FrameState } from '../../engine/types.ts';
import { BAR } from '../../timeline.ts';
import type { MineWorld } from '../../world/route.ts';
import { MOUTH, ORIGIN } from '../../world/route.ts';
import { curveAt } from '../../world/flight.ts';
import { distanceAtBar, metersToMouth } from '../../world/speed.ts';
import { camera as arenaCamera, shipPose, worldBar } from '../arena/choreo.ts';
import { SHIP } from '../../meshes/ship.ts';
import { slerpB } from '../arena/tracks.ts';
import { PUPIL_Z } from './chart.ts';
import type { Chart } from './chart.ts';
import type { Look } from './fold.ts';

/** Bars. */
export const AT = {
  wake: 4, // the map starts to draw itself
  lean: 88, // the pilot leans in
  inside: 89.25, // the glass fills the view
  whole: 90.1, // the whole mine is in view
  fold0: 90.2, // corridors start to unroll
  fold1: 91.1, // a sleeping face
  eyes: 92,
  dive: 94,
  pupil: 94.85, // we pass the pupil
  arena: 95.3, // the reactor chamber takes over the drawing
  land: 96,
} as const;

export interface Shot {
  pos: V3;
  basis: Basis;
  fovX: number;
  /** Lines fade from `near` to `far` meters, down to `dim`. */
  near: number;
  far: number;
  dim: number;
}
const rad = (d: number): number => (d * Math.PI) / 180;

/** Distance from which the face fills the height of the frame. */
export const FACE_DIST = 372;
const FACE_FOV = rad(80);

// ---- The dive ---------------------------------------------------------------------------------------
// Distance still to fly, measured from the reactor scene's own camera path. It starts and ends at rest
// relative to that path, so position, direction and speed all agree on bar 96.
const DIVE: readonly (readonly [number, number])[] = [[94, 1], [94.3, 0.95], [94.6, 0.66], [AT.pupil, 0.263], [95.05, 0.095], [AT.arena, 0.0146], [95.6, 0.0018], [96, 0]];
function diveLeft(b: number): number {
  if (b <= AT.dive) return 1;
  if (b >= AT.land) return 0;
  // Monotone cubic through the keys.
  const k = DIVE;
  let i = 0;
  while (i < k.length - 2 && b >= k[i + 1][0]) i++;
  const slope = (j: number): number => {
    if (j <= 0 || j >= k.length - 1) return 0;
    const d0 = (k[j][1] - k[j - 1][1]) / (k[j][0] - k[j - 1][0]);
    const d1 = (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0]);
    return (2 * d0 * d1) / (d0 + d1 || 1);
  };
  const h = k[i + 1][0] - k[i][0];
  const t = (b - k[i][0]) / h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * slope(i) + (-2 * t3 + 3 * t2) * k[i + 1][1] + (t3 - t2) * h * slope(i + 1);
}

/** The route's state on the map: how far it has folded and what the eyes do. */
export function mapPose(bar: number, calm: boolean): { fold: number; look: Look } {
  const fold = smooth(AT.fold0, AT.fold1 - 0.02, bar);
  // The lids part a little, stick, then snap open.
  const crack = 0.12 * smooth(91.86, 92, bar);
  const x = (bar - AT.eyes) * BAR;
  const snap = x <= 0 ? 0 : calm ? smooth(0, 0.8, x) : 1 - Math.exp(-9 * x) * Math.cos(11 * x);
  const open = Math.max(crack, Math.min(1.12, mix(crack, 1, snap)));
  // They open looking past us. A beat later they find us.
  const found = smoother(92.44, 92.53, bar);
  return {
    fold,
    look: {
      open: bar < 91.8 ? 0 : open, gazeX: 0.085 * (1 - found), gazeY: -0.02 * (1 - found),
      dilate: 1 + 0.25 * smooth(92.5, 92.75, bar) + 0.2 * smooth(94, 94.7, bar),
    },
  };
}

export class MapCamera {
  private w: MineWorld;
  private c: Chart;
  /** Where the known mine ends: the place the ship was when we leaned in. */
  readonly end: { pos: V3; basis: Basis };

  constructor(w: MineWorld, c: Chart) {
    this.w = w;
    this.c = c;
    const id = w.inbound[w.inbound.length - 1];
    this.end = this.place(id, w.mine.segs[id].exitPos, w.mine.segs[id].exitBasis);
  }

  /** A pose inside a segment, on the map. */
  place(seg: number, pos: V3, basis: Basis): { pos: V3; basis: Basis } {
    const f = this.c.frames[seg];
    return { pos: add(f.pos, xform(f.basis, pos)), basis: mulB(f.basis, basis) };
  }

  /** The ship's place on the map. */
  ship(bar: number, s: FrameState | null): { pos: V3; basis: Basis } {
    if (bar >= AT.inside || !s) return this.end;
    const p = this.place(s.cam.seg, s.shipPos, s.shipBasis);
    const k = smoother(AT.lean, AT.inside, bar);
    return k <= 0 ? p : { pos: [mix(p.pos[0], this.end.pos[0], k), mix(p.pos[1], this.end.pos[1], k), mix(p.pos[2], this.end.pos[2], k)], basis: slerpB(p.basis, this.end.basis, k) };
  }

  /** Looking down on the ship and the way it came, from a slowly circling point. */
  private orbit(bar: number, ship: V3): Shot {
    const T = bar * BAR;
    const d = Math.exp(mix(Math.log(104), Math.log(34), smooth(AT.lean + 0.2, AT.inside + 0.15, bar)));
    const round = mulB(this.c.tilt, ypr(0.9 + T * 0.11, -0.62 - 0.1 * Math.sin(T * 0.13)));
    // While we lean in, the map turns until we look back over everything we have flown through.
    const over = lookAt(ship, add(this.c.center, [0, -160, 0]));
    const basis = slerpB(round, over, smoother(AT.lean, AT.inside + 0.1, bar));
    // Make room for the trail. The ship starts in the middle, where the lone pixel was.
    const back = curveAt(this.w, this.w.inbound, Math.max(4, travelled(bar) - 44));
    const trail = this.place(back.seg, back.pos, back.basis).pos;
    const k = 0.55 * smooth(5, 9, bar) * (1 - smooth(AT.lean, AT.inside, bar)) * (1 - smooth(80, 81.5, bar));
    const focus: V3 = [mix(ship[0], trail[0], k), mix(ship[1], trail[1], k), mix(ship[2], trail[2], k)];
    return { pos: sub(focus, mul(basis.f, d)), basis, fovX: rad(66), near: d * 0.7, far: d * 2.4, dim: 0.2 };
  }

  /** The whole mine, turning. We look along it, so the near corridors are large and the first ones far away. */
  private overview(bar: number): Shot {
    const basis = ypr(-0.98 + 0.3 * (bar - 89.6), -0.2);
    const d = 760;
    return { pos: sub(this.overAt(), mul(basis.f, d)), basis, fovX: FACE_FOV, near: 200, far: 1500, dim: 0.34 };
  }
  private overAt(): V3 {
    return add(this.c.center, [480, -195, 0]);
  }

  /** Straight on, with a slow sway so the relief shows. */
  private portrait(bar: number, calm: boolean): Shot {
    const still = 1 - smooth(91.4, 92.4, bar) * 0.75;
    const sway = calm ? 0.5 : 1;
    const T = bar * BAR;
    const yaw = 0.16 * still * sway * Math.sin((bar - 91.1) * 1.6 - 0.6);
    const pitch = 0.05 * still * sway * Math.sin(T * 0.7 + 0.5);
    const push = 1 - 0.05 * smooth(92.4, 94, bar);
    const basis = ypr(yaw, pitch);
    const d = FACE_DIST * push;
    const p = sub(this.c.center, mul(basis.f, d));
    return { pos: p, basis, fovX: FACE_FOV, near: d * 0.86, far: d * 1.35, dim: 0.3 };
  }

  /** Bars 4 to 96 of the way in. `s` is the outer view's state while there is one. */
  shot(bar: number, s: FrameState | null, calm: boolean): Shot {
    const from = AT.inside - 0.1;
    if (bar < from) return this.orbit(bar, this.ship(bar, s).pos);
    if (bar < 91.25) {
      const ship = this.ship(bar, s).pos;
      const whole = this.overview(bar);
      // Out through the corridors until the whole mine is in view...
      const k = smoother(from, AT.whole, bar);
      const a = travel(this.orbit(bar, ship), ship, whole, this.overAt(), k, k);
      if (bar < AT.fold0) return a;
      // ...then hold it at that size while it folds up.
      const j = smoother(AT.fold0, 91.25, bar);
      return travel(a, this.overAt(), this.portrait(bar, calm), this.c.center, j, j);
    }
    const p = this.portrait(bar, calm);
    if (bar < AT.dive) return p;
    return this.dive(bar, calm);
  }

  dive(bar: number, calm: boolean): Shot {
    const start = this.portrait(AT.dive, calm);
    const arena = arenaSeat(bar);
    const arena0 = arenaSeat(AT.dive);
    const left = diveLeft(bar);
    // Depth runs along the reactor's own path plus what is left of the dive. The sideways part closes
    // faster than the distance to the pupil, so the last stretch is straight down the middle.
    const z = arena.pos[2] + (start.pos[2] - arena0.pos[2]) * left;
    const run = clamp((PUPIL_Z - z) / (PUPIL_Z - start.pos[2]));
    const side = run ** 1.7;
    const pos: V3 = [mix(arena.pos[0], start.pos[0], side), mix(arena.pos[1], start.pos[1], side), z];
    // The eyes drift with the last of the sway, so aim at the pupil first and at the reactor after it.
    const aim = lookAt(pos, [0, 0, Math.max(PUPIL_Z + 60, z + 60)]);
    const b1 = slerpB(start.basis, aim, smooth(1, 0.72, run));
    const basis = slerpB(b1, arena.basis, smoother(AT.pupil - 0.1, AT.arena, bar));
    const near = Math.max(8, (PUPIL_Z - z) * 0.86);
    return {
      pos, basis, fovX: mix(start.fovX, rad(arena.fov), smooth(94, AT.arena, bar)),
      near, far: near + mix(180, 60, smooth(94, 94.8, bar)), dim: 0.3,
    };
  }

  // ---- The way out ----------------------------------------------------------------------------------
  /** From behind and above the ship, looking along the route toward the way out. */
  escape(bar: number): Shot {
    const at = (s: number): V3 => {
      const p = curveAt(this.w, this.w.escape, s);
      return this.place(p.seg, p.pos, p.basis).pos;
    };
    const here = MOUTH + metersToMouth(bar);
    const A = at(here + 60), B = at(here - 130);
    const f0 = norm(sub(B, A));
    const up0 = xform(this.c.tilt, [0, 1, 0]);
    const flat = lookAt([0, 0, 0], f0, up0);
    // Swing slowly from side to side so the tunnel keeps its depth.
    const basis = mulB(flat, ypr(0.72 + 0.1 * Math.sin(bar * 0.9), -0.42));
    const d = 92;
    const focus = at(here - 34);
    return { pos: sub(focus, mul(basis.f, d)), basis, fovX: rad(66), near: d * 0.7, far: d * 3, dim: 0.22 };
  }
}

/** Moves between two shots by what they look at and how far away it is. */
function travel(a: Shot, fa: V3, b: Shot, fb: V3, k: number, turn: number): Shot {
  const da = Math.hypot(...sub(a.pos, fa)), db = Math.hypot(...sub(b.pos, fb));
  const d = Math.exp(mix(Math.log(da), Math.log(db), k));
  // The focus moves in step with the distance, so nothing slides sideways while we are close.
  const w = clamp((d - da) / (db - da || 1));
  const at: V3 = [mix(fa[0], fb[0], w), mix(fa[1], fb[1], w), mix(fa[2], fb[2], w)];
  const basis = slerpB(a.basis, b.basis, turn);
  return { pos: sub(at, mul(basis.f, d)), basis, fovX: mix(a.fovX, b.fovX, k), near: mix(a.near, b.near, k), far: mix(a.far, b.far, k), dim: mix(a.dim, b.dim, k) };
}

/** The pilot's eye in the reactor scene. */
function arenaSeat(bar: number): { pos: V3; basis: Basis; fov: number } {
  const c = arenaCamera(bar);
  return { pos: add(c.pos, xform(shipPose(worldBar(bar)).basis, SHIP.eye)), basis: c.basis, fov: c.fov };
}

/** Route distance of the ship on the way in, for revealing the map. */
export const travelled = (bar: number): number => ORIGIN + distanceAtBar(bar);
