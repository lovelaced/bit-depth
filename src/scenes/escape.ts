// Scene 7, bars 152-175. The remaining color count is the countdown.
import { add, clamp, hash, mix, mulB, noise1, smooth, step01, xform, ypr } from './util.ts';
import type { MeshInstance } from '../engine/meshlayer.ts';
import { PALETTES, cycleRamps, mixPalettes, reducePalette } from '../engine/palettes.ts';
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
import { gateBlocks } from './numerals.ts';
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
  }).filter((f, k) => (f.late ? k % 3 === 0 : true) && f.d > 60);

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
      const slide = k === 0 ? 1 : ctx.calm ? smooth(0, 4, into) : smooth(0, 1, into);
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
      P.b.set(P.a);

      const post = s.post;
      post.shades = done ? st.shades : prev.shades;
      post.exposure = 1.25;
      post.bloom = k >= 4 ? 0.12 : 0.34;
      post.persist = k === 0 ? 0.18 : k <= 2 ? 0.34 : k === 3 ? 0.22 : 0;
      post.zoom = 1 + 0.0011 * flight.speed * 0.5;
      post.duotone = duo;
      post.line = two ? 1 : k === 4 ? 0.8 : k === 3 ? 0.35 : 0;
      post.lineLum = 0.95;
      s.flags = two ? 8 : 0;
      fx.gfx = two ? 1 : 0;

      s.fog = two ? 0.004 : 0.014;
      s.ambient = two ? 0.10 : 0.045;
      s.headlight = two ? 1.5 : 1.1;

      // The mine is dying: lamps fail ahead of us, pipes run dry.
      fx.dry = smooth(152, 166, bar);
      fx.flow = -t * 9;
      fx.veins = k < 3 ? 0.9 : 0.4;
      fx.wet = 0.8;
      fx.door = () => 1;
      const kick = L.kick.env(t, 0.1);
      fx.lamp = (i) => {
        const seg = world.mine.segs[i];
        if (two) return Math.floor(seg.s0 / 48) !== Math.floor((seg.s0 + seg.len) / 48) ? 0.8 : 0;
        const h = hash(i * 29 + 3);
        const fail = smooth(0, 0.5, (bar - 152) / 24 - h * 0.9);
        const buzz = noise1(t * 6 + h * 50, i) * 0.25 * fail;
        return clamp(1 - fail * 0.85 + buzz, 0.05, 1.1) * (1 + 0.25 * kick * (h > 0.6 ? 1 : 0));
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
        const size = g.text.length === 3 ? 0.62 : g.text.length === 2 ? 0.86 : 1.02;
        // We arrive from the far side, so turn the gate to face us.
        gateBlocks(g.text, { ...pose, basis: mulB(pose.basis, ypr(Math.PI, 0)) }, size, two || k === 4 ? RAMP.WHITE : [RAMP.WHITE, RAMP.HAZARD, RAMP.VEIN_B, RAMP.SODIUM, RAMP.WHITE, RAMP.WHITE][k], near, t, blocks);
        if (near < 60 && !two) s.lights.push({ pos: add(pose.pos, xform(pose.basis, [0, 0, 1.5])), range: 30, lum: 5, ramp: RAMP.WHITE });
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
