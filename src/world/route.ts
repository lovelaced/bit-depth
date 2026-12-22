// The hand-authored route. Every phrase is placed in bars, so doors and bends land on the music.
import { FLAG, Mine } from './mine.ts';
import type { Seg } from './mine.ts';
import { HOVER, distanceAtBar } from './speed.ts';
import { GREETINGS } from '../credits.ts';
import { RAMP } from '../engine/ramps.ts';
import { clamp, hash, mix } from '../engine/math.ts';

export const YARD_LEN = 40;
/** Route distance of the mine mouth. */
export const MOUTH = YARD_LEN;
/** Route distance of the hover point at bar 0. */
export const ORIGIN = MOUTH - HOVER;
/** Meters between the end of the twisting corridor and the reactor chamber. */
export const ACCESS_LEN = 2430 - (2137.5 - HOVER);

export interface MineWorld {
  mine: Mine;
  /** Flown in on bars 0-80. */
  inbound: number[];
  /** Flown backwards on bars 152-176: the same places, then the access shaft to the reactor. */
  escape: number[];
}

export function buildMine(): MineWorld {
  const m = new Mine();

  // The yard: a walled pit in front of the mouth.
  const yard = m.stretch(YARD_LEN, 'shaft', '.', 1)[0];
  yard.flags = FLAG.ROUTE | FLAG.CAP_IN | FLAG.YARD | FLAG.LAMP_A | FLAG.LAMP_B;
  yard.entry = [[-19, -10], [19, -10], [21, 17], [-20, 18]];
  yard.mats = ['rock_b', 'rock_a', 'rock_b', 'rock_a'];
  yard.facet = 2.2;
  yard.door = 'exit';
  yard.lamps = [
    { pos: [-6.2, 3.4, YARD_LEN - 3], lum: 9, ramp: RAMP.SODIUM, flicker: 0 },
    { pos: [6.2, 3.4, YARD_LEN - 3], lum: 9, ramp: RAMP.SODIUM, flicker: 0.4 },
  ];

  // Scene 1. Doors sit three beats past the bar on which they open.
  const doors: [Seg, number][] = [[yard, 4]];
  const door = (segs: Seg[], bar: number, ramp: number = RAMP.HAZARD) => {
    const s = segs[segs.length - 1];
    s.doorRamp = ramp;
    doors.push([s, bar]);
  };
  door(m.stretch(distanceAtBar(6.75) - HOVER, 'shaft', '. . . d14!', 1), 6);
  door(m.phrase(6.75, 8.75, 'rock', 'd26 r32* .< r24!', 1), 8);
  door(m.phrase(8.75, 10.75, 'rock', '. l36> u16 l22!', 1), 10, RAMP.COLD);
  door(m.phrase(10.75, 12.75, 'shaft', 'l28 .^ r40 .!', 1), 12);
  door(m.phrase(12.75, 14.75, 'rock', 'd30 d34 r22v .!', 1), 14, RAMP.TRIM);
  door(m.phrase(14.75, 18.75, 'gallery', 'u32 u32 .* . r16< . .* l14!', 1), 18);
  door(m.phrase(18.75, 22.75, 'gallery', '. .* r26 .> . l30 .* .!', 1), 22, RAMP.COLD);
  m.phrase(22.75, 24, 'works', 'r34 r30>', 1);

  // Scene 2.
  door(m.phrase(24, 28.7, 'vein', '. l30 u16 .< r34 .* l22 d18 r28> . .!', 2), 28);
  m.phrase(28.7, 31.1, 'vein', 'l26 . r30^ . r12 .', 2);
  m.phrase(31.1, 34.5, 'works', '. . .* . . .* . .', 2);
  door(m.phrase(34.5, 36.7, 'vein', 'r30 d20< l34 . .!', 2), 36, RAMP.TRIM);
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
  eyes(m.phrase(47.2, 49.6, 'hall', '. . .! . . . .!', 3), [48, 49.5]);
  eyes(m.phrase(49.6, 56, 'works', 'r28 .> l30 .! u20 . r24 .!* l30 d22< . .! r26 . l22 . .!', 3), [51, 52, 53.5, 55]);
  m.phrase(56, 59.05, 'flesh', 'l28 . r26 .* u18 l24 . r20 .', 3);
  m.phrase(59.05, 61.4, 'hall', '. . . . . . .', 3);
  m.phrase(61.4, 64, 'flesh', 'r28 . l30 d18 .* r22 .', 3);
  m.phrase(64, 69.7, 'wide', '. r7 r8 . u6 l8 l8 . d6 . r7 . l7 . . .', 3);
  m.phrase(69.7, 72, 'wide', '. . . . . . .', 3);

  // Scene 4: 540 degrees of roll in 20 segments.
  const twist = m.phrase(72, 80, 'twist', Array.from({ length: 20 }, (_, i) => `${i % 5 === 2 ? 'l6' : i % 5 === 4 ? 'r7' : '.'}~27`).join(' '), 4);
  m.fork = twist[twist.length - 1].id;
  const inbound = [...m.route];

  for (const [s, bar] of doors) s.doorBar = bar;

  // Signs. Greetings run through scenes 1 to 4.
  const spots = inbound.map((id) => m.segs[id]).filter((s) => s.id > 1 && s.len > 7 && s.door === 'none');
  GREETINGS.forEach((text, i) => {
    const s = spots[Math.floor(((i + 0.6) / GREETINGS.length) * spots.length)];
    const wall = s.side >= 0 ? (s.sideWall === 1 ? 3 : 1) : hash(i * 17 + 3) > 0.5 ? 1 : 3;
    s.sign = { text, wall, along: 0.5, across: 0.6, height: 1.15 };
  });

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
  return { mine: m, inbound, escape };
}
