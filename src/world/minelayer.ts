import type { Gpu } from '../gpu/device.ts';
import { shader } from '../gpu/shader.ts';
import { IndexedRenderer } from '../engine/indexed.ts';
import { RAMP } from '../engine/ramps.ts';
import { Shared } from '../engine/shared.ts';
import { DEPTH_STATE, GBUFFER_TARGETS, VOLUME_TARGETS } from '../engine/types.ts';
import type { FrameState, Layer } from '../engine/types.ts';
import type { Basis, V3 } from '../engine/math.ts';
import { IDENT, xform } from '../engine/math.ts';
import { DOOR, FLAG } from './mine.ts';
import type { Mat, Mine } from './mine.ts';
import { FILESIZE_AT } from './filesize.ts';
import type { SignAtlasData } from './lettering.ts';

const SEG_FLOATS = 84;
const MAT_ORDER: Mat[] = [
  'rock_a', 'rock_b', 'rock_vein', 'steel', 'panel_a', 'panel_b', 'tech', 'light', 'grate', 'hazard',
  'pipes', 'cables', 'concrete', 'rust', 'tread', 'flesh_a', 'flesh_b', 'machine', 'floor',
];
/** Texture layer name, base ramp, second ramp, gloss. Entries 19-23: door, frame, iris blade, access door, beam. */
const MAT_TABLE: [string, number, number, number][] = [
  ['rock_a', RAMP.ROCK, RAMP.VEIN_A, 0.1], ['rock_b', RAMP.SLATE, RAMP.VEIN_B, 0.15], ['rock_vein', RAMP.ROCK, RAMP.VEIN_A, 0.25],
  ['riveted_steel', RAMP.STEEL, RAMP.RUST, 0.45], ['steel_panel_a', RAMP.SLATE, RAMP.RUST, 0.45], ['steel_panel_b', RAMP.STEEL, RAMP.RUST, 0.45],
  ['tech_panel', RAMP.STEEL, RAMP.PHOSPHOR, 0.4], ['light_strip', RAMP.STEEL, RAMP.SODIUM, 0.4], ['grate', RAMP.STEEL, RAMP.RUST, 0.4],
  ['hazard', RAMP.STEEL, RAMP.HAZARD, 0.35], ['pipe_wall', RAMP.SLATE, RAMP.RUST, 0.4], ['cable_wall', RAMP.STEEL, RAMP.TRIM, 0.3],
  ['concrete_worn', RAMP.ROCK, RAMP.RUST, 0.1], ['rust_plate', RAMP.RUST, RAMP.STEEL, 0.25], ['floor_tread', RAMP.STEEL, RAMP.RUST, 0.5],
  ['flesh_a', RAMP.FLESH, RAMP.VEIN_A, 0.8], ['flesh_b', RAMP.FLESH, RAMP.VEIN_C, 0.9], ['machine_side', RAMP.HAZARD, RAMP.STEEL, 0.4],
  ['rock_floor', RAMP.SLATE, RAMP.RUST, 0.2],
  ['door_skin', RAMP.STEEL, RAMP.HAZARD, 0.5], ['riveted_steel', RAMP.STEEL, RAMP.RUST, 0.45], ['iris_blade', RAMP.STEEL, RAMP.HAZARD, 0.6],
  ['door_access', RAMP.STEEL, RAMP.COLD, 0.5], ['beam', RAMP.STEEL, RAMP.RUST, 0.4],
];

/** Per-frame controls for the mine. The scenes fill this in. */
export interface MineFx {
  /** Up to 8 light pulses running along the veins and pipes. */
  pulses: { s: number; amp: number; ramp: number; width: number }[];
  breatheAt: number;
  breathe: number;
  infect: number;
  melt: number;
  liquid: number;
  wet: number;
  flow: number;
  dry: number;
  outside: number;
  hurt: number;
  exitAperture: number;
  veins: number;
  look: [number, number, number, number];
  gfx: number;
  /** Brightness of the color in the glass pipes. */
  pipeGlow: number;
  /** Escape: how far wall slabs break loose (1 = up to 0.85 m), and the fire behind them. */
  crumble: number;
  fire: number;
  /** 1 = the yard is flooded with white light. */
  white: number;
  // Scenes 1 to 3, see wgsl/mine_infect.wgsl.
  /** Texels stripped off each side of a seam, resting glow (0 = derive it from `veins`), share of the seams awake. */
  vein: [number, number, number];
  /** Pupil radius, iris radius, iris ramp, fleck ramp. */
  eye: [number, number, number, number];
  /** The breathing panel: half length in meters, center and half height across the wall 0..1. */
  panel: [number, number, number];
  /** Meters the melt has run, then rivers, marble and chrome 0..1. */
  ooze: [number, number, number, number];
  /** Drift of the marbling, extra wave height in meters, light in the access doors. */
  ooze2: [number, number, number];
  /** Title sign: share of its bulbs lit, which letters are lit (8 bits, first letter highest), extra glow. */
  boot: [number, number, number];
  /** Segment that contains the camera, and the transform from camera space into it. */
  startSeg: number;
  toSeg: { pos: V3; basis: Basis };
  /** Per segment: door opening 0..1, lamp level, flash. */
  door(seg: number): number;
  lamp(seg: number): number;
  flash(seg: number): number;
}
export const defaultFx = (): MineFx => ({
  pulses: [], breatheAt: 0, breathe: 0, infect: 0, melt: 0, liquid: 0, wet: 0.6, flow: 0, dry: 0, outside: 0,
  hurt: 0, exitAperture: 0, veins: 1, look: [0, 0, 0, 0], gfx: 0, white: 0, pipeGlow: 1, crumble: 0, fire: 0,
  vein: [0, 0, 0], eye: [0.62, 1.8, RAMP.ACID, RAMP.SODIUM], panel: [4, 0.37, 0.27], ooze: [0, 0, 0, 0], ooze2: [0, 0, 0],
  boot: [1, 255, 0],
  startSeg: 0, toSeg: { pos: [0, 0, 0], basis: IDENT }, door: () => 1, lamp: () => 1, flash: () => 0,
});


export class MineBuffers {
  readonly layout: GPUBindGroupLayout;
  readonly group: GPUBindGroup;
  private gpu: Gpu;
  private mine: Mine;
  private dyn: GPUBuffer;
  private uni: GPUBuffer;
  private dynData: Float32Array;
  /** Bulbs per row of the title sign. */
  private bulbs = 1;
  private u = new Float32Array(32 + 20 + 4 + 12 + 20 + 96 + 20);

  constructor(gpu: Gpu, mine: Mine, materialLayers: Record<string, number>, signs: SignAtlasData) {
    this.gpu = gpu;
    this.mine = mine;
    const d = gpu.device;
    const n = mine.segs.length;
    const data = new Float32Array(n * SEG_FLOATS);
    const ui = new Uint32Array(data.buffer);
    const si = new Int32Array(data.buffer);
    mine.segs.forEach((s, k) => {
      let o = k * SEG_FLOATS;
      const [a, b, c, e] = s.entry;
      data.set([...a, ...b, ...c, ...e], o);
      o += 8;
      const X = s.exit.map((q) => {
        const v = xform(s.exitBasis, [q[0], q[1], 0]);
        return [v[0] + s.exitPos[0], v[1] + s.exitPos[1], v[2] + s.exitPos[2]] as V3;
      });
      const v3 = (v: V3) => {
        data.set(v, o);
        o += 4;
      };
      v3(X[0]); si[o - 1] = s.next;
      v3(X[1]); si[o - 1] = s.prev;
      v3(X[2]); si[o - 1] = s.side;
      v3(X[3]); ui[o - 1] = s.flags;
      v3(s.exitBasis.r); data[o - 1] = s.s0;
      v3(s.exitBasis.u); data[o - 1] = s.len;
      v3(s.exitBasis.f); data[o - 1] = s.facet;
      v3(s.exitPos); data[o - 1] = s.seed;
      const p = s.prev >= 0 ? mine.segs[s.prev] : undefined;
      const fromExit = p && p.next === s.id;
      v3(s.parentBasis.r); ui[o - 1] = fromExit ? (p.access ? 5 : DOOR[p.door]) : 0;
      v3(s.parentBasis.u); ui[o - 1] = s.access ? 5 : DOOR[s.door];
      v3(s.parentBasis.f); ui[o - 1] = fromExit ? p.doorRamp : 0;
      v3(s.parentPos); ui[o - 1] = s.doorRamp;
      s.mats.forEach((m, i) => { ui[o + i] = MAT_ORDER.indexOf(m); });
      o += 4;
      data.set(s.hole, o);
      o += 4;
      for (let i = 0; i < 2; i++) {
        const l = s.lamps[i];
        if (l) data.set([...l.pos, l.lum], o);
        o += 4;
      }
      ui[o] = s.lamps[0]?.ramp ?? 0;
      ui[o + 1] = s.lamps[1]?.ramp ?? 0;
      ui[o + 2] = s.sideWall;
      ui[o + 3] = s.sign?.wall ?? 9;
      o += 4;
      const r = s.sign && signs.rects.get(s.sign.text);
      if (s.sign && r) {
        data.set([r.x, r.y, r.w, r.h], o);
        // One sign texel is one wall texel, 6.25 cm.
        const along = s.sign.wall === 4 ? s.sign.along : s.sign.along * s.len;
        const k = s.sign.scale ?? 1;
        data.set([along, s.sign.across, (r.w * 0.0625 * k) / 2, (r.h * 0.0625 * k) / 2], o + 4);
      }
    });
    const segBuf = d.createBuffer({ label: 'segs', size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(segBuf, 0, data);
    this.dynData = new Float32Array(n * 4);
    this.dyn = d.createBuffer({ label: 'seg-dyn', size: n * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.uni = d.createBuffer({ label: 'mine-u', size: this.u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const title = signs.rects.get('title');
    const letters = signs.letters.get('title') ?? [];
    if (title) {
      this.bulbs = title.w / 10;
      letters.slice(0, -1).forEach((l, i) => {
        this.u[184 + i] = (((l.x + l.w + letters[i + 1].x) / 2 - title.x) / title.w) * 2 - 1;
      });
    }
    const paint = signs.rects.get('filesize');
    if (paint) this.u.set([paint.x, paint.y, paint.w, paint.h, ...FILESIZE_AT, (paint.w * 0.0625) / 2, (paint.h * 0.0625) / 2], 196);
    MAT_TABLE.forEach(([name, a, b, g], i) => this.u.set([materialLayers[name] ?? 0, a, b, g], 88 + i * 4));
    const vis = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
    this.layout = d.createBindGroupLayout({
      label: 'mine',
      entries: [
        { binding: 0, visibility: vis, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: vis, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: vis, buffer: { type: 'uniform' } },
      ],
    });
    this.group = d.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: segBuf } },
        { binding: 1, resource: { buffer: this.dyn } },
        { binding: 2, resource: { buffer: this.uni } },
      ],
    });
  }

  update(fx: MineFx, shipS: number): void {
    const { u, dynData } = this;
    u.fill(0, 0, 32);
    for (let i = 0; i < Math.min(8, fx.pulses.length); i++) {
      const p = fx.pulses[i];
      u[i * 4] = p.s;
      u[i * 4 + 1] = p.amp;
      u[i * 4 + 2] = p.ramp;
      u[i * 4 + 3] = p.width;
    }
    u[32] = fx.breatheAt;
    u[33] = fx.breathe;
    u[34] = fx.infect;
    u[35] = fx.melt;
    u[36] = fx.liquid;
    u[37] = fx.wet;
    u[38] = fx.flow;
    u[39] = fx.dry;
    u[40] = fx.outside;
    u[41] = fx.hurt;
    u[42] = fx.exitAperture;
    u[43] = fx.veins;
    for (let i = 0; i < 4; i++) u[44 + i] = fx.look[i];
    u[48] = shipS;
    u[49] = fx.gfx;
    u[50] = fx.startSeg;
    u[51] = fx.white;
    const { r, u: up, f } = fx.toSeg.basis;
    u[53] = fx.pipeGlow;
    u[54] = fx.crumble;
    u[55] = fx.fire;
    // Rows of the rotation that takes camera space into the starting segment.
    u.set([r[0], up[0], f[0], fx.toSeg.pos[0], r[1], up[1], f[1], fx.toSeg.pos[1], r[2], up[2], f[2], fx.toSeg.pos[2]], 56);
    u.set(fx.vein, 68);
    u.set([fx.boot[0], fx.boot[1], this.bulbs, fx.boot[2]], 192);
    u.set(fx.eye, 72);
    u.set(fx.panel, 76);
    u.set(fx.ooze, 80);
    u.set(fx.ooze2, 84);
    this.gpu.queue.writeBuffer(this.uni, 0, u);
    const n = this.mine.segs.length;
    for (let i = 0; i < n; i++) {
      dynData[i * 4] = fx.door(i);
      dynData[i * 4 + 1] = fx.lamp(i);
      dynData[i * 4 + 2] = fx.flash(i);
    }
    this.gpu.queue.writeBuffer(this.dyn, 0, dynData);
  }
}

export class MineLayer implements Layer {
  fx: MineFx = defaultFx();
  shipS = 0;
  readonly buffers: MineBuffers;
  private geo: GPURenderPipeline;
  private fog: GPURenderPipeline;

  private constructor(buffers: MineBuffers, geo: GPURenderPipeline, fog: GPURenderPipeline) {
    this.buffers = buffers;
    this.geo = geo;
    this.fog = fog;
  }

  static async create(gpu: Gpu, buffers: MineBuffers): Promise<MineLayer> {
    const d = gpu.device;
    const [gm, fm] = await Promise.all([
      shader(gpu, 'mine', { MINE_GROUP: 1, WORLD_B: false }),
      shader(gpu, 'mine_fog', { MINE_GROUP: 2, WORLD_B: false }),
    ]);
    const [geo, fog] = await Promise.all([
      d.createRenderPipelineAsync({
        label: 'mine',
        layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), buffers.layout] }),
        vertex: { module: gm }, fragment: { module: gm, targets: GBUFFER_TARGETS }, depthStencil: DEPTH_STATE,
      }),
      d.createRenderPipelineAsync({
        label: 'mine-fog',
        layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), IndexedRenderer.gbufferLayout(gpu), buffers.layout] }),
        vertex: { module: fm }, fragment: { module: fm, targets: VOLUME_TARGETS },
      }),
    ]);
    return new MineLayer(buffers, geo, fog);
  }

  prepare(): void {
    this.buffers.update(this.fx, this.shipS);
  }
  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.geo);
    pass.setBindGroup(1, this.buffers.group);
    pass.draw(3);
  }
  volume(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.fog);
    pass.setBindGroup(2, this.buffers.group);
    pass.draw(3);
  }
}
export { FLAG };
