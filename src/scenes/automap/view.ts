// When things happen on the map, and where its camera is. Pure functions of song time.
// The small display and the full-screen scene use the same camera, so one can become the other.
import { add, clamp, dot, invB, lookAt, mix, mul, mulB, norm, smooth, smoother, sub, xform, ypr } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import type { FrameState } from '../../engine/types.ts';
import { BAR } from '../../timeline.ts';
import type { MineWorld } from '../../world/route.ts';
import { MOUTH, ORIGIN } from '../../world/route.ts';
import { curveAt } from '../../world/flight.ts';
import { distanceAtBar, metersToMouth } from '../../world/speed.ts';
import { slerpB } from '../arena/tracks.ts';
import type { Chart } from './chart.ts';
import { DIVE, LAND, NEST_FOV, PASS, POWER, heroFov, heroPose, overview, OVER_FAR, reach } from './nest.ts';
import type { Pose } from './nest.ts';

/** Bars. */
export const AT = {
  wake: 4, // the map starts to draw itself
  lean: 88, // the pilot leans in
  inside: 89.25, // the glass fills the view
  whole: 90.1, // the whole mine is in view
  fold0: 90.2, // corridors start to unroll
  fold1: 91.4, // our own ship
  power: POWER, // its engines light
  dive: DIVE, // we swing around to its canopy
  through: PASS[0], // the first screen
  arena: PASS[PASS.length - 1], // the last screen: the reactor scene takes over the drawing
  land: LAND,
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
    const { pos, basis } = overview(bar);
    return { pos: add(this.c.center, pos), basis, fovX: NEST_FOV, near: 200, far: 1500, dim: 0.34 };
  }
  private overAt(bar: number): V3 {
    const { pos, basis } = overview(bar);
    return add(this.c.center, add(pos, mul(basis.f, OVER_FAR)));
  }

  /** Bars 4 to 90.2 of the way in. `s` is the outer view's state while there is one. */
  shot(bar: number, s: FrameState | null): Shot {
    const from = AT.inside - 0.1;
    const ship = this.ship(bar, s).pos;
    const orbit = this.orbit(bar, ship);
    if (bar < from) return orbit;
    // Out through the corridors until the whole mine is in view.
    const k = smoother(from, AT.whole, bar);
    return travel(orbit, ship, this.overview(bar), this.overAt(bar), k, k);
  }

  /**
   * Bars 90.2 to 94, while the mine folds up and after: the camera in map space, close to the new ship.
   * `middle` is where the mine is while it winds up, so it stays large and in the center of the frame.
   */
  folding(bar: number, middle: V3 | null = null): Shot {
    const { ship } = this.c;
    const p = heroPose(bar);
    const m = ship.scale;
    const r = Math.hypot(...p.pos);
    const hero: Shot = {
      pos: add(ship.at, xform(ship.basis, mul(p.pos, m))), basis: mulB(ship.basis, p.basis), fovX: heroFov(bar),
      near: (r - 2.4) * m, far: (r + 4.6) * m, dim: 0.3,
    };
    // We close in while the mine winds up, so it fills the frame all the way. The hull locks in the final view.
    const k = smoother(AT.fold0 + 0.06, 90.66, bar);
    const turn = smoother(AT.fold0 + 0.05, 90.78, bar);
    if (turn >= 1) return hero;
    const focus = add(hero.pos, mul(hero.basis.f, reach(bar, 0) * m));
    const shot = travel(this.shot(bar, null), this.overAt(bar), hero, focus, k, turn);
    const track = middle ? smooth(90.3, 90.44, bar) * (1 - smooth(90.5, 90.74, bar)) : 0;
    if (!middle || track <= 0) return shot;
    const deep = sub(middle, shot.pos);
    const away = dot(deep, shot.basis.f);
    const beside = sub(deep, mul(shot.basis.f, away));
    return { ...shot, pos: add(shot.pos, mul(add(beside, mul(shot.basis.f, away * 0.3)), track)) };
  }
  /** The same camera in the space of the ship. */
  aboard(shot: Shot): Pose {
    const { ship } = this.c;
    const back = invB(ship.basis);
    return { pos: mul(xform(back, sub(shot.pos, ship.at)), 1 / ship.scale), basis: mulB(back, shot.basis) };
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

/** Route distance of the ship on the way in, for revealing the map. */
export const travelled = (bar: number): number => ORIGIN + distanceAtBar(bar);
