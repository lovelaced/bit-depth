// What the visuals see: every audible event, on named lanes, with sample-exact times.
import { BREAKS, BREAK_STEPS, steps, swingOf, type Edit } from './parts.ts';
import { heardAt } from '../audio/slow.ts';
import { BAR, SAMPLE_RATE } from '../timeline.ts';
import { makeLane } from './lane.ts';
import { song } from './song.ts';
import type { LaneName, Score, ScoreEvent } from './types.ts';

export { song } from './song.ts';

/**
 * Ids carried in `value` by events on the fx lane, so visuals can tell effects apart.
 * Pickups are FX.pickup + PICKUP id (100..105). Access doors are FX.accessLock + door value and
 * FX.accessDoor + door value, where door value is 2 blue, 3 yellow, 4 red.
 */
const KINDS = [
  'drill', 'servo', 'doorstop', 'suck', 'breath', 'powerdown', 'relay', 'tube', 'relight', 'riser', 'blink', 'dissolve', 'swap', 'twist',
  'bubble', 'eyes', 'dive', 'missile', 'crackhit', 'burst', 'stretch', 'storm', 'finalhit', 'drain', 'alarm', 'impact', 'blast', 'shock',
  'fold', 'approach', 'gate', 'pipe', 'sunrise', 'doorslam',
  // The warship. One event per shot: each laser step, each missile of a salvo, each lock-on tick.
  // `plasmahit` is the moment a plasma ball bursts. `slow` is where bullet time begins.
  'arm', 'laser', 'beam', 'charge', 'plasma', 'plasmahit', 'plasmaburst', 'salvo', 'target', 'watch', 'slow',
  // Falling through the map screen of the next ship inside.
  'nest',
  // The end of an `arm`: the weapon slams into place.
  'armlock',
  // The warship's guns hit our missile in flight.
  'shotdown',
  // The map winds into a cable, and its sections clamp onto our hull (the `lock` markers).
  'winding', 'clamp',
] as const;
export const FX = {
  ...(Object.fromEntries(KINDS.map((k, i) => [k, i + 1])) as Record<(typeof KINDS)[number], number>),
  pickup: 100, accessLock: 110, accessDoor: 120,
} as const;
const fxId = (kind: string, value: number): number => {
  if (kind === 'key' || kind === 'energy' || kind === 'shield' || kind === 'ammo') return FX.pickup + value;
  if (kind === 'lock') return FX.accessLock + value;
  if (kind === 'hydraulic') return FX.accessDoor + value;
  const id = (FX as Record<string, number>)[kind];
  if (id === undefined) throw new Error(`Effect "${kind}" has no id`);
  return id;
};

const snap = (t: number): number => Math.round(t * SAMPLE_RATE) / SAMPLE_RATE;
const BEEP_VOICE = { lead: 0, arp: 1, bass: 2, kick: 3, snare: 4, hat: 5, pixel: 6 } as const;

/** Where a sound written at t is actually heard once the mix edits have moved it. */
function throughEdits(e: ScoreEvent, edits: readonly Edit[]): ScoreEvent[] {
  const bar = e.t / BAR;
  const out: ScoreEvent[] = [];
  if (!edits.some((d) => bar >= d.dst - 1e-9 && bar < d.dst + d.len - 1e-9)) out.push(e);
  for (const d of edits) {
    if (bar < d.src - 1e-9 || bar >= d.src + d.len - 1e-9) continue;
    const u = bar - d.src;
    // A reversed hit is felt where it peaks, which is where its attack ends up.
    out.push({ ...e, t: snap((d.rev ? d.dst + d.len - u : d.dst + u) * BAR) });
  }
  return out;
}

function build(): Score {
  const L: Record<LaneName, ScoreEvent[]> = {
    kick: [], snare: [], hat: [], metal: [], acid: [], sub: [], lead: [], chord: [], fx: [], beep: [],
  };
  const event = (t: number, vel: number, o: Partial<ScoreEvent>): ScoreEvent => ({ t: snap(t), dur: 0, note: 0, value: 0.5, ...o, vel: Math.min(1, vel) });
  /** Bullet time delays what it stretches, and swallows what never gets its turn. */
  const push = (lane: LaneName, e: ScoreEvent): void => {
    const t = heardAt(e.t);
    if (t !== null) L[lane].push(t === e.t ? e : { ...e, t: snap(t) });
  };
  const add = (lane: LaneName, t: number, vel: number, o: Partial<ScoreEvent> = {}): void => {
    for (const e of throughEdits(event(t, vel, o), song.edits)) push(lane, e);
  };
  // The kick keeps time through bullet time, so it skips that step.
  for (const k of song.kicks) L.kick.push(...throughEdits(event(k.t, k.vel, { value: k.kind === 'boss' ? 1 : k.drive }), song.edits));
  for (const m of song.metals) add('metal', m.t, m.vel, { note: m.note });
  for (const a of song.acids) if (a.voice < 2) add('acid', a.t, a.vel, { dur: a.dur, note: a.note, value: a.open, accent: a.accent, slide: a.slide });
  for (const x of song.subs) add('sub', x.t, x.vel, { dur: x.dur, note: x.note });
  for (const x of song.leads) add('lead', x.t, x.vel, { dur: x.dur, note: x.note, value: x.value });
  let last = -1;
  for (const c of song.chords) if (c.t !== last) { last = c.t; add('chord', c.t, c.vel, { dur: c.dur, note: c.note, value: c.value }); }
  for (const f of song.fx) {
    const o = { dur: f.dur, note: f.note ?? 0, value: fxId(f.kind, f.value), accent: f.accent };
    // Weapons join the mix after the folded bars, so they are heard exactly where they are written.
    const vel = f.heard ?? f.vel;
    if (f.direct) push('fx', event(f.t, vel, o)); else add('fx', f.t, vel, o);
  }
  for (const h of song.hits) add(h.kind === 'slab' || h.kind === 'clap' || h.kind === 'roll' ? 'snare' : 'hat', h.t, h.vel);
  // Drums inside the chopped breaks. Ghost notes come through quietly.
  for (const c of song.chops) {
    const def = BREAKS[c.src];
    const rate = 2 ** (c.semis / 12);
    for (let i = 0; i < Math.ceil(c.len * rate); i++) {
      const step = (c.step + i) % BREAK_STEPS;
      const u = (steps(i) + swingOf(c.src, step)) / rate;
      if (u >= steps(c.len) - 0.002) continue;
      const t = c.t + (c.rev ? steps(c.len) - u : u);
      const v = (s: string): number => (s[step] === '.' ? 0 : Number(s[step]) / 9);
      const o = { value: c.rev ? 1 : 0.5 };
      if (v(def.kick)) add('kick', t, v(def.kick) * c.vel, o);
      if (v(def.snare)) add('snare', t, v(def.snare) * c.vel, o);
      if (v(def.ghost)) add('snare', t, v(def.ghost) * c.vel * 0.6, o);
      const h = Math.max(v(def.hat), v(def.open), v(def.ride), v(def.crash));
      if (h) add('hat', t, h * c.vel, o);
    }
  }
  for (const b of song.beeps) {
    add('beep', b.t, b.vel, { dur: b.dur, note: b.note, value: BEEP_VOICE[b.voice] });
    if (b.voice === 'lead' || b.voice === 'pixel') add('lead', b.t, b.vel, { dur: b.dur, note: b.note });
    if (b.voice === 'kick') add('kick', b.t, b.vel);
    if (b.voice === 'snare') add('snare', b.t, b.vel);
    if (b.voice === 'hat') add('hat', b.t, b.vel);
  }
  // A layered kick and break kick on the same instant count once, at the louder level.
  for (const lane of ['kick', 'snare', 'hat'] as const) {
    const list = L[lane].sort((a, b) => a.t - b.t || b.vel - a.vel);
    L[lane] = list.filter((e, i) => i === 0 || e.t - list[i - 1].t > 0.004);
  }
  return { lanes: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, makeLane(k as LaneName, v)])) as Score['lanes'] };
}

export const score: Score = build();
