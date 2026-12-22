// Scene 4, bars 72-87: the 540 degree twist, the ship beside us, and one pillar with three rooms.
//
// Who does what: kicks run along the lamps of the twist, ring the water, and swell the house lamps.
// Glass notes make the frost glint. The organ stirs the pianos. Snares push the other ship's engines.
// Hats, ticks and the sub are left alone.
import { MeshLayer } from '../engine/meshlayer.ts';
import { PALETTES } from '../engine/palettes.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import { score } from '../score/index.ts';
import { CIRCUIT, distanceAtBar } from '../world/speed.ts';
import type { Ctx, Scene } from './context.ts';
import { addFurniture, drawFurniture } from './geometry/furniture.ts';
import { addGhost, besidePose, drawGhost } from './geometry/ghost.ts';
import { ROOM_PALETTES } from './geometry/palettes.ts';
import { flyIn } from './inbound.ts';
import { add, mix, mulB, smooth, smoother, xform, ypr } from './util.ts';

/** The pilot looks out of the side window, then back. Radians to the left. */
const glanceAt = (bar: number, calm: boolean): number =>
  (calm ? 0.36 : 0.60) * smoother(74.1, 75.1, bar) * (1 - smoother(77.2, 78.3, bar));

export async function createGeometry(ctx: Ctx): Promise<Scene> {
  const own = new MeshLayer(ctx.gpu);
  addGhost(own);
  addFurniture(own);
  await own.build();
  const layers: Layer[] = [ctx.mine, ctx.props, own, ctx.cockpit];
  const L = score.lanes;
  const start = distanceAtBar(80);

  return {
    layers: () => layers,
    state(t: number, s: FrameState): FrameState {
      const { bar, flight, fx } = flyIn(ctx, t, s);
      own.clear();
      const kick = L.kick.env(t, 0.16);
      const u = s.user;

      // Which room, and how many circuits we have flown.
      const turn = bar < 80 ? -1 : (distanceAtBar(bar) - start) / CIRCUIT;
      const room = bar < 80 ? -1 : Math.min(3, Math.floor(turn + 1e-6)) % 3;
      s.palette.a.set(room < 0 ? PALETTES.meat : ROOM_PALETTES[room]);
      s.palette.b.set(ROOM_PALETTES[(room + 1) % 3]);
      u[0] = room;

      // ---- The twist ----
      if (bar < 81) {
        for (let q = 0, n = 0; q < 6 && n < 4; q++) {
          const e = L.kick.events[L.kick.index(t) - q];
          if (!e || e.t < 108 - 1e-6) break;
          const age = t - e.t;
          u[8 + n] = flight.s + 3 + age * 52;
          u[12 + n] = e.vel * Math.exp(-age * 1.1);
          n++;
        }
        const g = glanceAt(bar, ctx.calm);
        for (const [c, b] of [[s.cam, bar], [s.prevCam, bar - 1 / 90]] as const) {
          const a = b === bar ? g : glanceAt(b, ctx.calm);
          if (a > 0) { // leaning forward brings the window frame out of the way
            c.pos = add(c.pos, xform(c.basis, [0.27 * a, 0.03 * a, 0.57 * a]));
            c.basis = mulB(c.basis, ypr(-a, a * 0.16));
          }
        }
        if (bar > 73 && bar < 79.5) {
          const snare = L.snare.env(t, 0.14);
          drawGhost(own, s, besidePose(ctx.world, bar, flight, ctx.calm), t, snare);
        }
        u[3] = 1;
      }

      // ---- The hall ----
      const hall = smooth(79, 80, bar);
      u[1] = 10;
      if (bar > 78.5) {
        const e = L.kick.last(t);
        if (room === 0 && e && bar < 82.6) {
          u[1] = t - e.t;
          u[2] = 0.5 * e.vel * Math.exp(-(t - e.t) * 1.6);
        }
        u[4] = t;
        u[5] = room === 1 ? L.metal.env(t, 0.28) : 0.15;
        const swell = room === 2 ? kick : 0;
        u[6] = swell;
        if (turn > 1.5 && turn < 3.1) {
          drawFurniture(own, s, Math.floor(turn * 4 + 1e-6), turn, t, swell, room === 2 ? L.lead.env(t, 0.2) : 0, room !== 2);
        }
        const lamp = fx.lamp;
        fx.lamp = (i) => (ctx.world.mine.pillar.includes(i) ? 1 + 0.12 * swell : lamp(i));
        s.fog = mix(0.02, room === 1 ? 0.014 : 0.012, hall);
        s.headlight = mix(1, room === 1 ? 0.35 : 0.7, hall);
        s.ambient = mix(0.039, [0.045, 0.16, 0.075][Math.max(0, room)], hall);
      }
      s.mineLamps?.();
      return s;
    },
  };
}
