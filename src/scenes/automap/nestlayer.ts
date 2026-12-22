// Draws the ships inside ships, and the reactor chamber behind the last screen.
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { clamp, mix, smooth } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { Shared } from '../../engine/shared.ts';
import { DEPTH_FORMAT, DEPTH_STATE, GBUFFER_TARGETS } from '../../engine/types.ts';
import type { Layer } from '../../engine/types.ts';
import { VERTEX_LAYOUT } from '../../meshes/mesh.ts';
import type { MeshData } from '../../meshes/mesh.ts';
import { buildShip } from '../../meshes/ship.ts';
import { GLASS, NOWHERE, OPEN, UNIT, apply } from './nest.ts';
import type { Level, Mat } from './nest.ts';
import { chamber, cockpit, fullShip, plainShip, shipWires } from './wires.ts';

/** What each ship is made of. Every fall adds something. */
interface Look {
  ramp: number; // of its lines
  skin: number; // lit surfaces
  line: number;
  hidden: number; // lines behind the hull
  accent: boolean; // canopy, guns, exhausts and bands in their own colors
  detail: number; // the small edges of the full model
}
const LOOKS: readonly Look[] = [
  { ramp: RAMP.PHOSPHOR, skin: 0, line: 0.8, hidden: 0, accent: false, detail: 0 },
  { ramp: RAMP.COLD, skin: 0, line: 1.35, hidden: 0.2, accent: true, detail: 0 },
  { ramp: RAMP.VEIN_A, skin: 0.14, line: 1.4, hidden: 0, accent: true, detail: 0.9 },
  { ramp: RAMP.ACID, skin: 0.4, line: 0.8, hidden: 0, accent: true, detail: 1 },
  { ramp: RAMP.HAZARD, skin: 0.8, line: 0.55, hidden: 0, accent: true, detail: 0.8 },
  { ramp: RAMP.WHITE, skin: 1.15, line: 0.3, hidden: 0, accent: true, detail: 0.5 },
];
export const lookOf = (k: number): Look => LOOKS[Math.min(k, LOOKS.length - 1)];

const SLOT = 512;
const WORDS = SLOT / 4;
const MAX = 4;

interface Mesh { vb: GPUBuffer; n: number }

export class NestLayer implements Layer {
  private gpu: Gpu;
  private ub: GPUBuffer;
  private u = new Float32Array(MAX * WORDS);
  private group!: GPUBindGroup;
  private solid!: GPURenderPipeline;
  private inside!: GPURenderPipeline;
  private lines!: GPURenderPipeline;
  private hidden!: GPURenderPipeline;
  private plain: Mesh;
  private full: Mesh;
  private seat: Mesh;
  private room: Mesh;
  private wires: { count: number; buf: GPUBuffer };
  private shown: { room: boolean; k: number; hidden: boolean; ship: boolean; cockpit: boolean }[] = [];

  private constructor(gpu: Gpu) {
    this.gpu = gpu;
    const d = gpu.device;
    this.ub = d.createBuffer({ label: 'nest', size: MAX * SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const load = (label: string, m: MeshData): Mesh => {
      const vb = d.createBuffer({ label, size: Math.max(32, m.vertices.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      gpu.queue.writeBuffer(vb, 0, m.vertices);
      return { vb, n: m.count };
    };
    const model = fullShip(buildShip());
    const seat = cockpit();
    const w = shipWires(model, seat);
    this.plain = load('nest ship', plainShip());
    this.full = load('nest model', model);
    this.seat = load('nest cockpit', seat);
    this.room = load('nest chamber', chamber());
    const buf = d.createBuffer({ label: 'nest lines', size: w.data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(buf, 0, w.data as Float32Array<ArrayBuffer>);
    this.wires = { count: w.count, buf };
  }

  static async create(gpu: Gpu): Promise<NestLayer> {
    const self = new NestLayer(gpu);
    const d = gpu.device;
    const module = await shader(gpu, 'automap_nest');
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const layout = d.createBindGroupLayout({
      label: 'nest',
      entries: [
        { binding: 0, visibility: both, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: SLOT } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    self.group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: self.ub, size: SLOT } }, { binding: 1, resource: { buffer: self.wires.buf } }] });
    const pl = d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), layout] });
    const surface = (cullMode: GPUCullMode) => d.createRenderPipelineAsync({
      label: 'nest surfaces', layout: pl,
      vertex: { module, entryPoint: 'vsSolid', buffers: [VERTEX_LAYOUT] },
      fragment: { module, entryPoint: 'fsSolid', targets: GBUFFER_TARGETS },
      primitive: { cullMode, frontFace: 'cw' }, depthStencil: DEPTH_STATE,
    });
    const wire = (hidden: boolean) => d.createRenderPipelineAsync({
      label: 'nest lines', layout: pl,
      vertex: { module, entryPoint: 'vsLine' },
      fragment: { module, entryPoint: 'fsLine', targets: GBUFFER_TARGETS, constants: { HIDDEN: hidden ? 1 : 0 } },
      primitive: { topology: 'triangle-strip' },
      depthStencil: hidden ? { format: DEPTH_FORMAT, depthCompare: 'less', depthWriteEnabled: false } : DEPTH_STATE,
    });
    [self.solid, self.inside, self.lines, self.hidden] = await Promise.all([surface('back'), surface('none'), wire(false), wire(true)]);
    return self;
  }

  /** Say what the next frame shows. Call once per frame, then add(). */
  clear(): void {
    this.shown.length = 0;
  }

  private slot(m: Mat): { u: Float32Array; o: number } {
    const { u } = this;
    const o = this.shown.length * WORDS;
    u.set(m, o);
    u.set(OPEN, o + 12);
    u.set(OPEN, o + 32);
    u.set(NOWHERE, o + 52);
    return { u, o };
  }

  /** A ship. `power` lights its engines and lamps, `blink` is the state of the running lights. */
  addShip(l: Level, t: number, power: number, blink: number, gain = 1): void {
    if (this.shown.length >= MAX) return;
    const { u, o } = this.slot(l.m);
    l.through.forEach((w, i) => u.set(w, o + 12 + i * 20));
    if (l.own) u.set(l.own, o + 52);
    const look = lookOf(l.k);
    const r = l.reach;
    const near = clamp(1 - (r - 30) / 90); // tiny ships are a few bright lines
    // The hull gives way to the cockpit as we come through the canopy.
    const ship = smooth(0.7, 3, r);
    const seat = l.k === 0 ? 1 - smooth(1.3, 2.6, r) : 1 - smooth(1.6, 3.6, r);
    u.set([look.skin, look.line * gain * mix(0.7, 1, near), look.hidden, look.accent ? 1 : 0], o + 72);
    u.set([ship, seat, look.detail * smooth(22, 7, r), power], o + 76);
    const per = UNIT / r;
    u.set([look.ramp, (r - 2.6) * per, (r + 5.2) * per, 0], o + 80);
    u.set([l.k === 0 ? 0 : 1, blink, t, 1.35], o + 84);
    u.set([...apply(l.m, GLASS.center), per], o + 88);
    this.shown.push({ room: false, k: l.k, hidden: look.hidden > 0, ship: ship > 0, cockpit: seat > 0 });
  }

  /** The reactor chamber, seen through the last screen or, with `open` counting up, as a cover for the real one. */
  addChamber(m: Mat, through: readonly Float32Array[], open: number): void {
    if (this.shown.length >= MAX) return;
    const { u, o } = this.slot(m);
    through.forEach((w, i) => u.set(w, o + 12 + i * 20));
    u.set([0, 0, 0, 0, 1, 1, 0, 0, RAMP.PHOSPHOR, 0, 1, open, 0, 0, 0, 1, 0, 0, 0, Math.hypot(m[0], m[1], m[2])], o + 72);
    this.shown.push({ room: true, k: -1, hidden: false, ship: false, cockpit: false });
  }

  prepare(): void {
    if (this.shown.length) this.gpu.queue.writeBuffer(this.ub, 0, this.u, 0, this.shown.length * WORDS);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.shown.forEach((s, i) => {
      pass.setBindGroup(1, this.group, [i * SLOT]);
      const mesh = (m: Mesh, what: number) => {
        pass.setVertexBuffer(0, m.vb);
        pass.draw(m.n, 1, 0, what);
      };
      if (s.room) {
        pass.setPipeline(this.inside);
        mesh(this.room, 2);
        return;
      }
      pass.setPipeline(this.solid);
      if (s.ship) mesh(s.k >= 2 ? this.full : this.plain, 0);
      if (s.cockpit) mesh(this.seat, 1);
      if (s.hidden) {
        pass.setPipeline(this.hidden);
        pass.draw(4, this.wires.count);
      }
      pass.setPipeline(this.lines);
      pass.draw(4, this.wires.count);
    });
  }
}
