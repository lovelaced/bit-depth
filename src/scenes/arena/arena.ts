// Scenes 5 and 6, bars 96 to 151: the reactor, the warship, and the way out.
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { IndexedRenderer } from '../../engine/indexed.ts';
import { add, clamp, hash, lookAt, mix, mul, noise1, norm, smooth, smoother, sub, xform } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { MeshLayer } from '../../engine/meshlayer.ts';
import { PALETTES, cycleRamps, invertPalette, mixPalettes } from '../../engine/palettes.ts';
import type { Palette } from '../../engine/palettes.ts';
import { RAMP } from '../../engine/ramps.ts';
import { Shared } from '../../engine/shared.ts';
import { DEPTH_FORMAT, DEPTH_STATE, GBUFFER_TARGETS, VOLUME_TARGETS } from '../../engine/types.ts';
import type { FrameState, Layer, LightDef } from '../../engine/types.ts';
import { CockpitLayer } from '../../meshes/cockpit.ts';
import { VERTEX_LAYOUT } from '../../meshes/mesh.ts';
import { buildFlame, buildMissile } from '../../meshes/missile.ts';
import { DEBRIS_NAMES, PROPS } from '../../meshes/props.ts';
import { SHIP, buildPlume, buildShip } from '../../meshes/ship.ts';
import { BAR } from '../../timeline.ts';
import { volleyRamp, bolts, ballAt, balls, beamAt, boltAt, burn, burstBall, burstRadius, bursts, homerPos, homers, impacts, stains } from './arsenal.ts';
import { camera, cameraSpace, inCockpit } from './camera.ts';
import { CELLS, PEEL, cells, peelSlot } from './cells.ts';
import { FX_FLOATS, FX_MAX, Fx } from './fx.ts';
import { CASTERS, Casters, between } from './casters.ts';
import { BONE } from './hull.ts';
import type { Plate } from './hull.ts';
import { EXIT_OPEN, createHandoff, escapePalette } from './handoff.ts';
import type { MineView } from './handoff.ts';
import { PHASE_PALETTES as K } from './palettes.ts';
import { PLATE_FLOATS, PlateRig } from './plates.ts';
import {
  BLASTS, MEET, MISSILE_COUNT, PORTALS, SHOT_DOWN, foldPlanes, missile, shipDamage, shipPose, throughPortal, worldBar,
} from './stage.ts';
import type { Portal } from './stage.ts';
import { CHARGE, GILL, IRIS, SLAM, VOLLEYS, cannonMouth, gunMuzzle, lidsOpen } from './stance.ts';
import { slerpB } from './tracks.ts';
import { buildWarship } from './warship.ts';
import { buildMine } from '../../world/route.ts';
import { GLASS_GAIN } from '../automap/display.ts';
import type { MineWorld } from '../../world/route.ts';

export { ARENA_EXIT, arenaWorld } from './stage.ts';
export { EXIT_OPEN } from './handoff.ts';

export interface ArenaDeps {
  /** Cockpit map display, 960x540 rgba8unorm. Ignored when `cockpit` is given. */
  display?: GPUTextureView;
  /** Share the demo's cockpit layer instead of making another. */
  cockpit?: CockpitLayer;
  quality?: 'low' | 'medium' | 'high';
  /** The mine we escape through. The last bar is flown on its route. */
  world?: MineWorld;
  /** True when the mine is drawn behind the exit portal from EXIT_OPEN on. Otherwise a plain tunnel stands in. */
  mineBehindExit?: boolean;
}
export interface Arena {
  layers(t: number): Layer[];
  /** Valid from bar 95 to bar 152.4. */
  state(t: number, base: FrameState): FrameState;
  /** outside, startSeg and toSeg for the mine layer behind the exit portal. Assign onto MineFx from EXIT_OPEN on. */
  mineView(bar: number): MineView;
}

/** Lab switches. Always off in the demo. */
export const arenaDebug = { flat: false, noSwarm: false };

const TEXELS = 1 << 20;
const PEEL_START = 104.0;
const ARENA_FLOATS = 92 + CASTERS * 8;
const MARKS_PER_CELL = 12;
const BURN_AT = 1024; // where the beam's line starts in the marks buffer

/** Shockwave start bars and the palette each one leaves behind. */
const WAVES: readonly { bar: number; pal: Palette }[] = [
  { bar: 104.5, pal: K.warshipEmber },
  { bar: 108, pal: K.warshipToxic },
  { bar: 110, pal: K.warshipRose },
  { bar: 112, pal: K.warshipGold },
  { bar: 114, pal: K.warshipIce },
];
const WAVE_SPEED = 88; // meters per bar: reaches the ship on bar 105

/** The hits that turn the whole palette inside out: song bar, how long, and what is seen (1 inverted, 2 white). */
const SLAMS: readonly (readonly [number, number, 1 | 2])[] = [
  [104, 0.03, 1], [105, 0.02, 1], [105.5 + SLAM, 0.02, 1], [106 + SLAM, 0.02, 1], [106.5 + SLAM, 0.02, 1], [107, 0.03, 1], [SHOT_DOWN, 0.012, 1],
  [113, 0.045, 1], [115.5, 0.04, 1], [119, 0.02, 1], [119.75, 0.05, 2], [126.75, 0.045, 1], [127.5, 0.02, 2], [131, 0.02, 1], [133.25, 0.02, 1],
  [134, 0.05, 2], [134.06, 0.03, 1], [138, 0.05, 1], [138.5, 0.02, 1], [139, 0.03, 1], [139.25, 0.02, 1], [150, 0.05, 2], [150.05, 0.04, 1],
];

export async function createArena(gpu: Gpu, _shared: Shared, deps: ArenaDeps): Promise<Arena> {
  const d = gpu.device;
  const step = deps.quality === 'low' ? 8 : deps.quality === 'medium' ? 4 : 2;
  const count = TEXELS / step;

  const rig = new PlateRig(buildWarship());
  const { mesh } = rig;
  const VB = GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST;
  const SB = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
  const buf = (label: string, size: number, usage: number, data?: GPUAllowSharedBufferSource): GPUBuffer => {
    const b = d.createBuffer({ label, size, usage });
    if (data) gpu.queue.writeBuffer(b, 0, data);
    return b;
  };
  const vb = buf('warship', mesh.vertices.byteLength, VB, mesh.vertices);
  const ib = buf('warship plate ids', mesh.plateIds.byteLength, VB, mesh.plateIds as Uint32Array<ArrayBuffer>);
  const instBuf = buf('warship plates', rig.out.byteLength, SB);
  const uni = buf('arena', ARENA_FLOATS * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const slotBuf = buf('peel slots', 384 * 4, SB, peelSlot as Int32Array<ArrayBuffer>);
  const cellBuf = buf('peel cells', 256 * 4, SB, Uint32Array.from(PEEL));
  const fx = new Fx();
  const casters = new Casters(mesh);
  const fxBuf = buf('effects', FX_MAX * FX_FLOATS * 4, SB);
  const marks = markBuffers();
  const markBuf = buf('marks', marks.data.byteLength, SB, marks.data);
  const markCellBuf = buf('marks per panel', marks.lists.byteLength, SB, marks.lists);
  const sparkBuf = buf('texels', count * 16, GPUBufferUsage.STORAGE);

  const V = GPUShaderStage.VERTEX, FR = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE;
  const ro = (binding: number, visibility: number): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: { type: 'read-only-storage' } });
  const un = (visibility: number): GPUBindGroupLayoutEntry => ({ binding: 0, visibility, buffer: { type: 'uniform' } });
  const mk = (entries: GPUBindGroupLayoutEntry[], res: GPUBuffer[]) => {
    const layout = d.createBindGroupLayout({ entries });
    return { layout, group: d.createBindGroup({ layout, entries: res.map((buffer, i) => ({ binding: entries[i].binding, resource: { buffer } })) }) };
  };
  const gPlates = mk([un(V | FR), ro(1, V)], [uni, instBuf]);
  const gWalls = mk([un(FR), ro(1, FR), ro(2, FR), ro(3, FR)], [uni, slotBuf, markBuf, markCellBuf]);
  const gFx = mk([un(V | FR), ro(1, V)], [uni, fxBuf]);
  const gVol = mk([un(FR)], [uni]);
  const gSwarm = mk([un(C), ro(1, C), { binding: 2, visibility: C, buffer: { type: 'storage' } }], [uni, cellBuf, sparkBuf]);
  const gSparks = mk([ro(0, V)], [sparkBuf]);
  const L0 = Shared.layout(gpu);
  const pl = (...l: GPUBindGroupLayout[]) => d.createPipelineLayout({ bindGroupLayouts: [L0, ...l] });
  const [mPlates, mWalls, mVol, mSwarm, mSparks, mIris, mFx] = await Promise.all(
    ['arena_plates', 'arena_walls', 'arena_volume', 'arena_swarm', 'arena_sparks', 'arena_iris', 'arena_fx'].map((n) => shader(gpu, n)),
  );
  const plateLayout: GPUVertexBufferLayout = { arrayStride: 4, attributes: [{ shaderLocation: 5, offset: 0, format: 'uint32' }] };
  const [pPlates, pWalls, pVol, pSparks, pIris, pSwarm, pFx] = await Promise.all([
    d.createRenderPipelineAsync({
      label: 'warship', layout: pl(gPlates.layout), vertex: { module: mPlates, buffers: [VERTEX_LAYOUT, plateLayout] },
      fragment: { module: mPlates, targets: GBUFFER_TARGETS }, depthStencil: DEPTH_STATE,
    }),
    d.createRenderPipelineAsync({
      label: 'chamber', layout: pl(gWalls.layout), vertex: { module: mWalls }, fragment: { module: mWalls, targets: GBUFFER_TARGETS }, depthStencil: DEPTH_STATE,
    }),
    d.createRenderPipelineAsync({
      label: 'dust', layout: pl(IndexedRenderer.gbufferLayout(gpu), gVol.layout),
      vertex: { module: mVol }, fragment: { module: mVol, targets: VOLUME_TARGETS },
    }),
    d.createRenderPipelineAsync({
      label: 'texels', layout: pl(gSparks.layout), vertex: { module: mSparks }, fragment: { module: mSparks, targets: GBUFFER_TARGETS },
      depthStencil: DEPTH_STATE, primitive: { topology: 'triangle-strip' },
    }),
    d.createRenderPipelineAsync({
      label: 'pupil', layout: pl(gVol.layout), vertex: { module: mIris }, fragment: { module: mIris, targets: GBUFFER_TARGETS },
      depthStencil: { format: DEPTH_FORMAT, depthCompare: 'always', depthWriteEnabled: true },
    }),
    d.createComputePipelineAsync({ label: 'swarm', layout: pl(gSwarm.layout), compute: { module: mSwarm } }),
    d.createRenderPipelineAsync({
      label: 'effects', layout: pl(gFx.layout), vertex: { module: mFx }, fragment: { module: mFx, targets: GBUFFER_TARGETS },
      depthStencil: DEPTH_STATE, primitive: { topology: 'triangle-strip' },
    }),
  ]);

  // Everything that is a mesh but not the warship: our ship, missiles, junk.
  const props = new MeshLayer(gpu);
  props.add('ship', buildShip(), 2).add('plume', buildPlume(), 4).add('missile', buildMissile(), 72).add('flame', buildFlame(), 72);
  for (const n of DEBRIS_NAMES) props.add(n, PROPS[n].build(), 24);
  await props.build();
  const cockpit = deps.cockpit ?? (deps.display ? await CockpitLayer.create(gpu, deps.display) : null);

  const hand = createHandoff(deps.world ?? buildMine());
  /** Hull and pilot's eye. During bar 151 both slide onto the escape's flight path. */
  const seatAt = (b: number): { hull: { pos: V3; basis: Basis }; eye: V3; rail: number; turn: number } => {
    const own = shipPose(worldBar(b));
    const eye0 = add(own.pos, xform(own.basis, SHIP.eye));
    if (b <= 151) return { hull: own, eye: eye0, rail: 0, turn: 0 };
    const rail = smoother(151, 151.7, b);
    const turn = smoother(151.42, 151.7, b);
    const r = hand.ride(b);
    const eye = add(eye0, mul(sub(r.ship.pos, eye0), rail));
    const basis = slerpB(own.basis, r.ship.basis, turn);
    return { hull: { pos: sub(eye, xform(basis, SHIP.eye)), basis }, eye, rail, turn };
  };
  /** The cockpit is drawn from the inside, and at the end while we drop into it from above. */
  const seated = (f: FrameState): boolean => inCockpit(f.bar) && (f.bar > 150 || Math.hypot(...sub(f.cam.pos, seatAt(f.bar).eye)) < 0.9);
  /** The cockpit may be shared with other scenes, so every field is set, every time. */
  const seatCockpit = (b: number): void => {
    if (!cockpit) return;
    const s = seatAt(b);
    const v = cockpit.view;
    v.pos = s.eye;
    v.basis = s.hull.basis;
    v.damage = shipDamage(worldBar(b));
    v.power = b < 97 ? smooth(96.1, 96.9, b) : 1;
    v.alarm = b > 103.2 ? 1 : 0;
    v.digits = b >= 152 ? 256 : -1;
    v.glass = GLASS_GAIN;
    v.keys = 7;
    v.keyFlash = 0;
  };
  const ar = new Float32Array(ARENA_FLOATS);
  const emitOf = (b: number, w: number) => (p: Plate): number => {
    if (p.kind === 'pipe') return w < 104 ? smooth(95.8, 96.6, b) * (0.75 + 0.25 * Math.sin(b * 2 + p.k)) : Math.exp(-(w - 104) * 2.2) * 1.2;
    if (p.kind === 'shell') return 1.1 * Math.exp(-(w - 104) * 0.8);
    if (p.mod === 'eye') return smooth(106.9, 107.02, w) * (1 - smooth(150.4, 151.5, w)) * (w > 127.5 && w < 128.3 ? 0.4 + 0.6 * Math.round(hash(Math.floor(b * 16))) : 1);
    const alive = smooth(p.lock, p.lock + 0.2, w) * (1 - smooth(150, 150.4, w));
    if (p.bone >= BONE.GUN && p.bone < BONE.FIN) { // the bores glow while the gun works
      const g = (p.bone - BONE.GUN) >> 1;
      let k = 0.12;
      for (const v of VOLLEYS) if (v.guns.includes(g) && w >= v.w - 0.02 && w < v.w + 0.25) k = Math.max(k, 1.8 * Math.exp(-Math.max(0, w - v.w) * 12));
      return alive * k;
    }
    if (p.mod === 'pod' || p.mod === 'rackL') return alive * (0.15 + 1.1 * GILL.at(w));
    if (p.mod === 'cannon') return alive * (0.25 + 1.4 * CHARGE.at(w));
    if (p.mod === 'engine') return alive * (0.75 + 0.35 * noise1(w * 20, p.k) + 0.5 * smooth(106.95, 107.05, w) * (1 - smooth(107.3, 108, w))) * (w > 139.8 && p.k % 2 ? 0.25 : 1);
    return alive * (w > 140 ? 0.5 : 1); // lamps
  };
  const flashOf = (w: number) => (_: Plate, at: V3): number => {
    let f = 0;
    for (const x of BLASTS) {
      const s = (w - x.bar) * BAR;
      if (s < 0 || s > 0.6 || x.bar === 103) continue;
      f += (0.9 * Math.exp(-s * 9)) / (1 + (Math.hypot(...sub(at, x.pos)) / (5 + 2.2 * x.size)) ** 2);
    }
    return f;
  };

  /** Everything in the arena uniform, from time alone. */
  const writeArena = (f: FrameState): void => {
    const b = f.bar;
    const w = worldBar(b);
    const a = ar;
    a.fill(0);
    const hatch = w >= 104;
    const beat = f.env.kick;
    const coreR = hatch
      ? mix(3.2, 4.2, smooth(104.5, 107, w)) * (1 + 0.05 * beat) + 1.1 * smooth(145, 146.5, w)
      : 6;
    const wavePulse = Math.max(0, ...WAVES.map((x) => (b >= x.bar ? Math.exp(-(b - x.bar) * 3) : 0)));
    const coreB = hatch
      ? 0.95 + 0.7 * wavePulse + 0.35 * IRIS.at(w) * smooth(145, 145.5, b) + 0.25 * beat + 0.35 * CHARGE.at(w) + (b > 144 && b < 150 ? 0.5 : 0) + 0.25 * Math.exp(-Math.max(0, w - 104) * 3)
      : 0.92 * smooth(95.6, 96.6, b) * (1 - 0.35 * smooth(103.0, 103.1, b));
    const strip = b >= 142 && b < 150 ? 0.4 : 1;
    // Emptied, the core caves in just before the ship flies through where it was.
    a.set([coreR * (1 - smoother(150.62, 150.77, w)), coreB * (b >= 142 && b < 144 ? 0.8 : 1), smooth(150.25, 150.7, w), 1], 0);
    const eye = smoother(103.52, 103.8, b);
    a.set([smooth(103.18, 103.5, b), smoother(103.45, 103.85, b), hatch ? 0 : 1, eye], 4);
    const dart = mix(0.5, 0, smoother(103.72, 103.86, b)) * Math.sin(b * 40 > 0 ? 1.2 : 0);
    const look = norm([dart, 0.02, -1]);
    const liquid = smooth(116, 119, b) * (1 - smooth(127.9, 128.6, b));
    a.set([look[0], look[1], look[2], liquid], 8);
    const eyes = smooth(119.95, 120.05, b) * (1 - smooth(127.25, 127.3, b));
    const hunt = smooth(107, 107.4, b) * lidsOpen(w) * (1 - smooth(116, 116.3, b)) + smooth(119.9, 121, b);
    a.set([w, PEEL_START, eyes, Math.min(1, hunt)], 12);
    const lamps = b < 104 ? 0.10 * smooth(96, 97, b) : mix(0.1, 0.85, smooth(104.6, 107, b)) * strip;
    const back = b < 104 ? 0 : smooth(105.2, 107, b) * (b > 142 && b < 150 ? 0 : 1) * (1 - smooth(150.9, 151.5, b));
    a.set([b, b * 0.55, lamps, back], 16);
    // The room folds shut around the warship.
    foldPlanes(b, w).forEach(({ n, d: dist }, i) => a.set([n[0], n[1], n[2], dist], 20 + i * 4));
    const sp = cameraSpace(b);
    const p = b > 128.55 && sp < PORTALS.length && b > PORTALS[sp].open && b < PORTALS[sp].close + 0.4 ? PORTALS[sp] : null;
    if (p) {
      const grow = smoother(p.open, p.open + 0.3, b);
      a.set([...p.a.pos, p.radius * grow, ...p.a.basis.f, grow > 0.01 ? 1 : 0, ...p.a.basis.r, 0, ...p.b.pos, 0, ...p.b.basis.f, 0, ...p.b.basis.r, 0], 32);
    }
    const ap = b < 119.98 || b > 121 ? -1 : mix(0.13, 2.3, smoother(120.0, 120.42, b));
    const haze = b < 104 ? 1.3 : b < 134 ? 1.0 : b < 142 ? 0.55 : b < 144 ? 1.0 : b < 150 ? 0.16 : 1.1;
    a.set([ap, haze * smooth(95.9, 96.8, b) * (1 - smooth(151.2, 151.8, b)), b < 104 ? 1 : 0.45, smooth(150.4, 151.2, b)], 56);
    const charge = balls.find((x) => w > x.charge - 0.2 && w < x.w + 0.05);
    a.set([deps.mineBehindExit && b >= EXIT_OPEN ? 1 : 0, fx.count, charge ? charge.w - charge.charge : 0, step], 60);
    a.set([...MEET, 134], 64);
    a.set([...cannonMouth(charge ? w : 134), charge ? charge.charge : 134], 76);
    a.set([...balls[0].to, balls[0].end], 80);
    a.set([hatch ? 1.0 : 1.25, hatch ? 0.85 : 1, (hatch ? mix(1, 0.5, smooth(104.5, 106.5, b)) : 1) * (1 - 0.8 * smooth(118.5, 119, b) * (1 - smooth(119.7, 119.76, b))), smooth(104.2, 105, b)], 68); // the room goes dark behind the launch at 119
    a.set([smooth(150, 151.5, w), smooth(150.25, 152, w), b >= 104 && b < 151.8 ? 1 : 0, arenaDebug.flat ? 1 : 0], 72);
    const shot = brightestShot(w);
    if (shot && (b < 142 || b >= 150)) {
      a.set([...shot.pos, shot.lum, shot.ramp, shot.pure], 84);
      a.set(casters.fill(w), 92);
    }
    gpu.queue.writeBuffer(uni, 0, a);
  };

  const placeProps = (f: FrameState): void => {
    const b = f.bar;
    const w = worldBar(b);
    props.clear();
    const s = seatAt(b).hull;
    // Knocked out through the canopy: do not draw the hull while the camera is still inside it.
    const outside = !inCockpit(b) && (b > 110 || Math.hypot(...sub(f.cam.pos, s.pos)) > 6);
    const sp = cameraSpace(b);
    const portal = sp < PORTALS.length && b > 128.55 && b < 134 ? PORTALS[sp] : null;
    if (outside) {
      const thrust = b > 150 ? 1.6 : b > 140 && b < 148 ? 0.35 : 0.8 + 0.3 * noise1(b * 9, 2);
      props.push('ship', { pos: s.pos, basis: s.basis, damage: shipDamage(w), emit: 1 });
      for (const e of SHIP.engines) props.push('plume', { pos: add(s.pos, xform(s.basis, e)), basis: s.basis, scale: [0.42, 0.42, 2.2 * thrust], emit: 1.4 });
      if (portal && b > portal.open + 0.3) { // the same ship, if it can be seen through the hole
        const g = throughPortal(portal, s);
        if (seenThrough(portal, g.pos, f.cam.pos)) {
          props.push('ship', { ...g, damage: shipDamage(w), emit: 1 });
          for (const e of SHIP.engines) props.push('plume', { pos: add(g.pos, xform(g.basis, e)), basis: g.basis, scale: [0.42, 0.42, 2.2 * thrust], emit: 1.4 });
        }
      }
    }
    for (let i = 0; i < MISSILE_COUNT; i++) {
      const m = missile(i, w);
      if (!m.alive) continue;
      let pose = { pos: m.pos, basis: m.basis };
      if (i === 5) {
        if (m.space < sp) continue;
        if (m.space > sp && portal) pose = throughPortal(PORTALS[sp], pose);
      }
      const size = i === 0 ? 1.4 : 2.1;
      props.push('missile', { ...pose, scale: size, emit: 1 });
      const root = add(pose.pos, mul(pose.basis.f, -0.66 * size));
      const eye = sub(f.cam.pos, root);
      const away = Math.hypot(...eye);
      // Right behind a missile, its flame points at the lens. Keep the tip well short of it, or it strobes over half the frame.
      const at = Math.max(0, -(eye[0] * pose.basis.f[0] + eye[1] * pose.basis.f[1] + eye[2] * pose.basis.f[2]) / away);
      const long = size * 2.6 * (1 + 0.2 * noise1(b * 14, i));
      props.push('flame', { pos: root, basis: pose.basis, scale: [size * 1.6, size * 1.6, long / (1 + (at * at * long) / (0.3 * away))], emit: 1.2 });
    }
    for (const m of homers) {
      if (w <= m.w || w >= m.end) continue;
      const pos = homerPos(m, w);
      const f0 = sub(homerPos(m, w + 0.004), homerPos(m, w - 0.004));
      let pose = { pos, basis: lookAt([0, 0, 0], norm(f0)) };
      const near = Math.hypot(...sub(pos, f.cam.pos));
      if (near < 2.5) continue;
      if (portal) {
        const g = throughPortal(portal, pose);
        if (seenThrough(portal, g.pos, f.cam.pos)) pose = g;
      }
      const grow = smooth(0, 0.04, w - m.w);
      props.push('missile', { ...pose, scale: 2.3 * grow, emit: 1, ramp: undefined });
      props.push('flame', { pos: add(pose.pos, mul(pose.basis.f, -1.5)), basis: pose.basis, scale: [2.3 * grow, 2.3 * grow, 3.4 * grow], emit: 1.3, ramp: m.ramp });
    }
    // Junk thrown by the blasts, chunky and close to the lens.
    for (const x of BLASTS) {
      const sec = (w - x.bar) * BAR;
      if (sec < 0 || sec > 9 || x.bar === 103) continue;
      const n = Math.min(20, Math.round(3 + x.size * 3));
      for (let i = 0; i < n; i++) {
        const h = (q: number) => hash(i * 17 + q + Math.round(x.bar * 8) * 211);
        const dir = norm([h(1) - 0.5, h(2) - 0.5, h(3) - 0.62]);
        const v = 14 + 38 * h(4);
        const run = v * (1 - Math.exp(-sec * 0.9)) / 0.9;
        const a = sec * (h(5) - 0.5) * 9 + h(6) * 6;
        const scale = (0.7 + 1.1 * h(7)) * (1 - smooth(6, 9, sec));
        props.push(DEBRIS_NAMES[i % DEBRIS_NAMES.length], {
          pos: add(x.pos, mul(dir, run)), scale, flash: 0.5 * Math.exp(-sec * 5),
          basis: { r: [Math.cos(a), Math.sin(a), 0], u: [-Math.sin(a) * Math.cos(a * 0.7), Math.cos(a) * Math.cos(a * 0.7), Math.sin(a * 0.7)], f: [Math.sin(a) * Math.sin(a * 0.7), -Math.cos(a) * Math.sin(a * 0.7), Math.cos(a * 0.7)] },
        });
      }
    }
  };

  /** When the swarm has work to do, in song bars. */
  const swarming = (b: number): boolean => !arenaDebug.noSwarm && ((b >= 104 && b < 108) || (b >= 115.85 && b < 121.1) || (b >= 131.85 && b < 141) || (b >= 142 && b < 143.05) || (b >= 150 && b < 152));
  /** Rows of 256 workgroups to run. The great burst fills the frame at close range, so it makes do with fewer. */
  const rows = (b: number): number => Math.ceil((count / 65536) * (b >= 134 && b < 141 ? 0.5 : 1));
  const main: Layer = {
    prepare(enc, f) {
      const w = worldBar(f.bar);
      fx.fill(f.bar, w, f.cam.pos, cameraSpace(f.bar));
      if (fx.count) gpu.queue.writeBuffer(fxBuf, 0, fx.data, 0, fx.count * FX_FLOATS);
      writeArena(f);
      rig.update(w, flashOf(w), emitOf(f.bar, w), f.cam.pos);
      gpu.queue.writeBuffer(instBuf, 0, rig.out);
      placeProps(f);
      props.prepare();
      if (cockpit) {
        seatCockpit(f.bar);
        if (seated(f)) cockpit.prepare();
      }
      if (swarming(f.bar)) {
        const pass = enc.beginComputePass({ label: 'swarm' });
        pass.setPipeline(pSwarm);
        pass.setBindGroup(0, _shared.group);
        pass.setBindGroup(1, gSwarm.group);
        pass.dispatchWorkgroups(256, rows(f.bar));
        pass.end();
      }
    },
    draw(pass, f) {
      const b = f.bar;
      pass.setPipeline(pPlates);
      pass.setBindGroup(1, gPlates.group);
      pass.setVertexBuffer(0, vb);
      pass.setVertexBuffer(1, ib);
      const sp = cameraSpace(b);
      const portal = b > 128.6 && b < 134 && sp < PORTALS.length && b > PORTALS[sp].open;
      pass.draw(mesh.count, portal ? 2 : 1);
      props.draw(pass, f);
      if (cockpit && seated(f)) cockpit.draw(pass, f);
      if (swarming(b)) {
        pass.setPipeline(pSparks);
        pass.setBindGroup(1, gSparks.group);
        pass.draw(4, rows(b) * 65536);
      }
      pass.setPipeline(pWalls);
      pass.setBindGroup(1, gWalls.group);
      pass.draw(3);
      if (fx.count && b >= 103 && b < 152) {
        pass.setPipeline(pFx);
        pass.setBindGroup(1, gFx.group);
        pass.draw(4, fx.count * (portal ? 2 : 1));
      }
      if (b >= 119.98 && b < 120.5) {
        pass.setPipeline(pIris);
        pass.setBindGroup(1, gVol.group);
        pass.draw(3);
      }
    },
    volume(pass) {
      pass.setPipeline(pVol);
      pass.setBindGroup(2, gVol.group); // the renderer has bound the G-buffer as group 1
      pass.draw(3);
    },
  };
  const list = [main];

  const RING = [RAMP.VEIN_A, RAMP.TRIM, RAMP.SODIUM, RAMP.HAZARD, RAMP.ACID, RAMP.PHOSPHOR, RAMP.VEIN_B, RAMP.COLD, RAMP.VEIN_C];

  return {
    layers: () => list,
    mineView: hand.mineView,
    state(t, base) {
      const f = base;
      const b = f.bar;
      const w = worldBar(b);
      f.world = w * BAR;
      const c = camera(b);
      const c0 = camera(b - 1 / 90);
      const seat = (x: number, p: V3): V3 => {
        // The pilot's eye is a meter above the ship's center. Blend it in with the seat.
        const k = x < 105.2 ? 1 - smoother(104.85, 105.12, x) : smoother(150.6, 151.4, x);
        return k > 0 ? add(p, mul(xform(shipPose(worldBar(x)).basis, SHIP.eye), k)) : p;
      };
      const place = (x: number, q: { pos: V3; basis: Basis; fov: number }) => {
        let pos = seat(x, q.pos);
        let basis = q.basis;
        if (x > 151) {
          const h = seatAt(x);
          const r = hand.ride(x);
          const own = shipPose(worldBar(x));
          pos = add(pos, sub(h.eye, add(own.pos, xform(own.basis, SHIP.eye)))); // carried along by the hull
          basis = slerpB(basis, r.cam.basis, h.turn);
        }
        return { pos, basis, fovX: (q.fov * Math.PI) / 180, seg: 0 };
      };
      f.cam = place(b, c);
      f.prevCam = place(b - 1 / 90, c0);
      const out = smooth(151.5, 152, b); // toward the look of the escape
      const now = seatAt(b);
      const s = now.hull;
      // The map display finds the cockpit from shipPos until bar 151.9, and from the cockpit's own pose after that.
      const lamp = smooth(151.9, 152, b);
      f.shipPos = lamp > 0 ? add(s.pos, mul(sub(add(now.eye, xform(s.basis, [0, -0.9, 0.8])), s.pos), lamp)) : s.pos;
      if (b >= 151) seatCockpit(b);
      f.shipBasis = s.basis;
      f.headlight = mix(1, 1.8, out);
      f.fog = b < 104 ? 0.0035 : mix(0.0018, 0.014, out);
      f.ambient = b < 104 ? 0.02 : mix(0.05, 0.075, out);
      f.flags = (b >= 140 && b < 150 ? 1 : 0) | (b >= 142 && b < 150 ? 2 : 0) | (b >= 144 && b < 150 ? 4 : 0);

      // ---- Light ----
      const L: LightDef[] = [];
      const lit = b < 142 || b >= 150;
      if (lit) {
        L.push({ pos: add(s.pos, xform(s.basis, SHIP.headlight)), dir: s.basis.f, range: 90, lum: (b < 104 ? 5 : 9) * (1 - smooth(151.7, 152.15, b)), ramp: RAMP.WHITE, cosOuter: 0.86, cosInner: 0.96 });
        // The blast behind us, as the escape has it.
        if (out > 0) L.push({ pos: add(now.eye, xform(s.basis, [0.5, 1, -9])), range: 46, lum: 7 * out * (0.65 + 0.35 * noise1(t * 1.7, 9)), ramp: RAMP.SODIUM });
      }
      if (b >= 104.4 && lit) {
        const on = smooth(104.8, 107, b) * (1 - smooth(151.4, 151.95, b)); // the room goes dark as we leave it
        // Two high lamps behind the warship for its outline, a soft low key in front.
        // While we look out of its lens, the front lamps step down and one lamp rakes the wall from the side.
        const rake = smooth(119.9, 120.4, b) * (1 - smooth(127, 128, b));
        const front = 1 - 0.8 * rake;
        if (rake > 0) {
          L.push({ pos: [-74, 6, -46], range: 210, lum: 1500 * rake, ramp: RAMP.WHITE });
          L.push({ pos: [70, -48, -20], range: 150, lum: 330 * rake, ramp: RAMP.VEIN_C });
        }
        L.push({ pos: [58, 50, 58], range: 220, lum: 1500 * on, ramp: RAMP.COLD });
        L.push({ pos: [-64, 34, 50], range: 220, lum: 1300 * on, ramp: RAMP.VEIN_A });
        L.push({ pos: [-30, -26, -70], range: 200, lum: 620 * on * front, ramp: RAMP.SODIUM });
        L.push({ pos: [22, 42, -56], range: 200, lum: 520 * on * front, ramp: RAMP.WHITE });
        // A small lamp follows the ship so it never drowns.
        L.push({ pos: add(s.pos, [2.5, 6, -5]), range: 16, lum: 2.6, ramp: RAMP.WHITE });
      }
      // A key on the claw our fourth missile is about to take.
      const key = smooth(126.8, 127.1, b) * (1 - smooth(127.9, 128.5, b));
      if (key > 0) L.push({ pos: [62, 8, -58], range: 90, lum: 1500 * key, ramp: RAMP.WHITE });
      for (let i = 0; i < MISSILE_COUNT; i++) {
        const m = missile(i, w);
        if (m.alive) L.push({ pos: add(m.pos, mul(m.basis.f, -2)), range: 26, lum: 5, ramp: RAMP.SODIUM });
      }
      if (lit) weaponLights(L, w, c.pos);
      for (const x of BLASTS) {
        const sec = (w - x.bar) * BAR;
        if (sec >= 0 && sec < 1.6) L.push({ pos: add(x.pos, [0, 0, -4]), range: 50 + x.size * 20, lum: 90 * x.size * Math.exp(-sec * 3.4), ramp: RAMP.SODIUM });
      }
      f.lights = L;

      // ---- Palette ----
      const P = f.palette;
      let cur: Palette = PALETTES.reactor;
      let next: Palette = PALETTES.reactor;
      let radius = -1;
      for (const x of WAVES) {
        if (b < x.bar) break;
        cur = next;
        next = x.pal;
        radius = (b - x.bar) * WAVE_SPEED;
      }
      if (b >= 104.5 && b < 116) {
        P.a.set(cur);
        P.b.set(next);
        if (radius > 215) { P.a.set(next); radius = -1; }
      } else if (b >= 116 && b < 120) {
        mixPalettes(P.a, K.warshipIce, K.warshipLiquid, smooth(116, 117, b));
        P.b.set(P.a);
      } else if (b >= 120 && b < 124) {
        P.a.set(K.warshipSight);
        P.b.set(P.a);
      } else if (b >= 124 && b < 128) {
        // Hard cuts: the hunt, bullet time, and the shot back.
        P.a.set(b < 126.25 ? K.warshipHunt : b < 126.75 ? K.warshipStill : K.warshipEmber);
        P.b.set(P.a);
      } else if (b >= 128 && b < 134) {
        mixPalettes(P.a, K.warshipEmber, K.warshipFold, smooth(128, 128.5, b));
        P.b.set(P.a);
      } else if (b >= 134 && b < 140) {
        P.a.set(K.warshipFold);
        // Everything is frozen except this.
        const st = (b - 134) * 4;
        const k = Math.floor(st) + smoother(0.0, 0.35, st - Math.floor(st));
        if (b < 138) cycleRamps(P.a, RING, k);
        else mixPalettes(P.a, K.warshipFold, PALETTES.reactor, smooth(138.6, 140, b));
        P.b.set(P.a);
      } else {
        P.a.set(PALETTES.reactor);
        if (b >= 150.8) {
          escapePalette(P.b, b);
          mixPalettes(P.a, PALETTES.reactor, P.b, smooth(150.8, 151.75, b));
        }
        P.b.set(P.a);
      }

      for (const [at, len, look] of SLAMS) {
        if (b < at || b >= at + len) continue;
        for (const q of [P.a, P.b]) {
          if (look === 1) invertPalette(q);
          else for (let i = 0; i < q.length; i += 3) { q[i] = mix(q[i], 0.97, 0.9); q[i + 1] *= 0.25; q[i + 2] *= 0.25; }
        }
        break;
      }

      // ---- Post ----
      const p = f.post;
      p.exposure = 1.35;
      p.bloom = b < 104 ? 0.55 : mix(0.4, 0.34, out);
      p.bloomThreshold = mix(1.1, p.bloomThreshold, out);
      p.persist = 0.18 * smooth(151.75, 152, b);
      p.zoom = 1 + 0.0011 * hand.ride(Math.max(b, 151)).speed * 0.5 * out;
      if (radius >= 0) {
        p.waveCenter = [0, 0, 0];
        p.waveRadius = radius;
        p.waveWidth = 3.4;
      }
      if (b < 96.7) {
        // The automap's wireframe gains surfaces.
        p.line = 1 - smooth(96.1, 96.6, b);
        p.lineOnly = 1 - smoother(95.7, 96.5, b);
        p.lineRamp = RAMP.PHOSPHOR;
        p.lineLum = 1.5;
      }
      if (b >= 116 && b < 120) {
        p.persist = 0.42 * smooth(116, 117.5, b) * (1 - smooth(119.6, 119.8, b));
        p.drift = [0, -1.6];
      }
      if (b >= 120 && b < 124) {
        const k = 1 - smooth(123.5, 124.1, b);
        p.persist = 0.34 * k;
        p.zoom = 1 + 0.004 * k;
        p.drift = [0.9 * Math.sin(b * 3), 0.3];
        p.mosh = 0.05 * k * smooth(120.4, 121, b);
        p.line = 0.55 * k;
        p.lineLum = 0.7;
      }
      if (b >= 124 && b < 128) {
        p.persist = 0.3 * (1 - smooth(127, 128, b));
        p.zoom = 1.012;
      }
      if (b >= 128 && b < 134) {
        p.line = 0.5 * smooth(128, 128.6, b);
        p.lineLum = 0.62;
        p.lineRamp = RAMP.WHITE;
      }
      if (b >= 143.9 && b < 150) {
        p.line = 1;
        p.lineRamp = RAMP.PHOSPHOR;
        p.lineLum = 1.2;
        p.bloom = 0.6;
      }
      return f;
    },
  };
}

/** Is a point beyond the portal seen through its hole? */
function seenThrough(p: Portal, at: V3, eye: V3): boolean {
  const n = p.a.basis.f;
  const v = sub(at, eye), o = sub(p.a.pos, eye);
  const q = (o[0] * n[0] + o[1] * n[1] + o[2] * n[2]) / (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]);
  return q > 0 && q < 1 && Math.hypot(...sub(mul(v, q), o)) < p.radius * 0.97;
}

/** The one light that throws shadows: a volley, the great plasma, or a big hit, whichever is brightest. */
function brightestShot(w: number): { pos: V3; lum: number; ramp: number; pure: number } | null {
  let best: { pos: V3; lum: number; ramp: number; pure: number } | null = null;
  const offer = (pos: V3, lum: number, ramp: number, pure: number): void => {
    if (lum > 40 && (!best || lum > best.lum)) best = { pos, lum, ramp, pure };
  };
  for (const v of VOLLEYS) {
    const s = (w - v.w) * BAR;
    if (s < 0 || s > 0.2) continue;
    const at = v.guns.map((g) => gunMuzzle(g, w));
    const p = v.quad ? between(between(at[0], at[1]), between(at[2], at[3])) : at[v.n % at.length];
    offer(add(p, [0, v.quad ? -4 : 0, -7]), (v.quad ? 46000 : 34000) * Math.exp(-s * 16), volleyRamp(v.bar), 0.85);
  }
  for (const x of balls) {
    const b = ballAt(x, w);
    if (b) offer(b.pos, (w < x.w ? 300 : 900) * b.r * b.r, RAMP.VEIN_A, 0.55);
    const s = (w - x.end) * BAR;
    if (s >= 0 && s < 1) offer(mul(x.to, x.end === 134 ? 1 : 0.86), 60000 * Math.exp(-s * 5), RAMP.SODIUM, 0.6);
  }
  for (const x of BLASTS) {
    const s = (w - x.bar) * BAR;
    if (s >= 0 && s < 0.8 && x.size > 1.25) offer(add(x.pos, [0, 2, -6]), 13000 * x.size * Math.exp(-s * 6), RAMP.SODIUM, 0.7);
  }
  return best;
}

/** Every shot lights the room: muzzles hard and short, bolts and plasma as they pass, hits where they land. */
function weaponLights(L: LightDef[], w: number, eye: V3): void {
  for (const v of VOLLEYS) {
    const s = (w - v.w) * BAR;
    if (s < 0 || s > 0.16) continue;
    const k = Math.exp(-s * 26);
    const at = v.guns.map((g) => gunMuzzle(g, w));
    for (const p of v.quad ? [mul(add(at[0], at[1]), 0.5), mul(add(at[2], at[3]), 0.5)] : at) L.push({ pos: add(p, [0, 0, -5]), range: 170, lum: (v.quad ? 420 : 300) * k, ramp: volleyRamp(v.bar) });
  }
  const near: { d: number; l: LightDef }[] = [];
  for (const x of bolts) {
    if (w <= x.w || w >= x.end) continue;
    boltAt(x, w, (_, h) => near.push({ d: Math.hypot(...sub(h, eye)), l: { pos: h, range: 26, lum: 9, ramp: x.ramp } }));
  }
  near.sort((a, b) => a.d - b.d);
  for (const n of near.slice(0, 8)) L.push(n.l);
  for (const x of balls) {
    const b = ballAt(x, w);
    if (b) L.push({ pos: b.pos, range: 130, lum: 6 * b.r * b.r, ramp: RAMP.VEIN_A });
  }
  for (const x of bursts) {
    if (w <= x.w || w > x.w + 2) continue;
    for (let k = 0; k < x.n; k += x.n > 10 ? 2 : 1) if (w < x.ends[k]) L.push({ pos: burstBall(x, k, w), range: 44, lum: 26 * burstRadius(x, k, w), ramp: x.ramps[k] });
  }
  const beam = beamAt(w);
  if (beam) L.push({ pos: add(beam.b, mul(beam.n, 4)), range: 90, lum: 420 * beam.k, ramp: RAMP.SODIUM });
  for (const x of impacts) {
    const s = (w - x.w) * BAR;
    if (s < 0 || s > 0.8 || L.length > 58) continue;
    const big = x.kind === 'plasma' ? 60 : x.kind === 'bolt' ? 1.5 : 9;
    const l = big * x.size * 5 * Math.exp(-s * (x.kind === 'plasma' ? 3.5 : 9));
    if (l > 0.6) L.push({ pos: add(x.pos, mul(x.n, 3)), range: 30 + big * 2, lum: l, ramp: x.ramp });
  }
}

/** Stains and the beam's line for the wall shader, and which panels each one touches. Fixed for the whole fight. */
function markBuffers(): { data: Float32Array<ArrayBuffer>; lists: Uint32Array<ArrayBuffer> } {
  const data = new Float32Array((BURN_AT + burn.length) * 4);
  const lists = new Uint32Array(CELLS * MARKS_PER_CELL);
  const order = stains.map((x, i) => ({ x, i })).sort((a, b) => b.x.r - a.x.r || b.x.w - a.x.w); // the large ones never miss out
  const used = new Uint8Array(CELLS);
  for (const { x, i } of order) {
    data.set([...x.pos, x.r, x.w, x.ramp, x.kind, 0], i * 8);
    const l = Math.hypot(...x.pos);
    for (const c of cells) {
      const d = Math.acos(clamp((x.pos[0] * c.dir[0] + x.pos[1] * c.dir[1] + x.pos[2] * c.dir[2]) / l, -1, 1)) * 97;
      if (d < x.r * 1.3 + 13 && used[c.id] < MARKS_PER_CELL) lists[c.id * MARKS_PER_CELL + used[c.id]++] = i + 1;
    }
  }
  burn.forEach((q, i) => data.set([...q.pos, q.w], (BURN_AT + i) * 4));
  return { data, lists };
}
