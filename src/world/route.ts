// The hand-authored route. Every phrase is placed in bars, so doors and bends land on the music.
import { FLAG, Mine } from './mine.ts';
import { buildGallery, buildHall, lightTwist } from './hall.ts';
import type { Seg } from './mine.ts';
import { HOVER, distanceAtBar } from './speed.ts';
import { GREETINGS } from '../credits.ts';
import { RAMP } from '../engine/ramps.ts';
import { clamp, hash, mix } from '../engine/math.ts';

export const YARD_LEN = 46;
/** Route distance of the mine mouth. */
export const MOUTH = YARD_LEN;
/** Route distance of the hover point at bar 0. */
export const ORIGIN = MOUTH - HOVER;
/** On bar 152 the ship is this far outside the reactor's exit portal. */
export const LAUNCH = 12;
/** Meters between the end of the twisting corridor and the reactor chamber. */
export const ACCESS_LEN = 2430 - LAUNCH - (2137.5 - HOVER);

export interface MineWorld {
  mine: Mine;
  /** Flown in on bars 0-88. From bar 80 these are the corners of the pillar hall. */
  inbound: number[];
  /** Flown backwards on bars 152-176: the same places, then the access shaft to the reactor. */
  escape: number[];
}

/** Where each greeting hangs: bar we pass it, wall (1 right, 3 left), size. Solid walls, eyes on the road, one at a time. */
const GREET_AT: readonly (readonly [number, number, number])[] = [
  [5.75, 3, 1.5], [11, 1, 1.05], [21.5, 1, 1.4], [27, 1, 1.1], [33.2, 3, 1.2], [41.5, 1, 1.3],
];

export function buildMine(): MineWorld {
  const m = new Mine();

  // The yard: a walled pit in front of the mouth.
  const yard = m.stretch(YARD_LEN, 'shaft', '.', 1)[0];
  // Its far wall is a steel facade with the shaft opening cut into it and the mine's name above.
  yard.flags = FLAG.ROUTE | FLAG.CAP_IN | FLAG.YARD | FLAG.FACADE | FLAG.LAMP_A | FLAG.LAMP_B | FLAG.LAMPBOX;
  const opening = yard.exit;
  yard.hole = [opening[0][0], opening[1][0], opening[0][1], opening[2][1]];
  yard.entry = [[-23, -6.6], [24, -6.6], [22, 21], [-21, 20]];
  yard.exit = [[-22, -5.6], [22, -5.6], [21, 17], [-21, 17]];
  yard.mats = ['concrete', 'rock_a', 'rock_b', 'rock_a'];
  yard.facet = 2.4;
  yard.door = 'exit';
  yard.sign = { text: 'title', wall: 4, along: 0, across: 7.2 };
  yard.lamps = [
    { pos: [-6.6, 4.4, YARD_LEN - 2.2], lum: 12, ramp: RAMP.SODIUM, flicker: 0 },
    { pos: [7.4, -1, YARD_LEN - 2.4], lum: 7, ramp: RAMP.COLD, flicker: 0.4 },
  ];

  // Scene 1. Doors sit three beats past the bar on which they open.
  const doors: [Seg, number][] = [[yard, 4]];
  const door = (segs: Seg[], bar: number, ramp: number = RAMP.HAZARD) => {
    const s = segs[segs.length - 1];
    s.doorRamp = ramp;
    s.access = bar === 10 || bar === 14 || bar === 18;
    doors.push([s, bar]);
  };
  const mouth = m.stretch(distanceAtBar(6.75) - HOVER, 'shaft', '. . d14!', 1);
  mouth[0].entry = opening;
  door(mouth, 6);
  door(m.phrase(6.75, 8.75, 'rock', 'd26 r32* .< r24!', 1), 8);
  door(m.phrase(8.75, 10.75, 'rock', '. l36> u16 l22!', 1), 10, RAMP.COLD); // blue access
  door(m.phrase(10.75, 12.75, 'shaft', 'l28 .^ r40 .!', 1), 12);
  door(m.phrase(12.75, 14.75, 'rock', 'd30 d34 r22v .!', 1), 14, RAMP.HAZARD); // yellow access
  door(m.phrase(14.75, 18.75, 'gallery', 'u32 u32 .* . r16< . .* l14!', 1), 18, RAMP.TRIM); // red access
  door(m.phrase(18.75, 22.75, 'gallery', '. .* r26 .> . l30 .* .!', 1), 22);
  m.phrase(22.75, 24, 'works', 'r34 r30>', 1);

  // Scene 2.
  door(m.phrase(24, 28.7, 'vein', '. l30 u16 .< r34 .* l22 d18 r28> . .!', 2), 28);
  m.phrase(28.7, 31.1, 'vein', 'l26 . r30^ . r12 .', 2);
  // Bar 32: the left wall of the fifth segment faces us through a bend. One of its panels will breathe.
  const quiet = m.phrase(31.1, 34.5, 'works', '.x1.2 .x1.2 r12 r34 .x1.2 .x0.8 .x0.9 l18x0.8', 2);
  quiet[4].mats[3] = 'panel_a';
  door(m.phrase(34.5, 36.7, 'vein', 'r30 d20< l34 . .!', 2), 36);
  m.phrase(36.7, 40, 'vein', 'l30 r26 .> r34 l20 .* .', 2);

  // Scene 3.
  m.phrase(40, 43.5, 'works', 'r28 .< l36 u20 .* d28 r18 .>', 3);
  m.phrase(43.5, 47.2, 'rock', 'l32 .* r30< . r24 d26 u26 .^ l20 .*', 3);
  const eyes = (segs: Seg[], bars: number[]) => {
    const d = segs.filter((s) => s.door !== 'none');
    d.forEach((s, i) => {
      s.door = 'eye';
      s.doorRamp = RAMP.WHITE;
      s.doorBar = bars[i] ?? -1;
    });
  };
  // We pass each eye 0.6 bars after it blinks, with a straight run before it so it is seen in full.
  eyes(m.phrase(47.2, 50.1, 'hall', '.x0.93 .x0.93 .x0.93 .x0.93! r14 l14 . .!', 3), [48, 49.5]);
  eyes(m.phrase(50.1, 56, 'works', 'r28 .> l20 .! u16x0.89 .x0.89 .x0.89! r30* . l14 .! d20< l24 . .! r12x1.07', 3), [51, 52, 53.5, 55]);
  m.phrase(56, 59.05, 'flesh', 'l28 . r26 .* u18 l24 . r20 .', 3);
  m.phrase(59.05, 61.4, 'hall', '. . . . . . .', 3);
  m.phrase(61.4, 64, 'flesh', 'r28 . l30 d18 .* r22 .', 3);
  m.phrase(64, 69.7, 'wide', '. r7 r8 . u6 l8 l8 . d6 . r7 . l7 . . .', 3);
  m.phrase(69.7, 72, 'wide', '. . . . . . .', 3);

  // Scene 4: 540 degrees of roll in 20 segments.
  const twist = m.phrase(72, 80, 'twist', Array.from({ length: 20 }, (_, i) => `${i % 5 === 2 ? 'l6' : i % 5 === 4 ? 'r7' : '.'}~27`).join(' '), 4);
  m.fork = twist[twist.length - 1].id;
  lightTwist(twist);
  const inbound = [...m.route];

  for (const [s, bar] of doors) s.doorBar = bar;

  // Signs. The mine talks to its workers. Greetings come first, so they get the walls that are easiest to read.
  const free = inbound.map((id) => m.segs[id]).filter((s) => s !== yard && s.len > 7);
  const put = (bar: number, text: string, wall?: number, scale?: number) => {
    const want = ORIGIN + distanceAtBar(bar);
    const s = free.filter((q) => !q.sign).sort((x, y) => Math.abs(x.s0 + x.len / 2 - want) - Math.abs(y.s0 + y.len / 2 - want))[0];
    const side = wall ?? (hash(s.id * 17 + 3) > 0.5 ? 1 : 3);
    const w = s.side >= 0 && s.sideWall === side ? (side === 1 ? 3 : 1) : side;
    s.sign = { text, wall: w, along: 0.5, across: w === 1 ? 0.58 : 0.42, scale };
  };
  GREETINGS.forEach((_, i) => {
    const [bar, wall, scale] = GREET_AT[i];
    put(bar, `greet${i}`, wall, scale);
  });
  put(5.4, 'days', 1);
  put(7.6, 'keep_clear');
  put(9.4, 'shaft');
  put(13.4, 'level_12');
  put(15.4, 'no_open_color', 1);
  put(16.6, 'drill_zone', 3);
  put(20.6, 'wear_mask', 1);
  put(23.6, 'reactor', 1);
  put(26, 'do_not_look', 3);
  put(35.2, 'reactor', 3);
  put(44, 'up', 1);
  put(60, 'reactor', 1);

  // The way out: an access shaft from the reactor to the end of the twisting corridor, then every
  // segment we flew in through. Bends relax as the speed rises: at 90 m/s a 36 degree corner would
  // turn the camera at more than 300 degrees a second.
  const forward = [...inbound];
  m.route = [m.fork];
  const access = m.stretch(ACCESS_LEN, 'shaft', '. . . . . . . . r26 u14 l30 . r24 d16 l22 .* . . . . . . . .', 7);
  access.forEach((s, i) => {
    if (i % 3 === 1) s.mats = ['hazard', 'tech', 'panel_b', 'steel'];
    forward.push(s.id);
  });
  m.segs[m.fork].next = -1; // scene 4 attaches the pillar hall here
  const escape = m.retrace(forward, (s0) => mix(0.13, 0.42, clamp((s0 - MOUTH) / 2430)));
  m.route = inbound;
  // Scene 4 comes last, so the escape above is a copy of the plain corridor, without windows or hall.
  buildGallery(twist);
  inbound.push(...buildHall(m));
  return { mine: m, inbound, escape };
}
