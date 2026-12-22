// ?mode=ship | damage | tiny | cockpit | glass | missile | debris | furniture | drill | pickups
import { indexedLab } from './kit.ts';
import { baseState } from '../src/engine/state.ts';
import { lookAt, ypr } from '../src/engine/math.ts';
import type { V3 } from '../src/engine/math.ts';
import { PALETTES } from '../src/engine/palettes.ts';
import { RAMP } from '../src/engine/ramps.ts';
import { MeshLayer } from '../src/engine/meshlayer.ts';
import type { FrameState } from '../src/engine/types.ts';
import { MeshBuilder } from '../src/meshes/mesh.ts';
import { SHIP, buildPlume, buildShip } from '../src/meshes/ship.ts';
import { buildFlame, buildMissile } from '../src/meshes/missile.ts';
import { CockpitLayer, defaultCockpitView, glassFillPose } from '../src/meshes/cockpit.ts';
import { DEBRIS_NAMES, FURNITURE_NAMES, PROPS } from '../src/meshes/props.ts';
import { addPickups, pickupInstances } from '../src/meshes/pickups.ts';
import { mix, mixB } from '../src/engine/math.ts';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') ?? 'ship';

const back = new MeshBuilder();
back.box([0, -0.05, 0], [40, 0.05, 40], { ramp: RAMP.ROCK, mat: 206, albedo: 0.4, part: 1 });
back.box([0, 8, 22], [40, 12, 0.5], { ramp: RAMP.SLATE, mat: 206, albedo: 0.35, part: 2 });
const wall = back.build();

/** Camera angles, one per second of lab time. */
const ANGLES: readonly { az: number; el: number; fov?: number }[] = [
  { az: 180, el: 12 }, { az: 145, el: 24 }, { az: 90, el: 6 }, { az: 35, el: 18 },
  { az: 0, el: 4 }, { az: 215, el: -14 }, { az: 160, el: 65 }, { az: 325, el: 30 },
];
const palNames = ['mine', 'mine', 'wrong', 'mine', 'acid', 'reactor', 'mine', 'meat'] as const;

indexedLab(async (gpu) => {
  const m = new MeshLayer(gpu);
  m.add('wall', wall, 1).add('ship', buildShip(), 4).add('plume', buildPlume(), 8);
  m.add('missile', buildMissile(), 8).add('flame', buildFlame(), 8);
  for (const [k, v] of Object.entries(PROPS)) m.add(k, v.build(), 4);
  addPickups(m, 12);
  await m.build();
  // A stand-in map picture: border, crosshair, a few rooms and one bright pixel.
  const W = 960, H = 540;
  const map = gpu.device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const px = new Uint8Array(W * H * 4);
  const dot = (x: number, y: number, v: number, r: number) => { const o = (y * W + x) * 4; px[o] = v; px[o + 1] = r * 17; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    dot(x, y, x < 6 || y < 6 || x >= W - 6 || y >= H - 6 ? 90 : (x % 60 < 2 || y % 60 < 2) ? 26 : 8, RAMP.PHOSPHOR);
  }
  for (let k = 0; k < 9; k++) for (let i = 0; i < 90; i++) for (const w of [0, 1, 2, 3]) {
    const x0 = 180 + k * 62, y0 = 170 + ((k * 77) % 160);
    dot(x0 + i, y0 + w, 190, RAMP.PHOSPHOR); dot(x0 + w, y0 + i, 190, RAMP.PHOSPHOR); dot(x0 + i, y0 + 89 - w, 190, RAMP.PHOSPHOR); dot(x0 + 89 - w, y0 + i, 190, RAMP.PHOSPHOR);
  }
  for (let y = 262; y < 278; y++) for (let x = 472; x < 488; x++) dot(x, y, 255, RAMP.WHITE);
  gpu.queue.writeTexture({ texture: map }, px, { bytesPerRow: W * 4 }, [W, H]);
  const cockpit = await CockpitLayer.create(gpu, map.createView());
  cockpit.visible = false;
  const orbit = (s: FrameState, c: V3, dist: number, az: number, el: number, fov = 55): void => {
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    const p: V3 = [c[0] + Math.sin(a) * Math.cos(e) * dist, c[1] + Math.sin(e) * dist, c[2] + Math.cos(a) * Math.cos(e) * dist];
    s.cam = { pos: p, basis: lookAt(p, c), fovX: (fov * Math.PI) / 180, seg: 0 };
  };
  const studio = (s: FrameState): void => {
    s.lights = [
      { pos: [-7, 9, -5], range: 40, lum: 16, ramp: RAMP.SODIUM },
      { pos: [8, 6, 4], range: 34, lum: 9, ramp: RAMP.COLD },
      { pos: [2, 10, -9], range: 40, lum: 9, ramp: RAMP.WHITE },
    ];
    s.ambient = 0.09;
  };
  return {
    layers: [m, cockpit],
    state(t) {
      const s = baseState(t);
      const i = Math.floor(t);
      studio(s);
      m.clear();
      s.palette.a.set(PALETTES[palNames[i % 8]]);
      const A = ANGLES[i % 8];
      const c: V3 = [0, 3.4, 0];
      if (mode === 'ship' || mode === 'damage' || mode === 'tiny') {
        const dmg = mode === 'damage' ? [0, 0.2, 0.35, 0.5, 0.7, 0.9, 0.9, 0.9][i % 8] : 0;
        const view = mode === 'damage' ? [{ az: 205, el: 30 }, { az: 205, el: 30 }, { az: 205, el: 30 }, { az: 150, el: -5 }, { az: 205, el: 25 }, { az: 330, el: 30 }, { az: 180, el: 14 }, { az: 160, el: 30 }][i % 8] : A;
        if (mode === 'damage') s.palette.a.set(PALETTES.mine);
        m.set('ship', [{ pos: c, basis: ypr(0, 0, 0), damage: dmg, id: 1 }]);
        const pl = SHIP.engines.filter((e) => e[0] > 0 || dmg < 0.65).map((e) => ({ pos: [c[0] + e[0], c[1] + e[1], c[2] + e[2]] as V3, scale: [0.42, 0.42, 1.6] as V3, id: 2 }));
        m.set('plume', pl);
        if (mode !== 'tiny') m.set('wall', [{ pos: [0, 0, 0], id: 9 }]);
        orbit(s, c, mode === 'tiny' ? 95 : 7.6, view.az, view.el);
      } else if (mode === 'missile') {
        m.set('missile', [{ pos: c, basis: ypr(0.2, 0.1, t), id: 1 }]);
        m.set('flame', [{ pos: [c[0], c[1], c[2]], basis: ypr(0.2, 0.1, 0), scale: [1, 1, 2.4], id: 2 }]);
        orbit(s, c, i % 2 ? 9 : 2.6, A.az, A.el);
      }
      if (mode === 'debris' || mode === 'furniture') {
        const names = mode === 'debris' ? DEBRIS_NAMES : FURNITURE_NAMES;
        const cols = 3;
        names.forEach((k, j) => {
          const gap = mode === 'debris' ? 3.6 : 2.6;
          const p: V3 = [((j % cols) - 1) * gap, 3.4 + (1 - Math.floor(j / cols)) * gap * 0.8 + (mode === 'debris' ? 0 : -0.9), 0];
          m.set(k, [{ pos: p, basis: ypr(0.5 + i * 0.9, 0.25 + (i > 1 ? i * 0.5 : 0), 0.1), id: j + 1 }]);
        });
        s.palette.a.set(PALETTES[(['mine', 'mine', 'acid', 'wrong'] as const)[i % 4]]);
        orbit(s, [0, 3.4, 0], mode === 'debris' ? 12 : 8, 180, 4);
      } else if (mode === 'drill') {
        m.set('drill', [{ pos: [0, 2.35, 0], id: 1 }]);
        m.set('wall', [{ pos: [0, 0, 0], id: 9 }]);
        orbit(s, [0, 2.4, 0.6], 12, A.az, Math.max(A.el, 4));
      }
      if (mode === 'pickups') { // real time, for motion sheets. ?wild=0..1, ?far=1 puts each at about 60 px
        const wild = Number(q.get('wild') ?? 0);
        const out: { mesh: string; inst: Parameters<typeof m.push>[1] }[] = [];
        const gap = q.has('far') ? 6 : 1.75;
        for (let k = 0; k < 6; k++) pickupInstances([((k % 3) - 1) * gap, 3.4 + (k < 3 ? 0.45 : -0.45) * gap, 0], ypr(0, 0), k, t, k + 11, wild, out);
        for (const o of out) m.push(o.mesh, o.inst);
        s.lights = [
          { pos: [-4, 7, -5], range: 30, lum: 8, ramp: RAMP.SODIUM },
          { pos: [4, 4, -7], range: 30, lum: 7, ramp: RAMP.WHITE },
        ];
        s.palette.a.set(PALETTES[wild > 0.5 ? 'acid' : 'mine']);
        orbit(s, [0, 3.4, 0], q.has('far') ? 14 : 5.2, 180, 2, 60);
      }
      if (mode === 'cockpit' || mode === 'glass') {
        cockpit.visible = true;
        const v = (cockpit.view = defaultCockpitView());
        v.damage = mode === 'cockpit' ? [0, 0, 0, 0, 0.35, 0.5, 0.7, 0.95][i % 8] : 0;
        v.keys = [0, 1, 3, 7, 7, 7, 7, 7][i % 8];
        v.keyFlash = i === 2 ? 1 : 0;
        v.digits = [-1, -1, 256, 128, 64, 16, 4, 2][i % 8];
        s.palette.a.set(PALETTES[(['mine', 'mine', 'acid', 'mine', 'mine', 'wrong', 'mine', 'meat'] as const)[i % 8]]);
        // A stub tunnel: a wall ahead and lamps sweeping past.
        m.set('wall', [{ pos: [0, -4, 12], id: 9 }]);
        const lz = [2.5, 0.2, 1.5, 4, 0.6, 1.2, 0.2, 2][i % 8];
        s.lights = [
          { pos: [-2.2, 2.6, lz], range: 14, lum: 5, ramp: RAMP.SODIUM },
          { pos: [3, 1.5, lz + 7], range: 14, lum: 3, ramp: RAMP.COLD },
          { pos: [0, -0.5, 1.5], range: 40, lum: 6, ramp: RAMP.WHITE, dir: [0, 0, 1], cosOuter: 0.8, cosInner: 0.95 },
        ];
        s.ambient = 0.05;
        const fov = ((i === 1 || i === 7 ? 110 : i === 3 ? 95 : 80) * Math.PI) / 180;
        s.cam = { pos: [0, 0, 0], basis: ypr(0, 0), fovX: fov, seg: 0 };
        if (mode === 'glass') {
          const k = Math.min(1, i / 5);
          const e = glassFillPose((80 * Math.PI) / 180);
          s.palette.a.set(PALETTES.mine);
          s.cam = {
            pos: [mix(0, e.pos[0], k), mix(0, e.pos[1], k), mix(0, e.pos[2], k)],
            basis: mixB(ypr(0, 0), e.basis, k), fovX: (80 * Math.PI) / 180, seg: 0,
          };
        }
      }
      if (q.has('strip')) { // 0 all on, then textures, lighting and surfaces go, then the 2-color look
        const k = i % 6;
        s.flags = [0, 1, 3, 7, 8, 8][k];
        if (k === 3) { s.post.line = 1; s.post.lineOnly = 1; }
        if (k >= 4) { s.post.duotone = 1; s.post.shades = 2; s.palette.a.set(PALETTES.paper); }
        if (mode === 'ship') orbit(s, c, 9, k === 5 ? 180 : 215, 16);
      }
      s.prevCam = s.cam;
      return s;
    },
  };
});
