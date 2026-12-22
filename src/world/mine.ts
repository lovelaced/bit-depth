// The mine: a graph of skewed boxes joined by portals. Every segment has its own local space, with
// its entry portal at the origin facing +z. Neighbors are linked only by transforms, so the graph
// does not have to fit together in ordinary space, and in scene 4 it does not.
import { hash, IDENT, mulB, xform, xformInv, ypr, invB } from '../engine/math.ts';
import type { Basis, V3 } from '../engine/math.ts';
import { RAMP } from '../engine/ramps.ts';
import { distanceAtBar } from './speed.ts';

export type P2 = readonly [number, number];
/** Portal corners in the portal plane: bottom left, bottom right, top right, top left. */
export type Quad = readonly [P2, P2, P2, P2];

/** What a wall is made of. The renderer maps these to texture layers. */
export type Mat =
  | 'rock_a' | 'rock_b' | 'rock_vein' | 'steel' | 'panel_a' | 'panel_b' | 'tech' | 'light' | 'grate' | 'hazard'
  | 'pipes' | 'cables' | 'concrete' | 'rust' | 'tread' | 'flesh_a' | 'flesh_b' | 'machine' | 'floor';

export type DoorStyle = 'none' | 'slab' | 'iris' | 'eye' | 'exit';
export const DOOR: Record<DoorStyle, number> = { none: 0, slab: 1, iris: 2, eye: 3, exit: 4 };
export const FLAG = {
  FRAME_IN: 1, // structural ring at the entry portal
  FRAME_OUT: 2,
  CAP_IN: 4, // solid wall instead of a portal
  CAP_OUT: 8,
  PIPES: 16, // glass color pipes
  CABLES: 32,
  YARD: 64, // the open pit outside the mouth
  ROUTE: 128, // on the main route (not a side passage)
  RING: 256, // pillar hall: a cut plane leads to the next room
  LAMP_A: 512,
  LAMP_B: 1024,
  BEAMS: 2048,
  FACADE: 4096, // flat wall at the exit with the next segment's opening cut into it
  LAMPBOX: 8192, // lamp A is a fixture, not a lit ceiling panel
  // Scene 4, see world/hall.ts and wgsl/mine_rooms_core.wgsl. Bits 26 and 27 hold the room number.
  NEON: 1 << 20, // lamps along one edge of the twist
  GALLERY: 1 << 21, // windows in the left wall and a second corridor behind them
  GATE_IN: 1 << 22, // a heavy gate between two rooms of the hall
  GATE_OUT: 1 << 23,
  HALL_DOOR: 1 << 24, // the wall we enter the hall through
} as const;
export const ROOM_SHIFT = 26;

export interface Seg {
  id: number;
  next: number;
  prev: number;
  side: number;
  sideWall: number; // 0 floor, 1 right, 2 ceiling, 3 left
  entry: Quad;
  exit: Quad;
  /** Exit portal frame in this segment's space. */
  exitPos: V3;
  exitBasis: Basis;
  /** This segment's frame in its parent's space (the parent is `prev`). */
  parentPos: V3;
  parentBasis: Basis;
  mats: [Mat, Mat, Mat, Mat]; // floor, right, ceiling, left
  hole: [number, number, number, number]; // along0, along1, across0, across1
  lamps: { pos: V3; lum: number; ramp: number; flicker: number }[];
  door: DoorStyle; // at the exit portal
  doorRamp: number;
  /** Color-keyed access door: glows in its color, opens only after its key is collected. */
  access?: boolean;
  /** Bar at which this door opens, if it has one. */
  doorBar: number;
  s0: number; // route distance at the entry
  len: number;
  facet: number;
  seed: number;
  flags: number;
  /** Sign id from the atlas. Wall 4 is the facade; there `along` and `across` are meters from its center. */
  sign?: { text: string; wall: number; along: number; across: number; scale?: number };
  scene: number;
  /** How this segment was authored, so the escape can rebuild it with gentler bends. */
  def: {
    style: Style;
    yaw: number;
    pitch: number;
    roll: number;
    lamps: [ramp: number, lum: number, along: number, x: number, y: number, flicker: number][];
    branch?: [wall: number, bends: readonly [number, number][], lampRamp: number];
  };
}

export interface Style {
  mats: [Mat, Mat, Mat, Mat];
  w: number;
  h: number;
  facet: number;
  jitter: number;
  frame: boolean;
  lampRamp: number;
  lampLum: number;
  lampEvery: number;
  pipes: boolean;
  cables: boolean;
  beams?: boolean;
  /** False keeps the ceiling dark and hangs a fixture instead of a lit panel. */
  lit?: boolean;
}

const STYLES = {
  rock: {
    mats: ['floor', 'rock_a', 'rock_b', 'rock_a'], w: 8.6, h: 7.2, facet: 0.8, jitter: 1.15, frame: false,
    lampRamp: RAMP.SODIUM, lampLum: 5, lampEvery: 2, pipes: true, cables: true,
  },
  shaft: {
    mats: ['grate', 'steel', 'panel_b', 'steel'], w: 7.6, h: 6.6, facet: 0, jitter: 0.25, frame: true,
    lampRamp: RAMP.SODIUM, lampLum: 5, lampEvery: 1, pipes: true, cables: false,
  },
  works: {
    mats: ['tread', 'panel_a', 'panel_b', 'pipes'], w: 8.4, h: 7, facet: 0, jitter: 0.3, frame: true,
    lampRamp: RAMP.COLD, lampLum: 4, lampEvery: 2, pipes: true, cables: true, beams: true,
  },
  vein: {
    mats: ['floor', 'rock_vein', 'rock_b', 'rock_vein'], w: 9.4, h: 7.8, facet: 0.9, jitter: 1.3, frame: false,
    lampRamp: RAMP.SODIUM, lampLum: 3.4, lampEvery: 3, pipes: true, cables: false,
  },
  gallery: {
    mats: ['tread', 'rock_vein', 'rust', 'rock_vein'], w: 11, h: 9, facet: 0.7, jitter: 0.8, frame: true,
    lampRamp: RAMP.SODIUM, lampLum: 6, lampEvery: 2, pipes: true, cables: true, beams: true, lit: false,
  },
  hall: { // long straight halls: gates for the escape numerals
    mats: ['hazard', 'tech', 'panel_b', 'tech'], w: 11, h: 9, facet: 0, jitter: 0.2, frame: true,
    lampRamp: RAMP.COLD, lampLum: 5, lampEvery: 1, pipes: true, cables: false,
  },
  flesh: {
    mats: ['flesh_b', 'flesh_a', 'flesh_b', 'flesh_a'], w: 9, h: 8, facet: 0.5, jitter: 1.0, frame: false,
    lampRamp: RAMP.ACID, lampLum: 4.5, lampEvery: 2, pipes: true, cables: false,
  },
  wide: { // gentle, straight-ish: hosts the two-worlds dissolve
    mats: ['grate', 'panel_a', 'panel_b', 'panel_a'], w: 9, h: 8, facet: 0, jitter: 0.2, frame: true,
    lampRamp: RAMP.SODIUM, lampLum: 5.5, lampEvery: 1, pipes: true, cables: false,
  },
  twist: {
    mats: ['hazard', 'steel', 'panel_b', 'steel'], w: 8.4, h: 7.4, facet: 0, jitter: 0, frame: true,
    lampRamp: RAMP.COLD, lampLum: 5, lampEvery: 1, pipes: true, cables: false,
  },
} satisfies Record<string, Style>;
export type StyleName = keyof typeof STYLES;

const rad = (d: number) => (d * Math.PI) / 180;

export class Mine {
  segs: Seg[] = [];
  /** Ids of the main route, in the direction we fly in. */
  route: number[] = [];
  /** Last segment of the twisting corridor. The pillar hall hangs off its exit. */
  fork = -1;
  pillar: number[] = [];

  seg(id: number): Seg {
    return this.segs[id];
  }

  private quad(w: number, h: number, jitter: number, seed: number): Quad {
    const j = (k: number) => (hash(seed * 31 + k * 7 + 5) - 0.5) * jitter;
    return [
      [-w / 2 + j(0), -h / 2 + j(1)], [w / 2 + j(2), -h / 2 + j(3)],
      [w / 2 + j(4), h / 2 + j(5)], [-w / 2 + j(6), h / 2 + j(7)],
    ];
  }

  private blank(id: number, st: Style, scene: number): Seg {
    return {
      id, next: -1, prev: -1, side: -1, sideWall: 0,
      entry: this.quad(st.w, st.h, 0, id), exit: this.quad(st.w, st.h, 0, id + 1),
      exitPos: [0, 0, 10], exitBasis: IDENT, parentPos: [0, 0, 0], parentBasis: IDENT,
      mats: [...st.mats], hole: [0, 0, 0, 0], lamps: [], door: 'none', doorRamp: RAMP.HAZARD, doorBar: -1,
      s0: 0, len: 10, facet: st.facet, seed: hash(id * 13 + 1), flags: 0, scene,
      def: { style: st, yaw: 0, pitch: 0, roll: 0, lamps: [] },
    };
  }

  /** Append a segment to the route. */
  extend(st: Style, len: number, yaw: number, pitch: number, roll: number, scene: number, size?: { w: number; h: number }): Seg {
    const id = this.segs.length;
    const s = this.blank(id, st, scene);
    const prev = this.route.length ? this.segs[this.route[this.route.length - 1]] : undefined;
    s.exit = this.quad(size?.w ?? st.w, size?.h ?? st.h, st.jitter, id + 1);
    if (prev) {
      s.entry = prev.exit;
      s.prev = prev.id;
      prev.next = id;
      s.parentPos = prev.exitPos;
      s.parentBasis = prev.exitBasis;
      s.s0 = prev.s0 + prev.len;
    }
    const half = ypr(rad(yaw) / 2, rad(pitch) / 2, 0);
    s.exitPos = [half.f[0] * len, half.f[1] * len, half.f[2] * len];
    s.exitBasis = ypr(rad(yaw), rad(pitch), rad(roll));
    s.def.yaw = yaw;
    s.def.pitch = pitch;
    s.def.roll = roll;
    s.len = len;
    s.flags |= FLAG.ROUTE;
    if (st.frame) {
      s.flags |= FLAG.FRAME_OUT;
      if (prev && prev.flags & FLAG.FRAME_OUT) s.flags |= FLAG.FRAME_IN;
      if (prev && !(prev.flags & FLAG.FRAME_OUT)) {
        prev.flags |= FLAG.FRAME_OUT;
        s.flags |= FLAG.FRAME_IN;
      }
    } else if (prev && prev.flags & FLAG.FRAME_OUT) s.flags |= FLAG.FRAME_IN;
    if (st.pipes) s.flags |= FLAG.PIPES;
    if (st.cables) s.flags |= FLAG.CABLES;
    if (st.beams) s.flags |= FLAG.BEAMS;
    if (this.route.length % st.lampEvery === 0) this.lamp(s, st.lampRamp, st.lampLum);
    this.segs.push(s);
    this.route.push(id);
    return s;
  }

  /** Point inside a segment: along 0..1, across -1..1 (left to right), up -1..1. */
  point(s: Seg, along: number, x: number, y: number): V3 {
    const q = (Q: Quad): P2 => {
      const u = (x + 1) / 2;
      const v = (y + 1) / 2;
      const b: P2 = [Q[0][0] + (Q[1][0] - Q[0][0]) * u, Q[0][1] + (Q[1][1] - Q[0][1]) * u];
      const t: P2 = [Q[3][0] + (Q[2][0] - Q[3][0]) * u, Q[3][1] + (Q[2][1] - Q[3][1]) * u];
      return [b[0] + (t[0] - b[0]) * v, b[1] + (t[1] - b[1]) * v];
    };
    const e = q(s.entry);
    const xx = q(s.exit);
    const a: V3 = [e[0], e[1], 0];
    const X = xform(s.exitBasis, [xx[0], xx[1], 0]);
    const b: V3 = [X[0] + s.exitPos[0], X[1] + s.exitPos[1], X[2] + s.exitPos[2]];
    return [a[0] + (b[0] - a[0]) * along, a[1] + (b[1] - a[1]) * along, a[2] + (b[2] - a[2]) * along];
  }

  lamp(s: Seg, ramp: number, lum: number, along = 0.5, x = 0, y = 0.9, flicker = 0): void {
    if (s.lamps.length >= 2) return;
    s.lamps.push({ pos: this.point(s, along, x, y), lum, ramp, flicker });
    if (s.lamps.length === 1) {
      const paneled = x === 0 && !s.mats[2].startsWith('rock') && !s.mats[2].startsWith('flesh') && s.def.style.lit !== false;
      if (paneled) s.mats[2] = 'light';
      else s.flags |= FLAG.LAMPBOX;
    }
    s.def.lamps.push([ramp, lum, along, x, y, flicker]);
    s.flags |= s.lamps.length === 1 ? FLAG.LAMP_A : FLAG.LAMP_B;
  }

  /** Hang a side passage off a wall. It turns out of sight and ends in the dark. */
  branch(parent: Seg, wall: number, st: Style, bends: readonly [number, number][], lampRamp: number): Seg | undefined {
    if (parent.side >= 0) return undefined;
    parent.def.branch = [wall, bends, lampRamp];
    const L = parent.len;
    const w = Math.min(L * 0.72, st.w * 0.72);
    const h = Math.min(st.h, st.w) * 0.72;
    // Wall centre and directions from the parent's corners.
    const dirs: P2[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const d = dirs[wall];
    const c = this.point(parent, 0.5, d[0], d[1]);
    const c0 = this.point(parent, 0.5, 0, 0);
    let f: V3 = [c[0] - c0[0], c[1] - c0[1], c[2] - c0[2]];
    const along = this.point(parent, 1, d[0], d[1]);
    const along0 = this.point(parent, 0, d[0], d[1]);
    let a: V3 = [along[0] - along0[0], along[1] - along0[1], along[2] - along0[2]];
    const al = Math.hypot(...a);
    a = [a[0] / al, a[1] / al, a[2] / al];
    const k = f[0] * a[0] + f[1] * a[1] + f[2] * a[2];
    f = [f[0] - a[0] * k, f[1] - a[1] * k, f[2] - a[2] * k];
    const fl = Math.hypot(...f);
    f = [f[0] / fl, f[1] / fl, f[2] / fl];
    // Right-hand set: r x u = f.
    const up: V3 = wall === 0 || wall === 2 ? a : [f[1] * a[2] - f[2] * a[1], f[2] * a[0] - f[0] * a[2], f[0] * a[1] - f[1] * a[0]];
    const r: V3 = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]];
    const basis: Basis = { r, u: up, f };
    const acrossW = wall === 0 || wall === 2 ? (parent.entry[1][0] - parent.entry[0][0] + parent.exit[1][0] - parent.exit[0][0]) / 2
      : (parent.entry[3][1] - parent.entry[0][1] + parent.exit[3][1] - parent.exit[0][1]) / 2;
    const portW = wall === 0 || wall === 2 ? h : w; // size along local r
    const portH = wall === 0 || wall === 2 ? w : h;
    parent.sideWall = wall;
    parent.hole = [0.5 - w / al / 2, 0.5 + w / al / 2, 0.5 - h / acrossW / 2, 0.5 + h / acrossW / 2];
    let prev = parent;
    let first: Seg | undefined;
    bends.forEach(([yaw, pitch], i) => {
      const s = this.blank(this.segs.length, st, parent.scene);
      s.entry = i === 0 ? this.quad(portW, portH, 0, s.id) : prev.exit;
      s.exit = this.quad(st.w * 0.8, st.h * 0.8, st.jitter, s.id + 1);
      s.prev = prev.id;
      if (i === 0) {
        s.parentPos = [c[0] + f[0] * 0.25, c[1] + f[1] * 0.25, c[2] + f[2] * 0.25];
        s.parentBasis = basis;
        parent.side = s.id;
        first = s;
      } else {
        s.parentPos = prev.exitPos;
        s.parentBasis = prev.exitBasis;
        prev.next = s.id;
      }
      s.len = 9;
      s.s0 = parent.s0 + 1000 + i * 9;
      const half = ypr(rad(yaw) / 2, rad(pitch) / 2);
      s.exitPos = [half.f[0] * s.len, half.f[1] * s.len, half.f[2] * s.len];
      s.exitBasis = ypr(rad(yaw), rad(pitch));
      if (i === bends.length - 1) s.flags |= FLAG.CAP_OUT;
      if (i === 1) this.lamp(s, lampRamp, 3.2);
      s.flags |= st.frame ? FLAG.FRAME_IN | FLAG.FRAME_OUT : 0;
      this.segs.push(s);
      prev = s;
    });
    return first;
  }

  /**
   * Rebuild a route as a new chain of segments with its bends scaled by `ease`. Same walls, doors,
   * lamps, signs and side passages, so the audience recognizes every place.
   */
  retrace(route: readonly number[], ease: (s0: number) => number): number[] {
    const keep = this.route;
    this.route = [];
    for (const id of route) {
      const o = this.segs[id];
      const k = ease(o.s0);
      const d = o.def;
      const n = this.extend(d.style, o.len, d.yaw * k, d.pitch * k, d.roll, 7);
      // Portal shapes must match the original, not the new id's random corners.
      n.exit = o.exit;
      if (this.route.length === 1) n.entry = o.entry;
      else n.entry = this.segs[n.prev].exit;
      n.lamps = [];
      n.def.lamps = [];
      n.flags = o.flags & ~(FLAG.LAMP_A | FLAG.LAMP_B | FLAG.LAMPBOX);
      for (const l of d.lamps) this.lamp(n, ...l);
      if (!d.lamps.length) {
        o.lamps.forEach((l, i) => {
          n.lamps.push({ ...l });
          n.flags |= i ? FLAG.LAMP_B : FLAG.LAMP_A;
        });
      }
      n.mats = [...o.mats];
      n.hole = [...o.hole];
      n.flags |= o.flags & FLAG.LAMPBOX;
      n.door = o.door;
      n.doorRamp = o.doorRamp;
      n.access = o.access;
      n.facet = o.facet;
      n.seed = o.seed;
      n.sign = o.sign;
      if (d.branch) this.branch(n, d.branch[0], d.style, d.branch[1], d.branch[2]);
    }
    const out = this.route;
    this.route = keep;
    return out;
  }

  /**
   * Author a stretch of route in bars. Tokens are separated by spaces, one per segment:
   *   l30 r30 u20 d20   turn left, right, up, down by degrees (combine: r30u10)
   *   .                 straight
   *   ~15               roll the exit portal clockwise
   *   !                 door at the exit        *  extra lamp
   *   < > ^ v           side passage left, right, up, down
   *   x2                twice the share of the length
   */
  phrase(barA: number, barB: number, style: StyleName, tokens: string, scene: number): Seg[] {
    return this.stretch(distanceAtBar(barB) - distanceAtBar(barA), style, tokens, scene);
  }
  /** The same, for a length in meters. */
  stretch(total: number, style: StyleName, tokens: string, scene: number): Seg[] {
    const st = STYLES[style] as Style;
    const list = tokens.trim().split(/\s+/);
    const share = list.map((k) => Number(k.match(/x([\d.]+)/)?.[1] ?? 1));
    const sum = share.reduce((a, b) => a + b, 0);
    const out: Seg[] = [];
    list.forEach((tok, i) => {
      const num = (c: string) => Number(tok.match(new RegExp(`${c}(\\d+)`))?.[1] ?? 0);
      const yaw = num('r') - num('l');
      const pitch = num('u') - num('d');
      const roll = Number(tok.match(/~(-?\d+)/)?.[1] ?? 0);
      const s = this.extend(st, (total * share[i]) / sum, yaw, pitch, roll, scene);
      if (tok.includes('!')) s.door = 'slab';
      if (tok.includes('*')) this.lamp(s, st.lampRamp, st.lampLum * 0.8, 0.5, s.id % 2 ? -0.86 : 0.86, 0.2);
      const wall = tok.includes('v') ? 0 : tok.includes('>') ? 1 : tok.includes('^') ? 2 : tok.includes('<') ? 3 : -1;
      if (wall >= 0) {
        const t = hash(s.id * 3 + 11) > 0.5 ? 1 : -1;
        this.branch(s, wall, st, [[0, 0], [t * 55, 0], [t * 30, 20]], s.id % 3 === 0 ? RAMP.COLD : st.lampRamp);
      }
      out.push(s);
    });
    return out;
  }
}

/** Find where a route distance falls. */
export function locate(m: Mine, route: readonly number[], s: number): { seg: Seg; along: number; i: number } {
  let lo = 0;
  let hi = route.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m.segs[route[mid]].s0 <= s) lo = mid;
    else hi = mid - 1;
  }
  const seg = m.segs[route[lo]];
  return { seg, along: (s - seg.s0) / seg.len, i: lo };
}

export interface Pose {
  seg: number;
  pos: V3;
  basis: Basis;
}
/** Express a pose in the next segment along the route. */
export const poseToNext = (m: Mine, p: Pose, nextId: number): Pose => {
  const n = m.segs[nextId];
  const d: V3 = [p.pos[0] - n.parentPos[0], p.pos[1] - n.parentPos[1], p.pos[2] - n.parentPos[2]];
  return { seg: nextId, pos: xformInv(n.parentBasis, d), basis: mulB(invB(n.parentBasis), p.basis) };
};
export const poseToPrev = (m: Mine, p: Pose): Pose => {
  const s = m.segs[p.seg];
  const q = xform(s.parentBasis, p.pos);
  return {
    seg: s.prev,
    pos: [q[0] + s.parentPos[0], q[1] + s.parentPos[1], q[2] + s.parentPos[2]],
    basis: mulB(s.parentBasis, p.basis),
  };
};
/** Express a pose in another segment of the same route (route indices from and to). */
export function poseInSeg(m: Mine, route: readonly number[], p: Pose, fromI: number, toI: number): Pose {
  let q = p;
  for (let i = fromI; i < toI; i++) q = poseToNext(m, q, route[i + 1]);
  for (let i = fromI; i > toI; i--) q = poseToPrev(m, q);
  return q;
}
