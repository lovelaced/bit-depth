// Scene 7, bars 152-175. The remaining color count is the countdown.
import { add, clamp, hash, mix, mulB, noise1, smooth, step01, xform, ypr } from './util.ts';
import type { MeshInstance } from '../engine/meshlayer.ts';
import { PALETTES, cycleRamps, invertPalette, mixPalettes, reducePalette } from '../engine/palettes.ts';
import { RAMP } from '../engine/ramps.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { score } from '../score/index.ts';
import { markers } from '../score/markers.ts';
import { BAR, BEAT, ESCAPE_STAGES } from '../timeline.ts';
import { curveAt } from '../world/flight.ts';
import { poseInSeg } from '../world/mine.ts';
import type { Pose } from '../world/mine.ts';
import { defaultFx } from '../world/minelayer.ts';
import { MOUTH } from '../world/route.ts';
import { metersToMouth } from '../world/speed.ts';
import type { Ctx, Scene } from './context.ts';
import { gateBlocks, gateSize } from './numerals.ts';
import { DEBRIS } from './props.ts';
import { sit } from './seat.ts';
import type { Jolt } from './seat.ts';

const bursts = markers('burst').map((m) => m.bar);
const jolts: Jolt[] = [
  ...bursts.map((b) => ({ t: b * BAR, amp: 0.16 })),
  ...ESCAPE_STAGES.slice(1).map((s) => ({ t: s.bar * BAR, amp: 0.24 })),
];
/** Gates: 256 hangs a bar into the shaft, the others sit exactly where their stage begins. */
const gates = ESCAPE_STAGES.map((s, i) => ({ text: String(s.colors), bar: i === 0 ? 153 : s.bar }));

/** Meters between lamps that still work. They whip past up to five times a second. */
const LAMP_GAP = 17;

/**
 * The palette turns inside out on the drums, harder with every color lost. Only the final lookup changes, so
 * this costs no colors. Seconds per hit for each stage: on the drop itself, then on the main snares.
 */
const DROP = [0, 0.067, 0.083, 0.1, 0.117, 0.133];
const SNAP = [0, 0, 0.034, 0.05, 0.05, 0.067];
/** The last roll flips the picture on every hit, faster and faster, and stops for the single pixel of the exit. */
const ROLL = 175.43;
const PIXEL = markers('exitpixel')[0].bar;
function inverted(t: number, k: number): boolean {
  const bar = t / BAR;
  if (k > 0 && t - ESCAPE_STAGES[k].bar * BAR < DROP[k]) return true;
  if (bar >= PIXEL) return false;
  const { events, index } = score.lanes.snare;
  const now = index(t);
  if (bar >= ROLL) return (now - index(ROLL * BAR)) % 2 === 1;
  for (let i = now; i >= 0 && t - events[i].t < SNAP[k]; i--) if (events[i].vel > 0.95) return true;
  return false;
}

export async function createEscape(ctx: Ctx): Promise<Scene> {
  const { world, mine, props, cockpit } = ctx;
  const route = world.escape;
  const blocks: MeshInstance[] = [];
  const chunks: Record<string, MeshInstance[]> = {};
  for (const d of DEBRIS) chunks[d] = [];

  const placeAt = (s: number, i: number): Pose => {
    const c = curveAt(world, route, s);
    return poseInSeg(world.mine, route, c, c.i, i);
  };

  // Things that break loose ahead of us. Authored spacing, seeded detail.
  const falls = Array.from({ length: 190 }, (_, k) => {
    const d = 2380 - k * 12.6;
    const late = d < 540;
    return { d: d + hash(k * 5) * 7, kind: Math.floor(hash(k * 3 + 1) * DEBRIS.length), side: hash(k * 9 + 4) > 0.5 ? 1 : -1, h: hash(k * 11 + 7), late };
  }).filter((f, k) => (f.late ? k % 3 === 0 : true) && f.d > 60)
    // Nothing may hang in front of a numeral.
    .filter((f) => gates.every((g) => f.d < metersToMouth(g.bar) - 6 || f.d > metersToMouth(g.bar) + 55));

  return {
    layers(): Layer[] {
      return [mine, props, cockpit];
    },
    state(t: number, s: FrameState): FrameState {
      const bar = t / BAR;
      const L = score.lanes;
      let k = 0;
      while (k + 1 < ESCAPE_STAGES.length && bar >= ESCAPE_STAGES[k + 1].bar) k++;
      const st = ESCAPE_STAGES[k];
      const prev = ESCAPE_STAGES[Math.max(0, k - 1)];
      const into = (t - st.bar * BAR) / BEAT; // beats since the stage began
      const slide = k === 0 ? 1 : smooth(0, 1, into);
      const done = slide >= 1;

      props.clear();
      mine.fx = defaultFx();
      const fx = mine.fx;
      const fov = mix(80, 110, smooth(152, 175.5, bar));
      const flight = sit(ctx, s, t, (fov * Math.PI) / 180, jolts);
      const D = metersToMouth(bar);
      const two = k === 5;
      const duo = two ? (done ? 1 : 0) : 0;

      // Palette. Every stage works on the survivors of the last one.
      const P = s.palette;
      mixPalettes(P.a, PALETTES.acid, PALETTES.meat, 0.5 + 0.5 * Math.sin(bar * 0.9));
      mixPalettes(P.a, P.a.slice(), PALETTES.mine, 0.45);
      const beatStep = Math.floor(t / BEAT);
      if (k <= 1) cycleRamps(P.a, [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C], beatStep);
      if (k > 0) reducePalette(P.a, prev.ramps, prev.shades, 1);
      reducePalette(P.a, st.ramps, st.shades, slide);
      // Hue itself dies with the 4-color stage: what is left is almost neutral.
      const gray = k < 4 ? 0 : k === 4 ? 0.8 * slide : 0.8;
      if (gray > 0) for (let i = 0; i < 256; i++) {
        P.a[i * 3 + 1] *= 1 - gray;
        P.a[i * 3 + 2] *= 1 - gray;
      }
      if (inverted(t, k)) invertPalette(P.a);
      P.b.set(P.a);

      const post = s.post;
      post.shades = done ? st.shades : prev.shades;
      post.exposure = k >= 4 ? 1 : k === 3 ? 1.6 : 1.35;
      post.bloom = two ? 0.2 * smooth(175.8, 176, bar) : k === 4 ? 0.2 : 0.34;
      post.dither = k === 4 ? 0.25 : 1;
      post.persist = k === 0 ? 0.18 : k <= 2 ? 0.34 : k === 3 ? 0.22 : 0;
      post.zoom = 1 + 0.0011 * flight.speed * 0.5;
      post.duotone = duo;
      post.flood = smooth(175.93, 175.995, bar);
      post.line = two ? 1 : k === 4 ? 0.8 : k === 3 ? 0.35 : 0;
      post.lineLum = 0.95;
      s.flags = two ? 8 : k === 4 ? 1 | 16 : 0; // 4 colors: textures are gone, flat shapes remain
      fx.gfx = two ? 1 : 0;

      s.fog = two ? 0.004 : 0.014;
      s.ambient = k === 4 ? 0.05 : 0.075;
      s.headlight = k === 4 ? 5.5 : 1.8;

      // The mine is dying: lamps fail ahead of us, pipes run dry.
      fx.dry = smooth(152, 166, bar);
      fx.flow = -t * 9;
      fx.veins = two ? 0 : k < 3 ? 0.9 : 0.5;
      // Walls come apart, a little more with every color lost.
      fx.crumble = two ? 0 : mix(0.35, 1, smooth(152, 164, bar));
      fx.fire = mix(0.5, 1.2, smooth(152, 160, bar));
      fx.wet = 0.8;
      fx.door = () => 1;
      const kick = L.kick.env(t, 0.1);
      fx.lamp = (i) => {
        const seg = world.mine.segs[i];
        if (two) return 0;
        // Keep the walls around a numeral dark so it stands out.
        const mid = seg.s0 + seg.len / 2 - MOUTH;
        if (gates.some((g) => Math.abs(mid - metersToMouth(g.bar)) < 17)) return 0.12;
        const h = hash(i * 29 + 3);
        // Power is failing: only some lamps still burn.
        const alive = Math.floor(seg.s0 / LAMP_GAP) !== Math.floor((seg.s0 + seg.len) / LAMP_GAP) ? 1 : 0.03;
        const fail = k === 4 ? 0 : smooth(0, 0.5, (bar - 152) / 24 - h * 0.9);
        const buzz = noise1(t * 6 + h * 50, i) * 0.25 * fail;
        return alive * clamp(1 - fail * 0.6 + buzz, 0.05, 1.1) * (1 + 0.2 * kick * (h > 0.6 ? 1 : 0));
      };
      if (k < 4) {
        for (let q = 0; q < 6; q++) {
          const i = L.lead.index(t) - q;
          const e = L.lead.events[i];
          if (!e) break;
          const age = t - e.t;
          if (age < 1.2) fx.pulses.push({ s: flight.s - 12 - age * 70, amp: Math.exp(-age * 2.2) * 0.9, ramp: e.note % 3, width: 6 });
        }
      }

      // The blast behind us, always almost catching up.
      const push = k >= 4 ? 0 : 1;
      if (push) {
        const surge = 0.65 + 0.35 * noise1(t * 1.7, 9);
        s.lights.push({ pos: add(s.cam.pos, xform(s.shipBasis, [0.5, 1, -9])), range: 46, lum: 7 * surge, ramp: RAMP.SODIUM });
      }
      // Four grays need one strong light to carve the facets out, so the blast throws its glare ahead of us.
      if (k === 4) {
        for (const [z, lum] of [[20, 5], [48, 9]]) s.lights.push({ pos: add(s.cam.pos, xform(s.shipBasis, [0.8, 1.6, z])), range: 60, lum: lum * slide, ramp: RAMP.WHITE });
      }
      for (const b of bursts) {
        const age = t - b * BAR;
        if (age < 0 || age > 0.9) continue;
        const at = placeAt(MOUTH + metersToMouth(b) - 26, flight.i);
        s.lights.push({
          pos: add(at.pos, xform(at.basis, [-3.4, 2.4, 0])), range: 40, lum: 12 * Math.exp(-age * 4),
          ramp: [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C][bursts.indexOf(b) % 3],
        });
      }

      // The exit: an iris that opens from a pinhole. Its angular size grows evenly from one pixel.
      const open = step01(175.75, 176, bar);
      if (bar >= 175.75) {
        const tan = Math.tan((fov * Math.PI) / 360);
        const from = (1.1 / 480) * tan;
        fx.exitAperture = Math.min(7, Math.max(0.02, D) * from * Math.pow((tan * 1.6) / from, Math.pow(open, 0.85)));
        fx.white = 1;
      }

      // Numerals.
      blocks.length = 0;
      for (const g of gates) {
        const gd = metersToMouth(g.bar);
        const near = D - gd;
        if (near < 0 || near > 175) continue;
        const pose = placeAt(MOUTH + gd, flight.i);
        const size = gateSize(g.text);
        // We arrive from the far side, so turn the gate to face us.
        gateBlocks(g.text, { ...pose, basis: mulB(pose.basis, ypr(Math.PI, 0)) }, size, two || k === 4 ? RAMP.WHITE : [RAMP.WHITE, RAMP.HAZARD, RAMP.VEIN_B, RAMP.SODIUM, RAMP.WHITE, RAMP.WHITE][k], near, t, blocks);
        if (near < 115 && !two) s.lights.push({ pos: add(pose.pos, xform(pose.basis, [0, 0, 1.5])), range: 30, lum: 3.2 * smooth(115, 70, near), ramp: RAMP.WHITE });
      }

      // Dust and embers hang still in the tunnel; at this speed they become streaks.
      const streak = flight.speed * 0.035;
      for (let q = 0; q < (two ? 40 : 70); q++) {
        const cell = Math.floor(D / 105 + hash(q * 3 + 2));
        const d = (cell - hash(q * 3 + 2)) * 105 + hash(q * 5 + cell * 17) * 105;
        const near = D - d;
        if (near < 3 || near > 100 || d < 30) continue;
        const pose = placeAt(MOUTH + d, flight.i);
        const a = hash(q * 7 + cell * 3) * Math.PI * 2;
        const rad = 1.6 + hash(q * 11 + cell) * 2.1;
        const w = two ? 0.035 : 0.022 + 0.02 * hash(q * 13);
        blocks.push({
          pos: add(pose.pos, xform(pose.basis, [Math.cos(a) * rad, Math.sin(a) * rad * 0.8, 0])), basis: pose.basis,
          scale: [w, w, streak * (two ? 2.2 : 1)], ramp: two || q % 3 ? RAMP.WHITE : RAMP.SODIUM, emit: q % 3 ? 0.5 : 1.3, id: 0.93,
        });
      }
      // Color sprays out of the glass pipe where it bursts.
      if (k < 4) {
        bursts.forEach((b, bi) => {
          const age = t - b * BAR;
          if (age < 0 || age > 1.1) return;
          const at = placeAt(MOUTH + metersToMouth(b) - 26, flight.i);
          for (let q = 0; q < 30; q++) {
            const h1 = hash(q * 5 + bi * 91), h2 = hash(q * 9 + bi * 37), h3 = hash(q * 3 + bi * 53);
            const p: [number, number, number] = [-3.3 + (1.5 + h1 * 7) * age, 2.3 + (h2 * 5 - 2) * age - 6 * age * age, (h3 - 0.5) * 26 * age];
            const size = (0.08 + 0.16 * h2) * smooth(1.1, 0.6, age);
            blocks.push({ pos: add(at.pos, xform(at.basis, p)), basis: ypr(h1 * 6, h2 * 6), scale: size, ramp: [RAMP.VEIN_A, RAMP.VEIN_B, RAMP.VEIN_C][(bi + (h3 > 0.8 ? 1 : 0)) % 3], emit: 1.1, id: 0.95 });
          }
        });
      }
      props.set('block', blocks);

      // Falling structure.
      for (const d of DEBRIS) chunks[d].length = 0;
      for (const f of falls) {
        const near = D - f.d;
        if (near < -4 || near > 110) continue;
        const pose = placeAt(MOUTH + f.d, flight.i);
        const tau = near / flight.speed; // seconds until we pass
        const fall = clamp(1.15 - tau, 0, 2);
        const y = 3.4 - 9 * fall * fall * (0.5 + f.h * 0.5);
        const x = f.side * (2.3 + f.h * 1.2);
        const spin = fall * (1.5 + f.h * 3);
        chunks[DEBRIS[f.kind]].push({
          pos: add(pose.pos, xform(pose.basis, [x, Math.max(-3.1, y), 0])),
          basis: mulB(pose.basis, ypr(f.h * 6 + spin * 0.6, spin * f.side, f.h * 3 + spin)),
          scale: 0.8 + f.h * 0.6, seed: f.h, id: 0.3 + f.h * 0.5,
        });
      }
      for (const d of DEBRIS) props.set(d, chunks[d]);

      s.mineLamps?.();
      const cv = cockpit.view;
      cv.damage = 0.9;
      cv.digits = st.colors;
      cv.alarm = 1;
      cv.keys = 7;
      cv.keyFlash = 0;
      cv.power = k >= 4 ? 0.6 : 1;
      cv.glass = 0.8;
      s.env.kick = kick;
      return s;
    },
  };
}
