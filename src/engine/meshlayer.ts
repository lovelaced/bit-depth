import type { Gpu } from '../gpu/device.ts';
import { shader } from '../gpu/shader.ts';
import { VERTEX_LAYOUT } from '../meshes/mesh.ts';
import type { MeshData, V3 } from '../meshes/mesh.ts';
import type { Basis } from './math.ts';
import { IDENT } from './math.ts';
import { Shared } from './shared.ts';
import { DEPTH_STATE, GBUFFER_TARGETS } from './types.ts';
import type { FrameState, Layer } from './types.ts';

/** G-buffer flags, matching wgsl/gbuffer.wgsl. */
export const GFLAG = {
  NOFOG: 1, ANCHOR: 2, NOBLOOM: 4, NOEDGE: 8, GLASS: 16, COCKPIT: 32, ALT: 64,
} as const;

export interface MeshInstance {
  pos: V3;
  basis?: Basis;
  scale?: number | V3;
  /** Replace every ramp in the mesh. */
  ramp?: number;
  /** Multiplies the emission baked into the mesh. Default 1. */
  emit?: number;
  /** Added brightness, for hits. */
  flash?: number;
  /** 0..1, see DMG in meshes/build.ts. */
  damage?: number;
  /** Texture variation. */
  seed?: number;
  flags?: number;
  /** Object id, so edge detection separates instances. */
  id?: number;
}

const STRIDE = 80;
const WORDS = STRIDE / 4;

interface Entry {
  name: string;
  data: MeshData;
  max: number;
  base: number; // first slot in the instance buffer
  count: number;
  dirty: boolean;
  buffer?: GPUBuffer;
}

/** Draws instanced meshes into the G-buffer. All GPU objects are made in build(). */
export class MeshLayer implements Layer {
  private gpu: Gpu;
  private entries = new Map<string, Entry>();
  private list: Entry[] = [];
  private f = new Float32Array(0);
  private u = new Uint32Array(0);
  private slots = 0;
  private storage?: GPUBuffer;
  private group?: GPUBindGroup;
  private pipe?: GPURenderPipeline;
  /** Skip drawing without touching the instances. */
  visible = true;

  constructor(gpu: Gpu) {
    this.gpu = gpu;
  }

  add(name: string, data: MeshData, max = 16): this {
    const e: Entry = { name, data, max, base: this.slots, count: 0, dirty: false };
    this.slots += max;
    this.entries.set(name, e);
    this.list.push(e);
    return this;
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  async build(): Promise<this> {
    const d = this.gpu.device;
    for (const e of this.list) {
      e.buffer = d.createBuffer({
        label: `mesh ${e.name}`, size: Math.max(32, e.data.vertices.byteLength),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.gpu.queue.writeBuffer(e.buffer, 0, e.data.vertices);
    }
    const bytes = Math.max(1, this.slots) * STRIDE;
    this.f = new Float32Array(bytes / 4);
    this.u = new Uint32Array(this.f.buffer);
    this.storage = d.createBuffer({ label: 'mesh instances', size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const layout = d.createBindGroupLayout({
      label: 'mesh instances',
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }],
    });
    this.group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: this.storage } }] });
    const module = await shader(this.gpu, 'mesh');
    this.pipe = await d.createRenderPipelineAsync({
      label: 'mesh',
      layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(this.gpu), layout] }),
      vertex: { module, entryPoint: 'vs', buffers: [VERTEX_LAYOUT] },
      fragment: { module, entryPoint: 'fs', targets: GBUFFER_TARGETS },
      depthStencil: DEPTH_STATE,
      primitive: { cullMode: 'back', frontFace: 'cw' },
    });
    return this;
  }

  /** Vertex buffer and count of a registered mesh, for other renderers. */
  mesh(name: string): { buffer: GPUBuffer; count: number } {
    const e = this.entries.get(name)!;
    return { buffer: e.buffer!, count: e.data.count };
  }

  /** Hide everything. Call once per frame before set() if the cast changes. */
  clear(): void {
    for (const e of this.list) e.count = 0;
  }

  /** Replace the instances of one mesh. Extra instances beyond its maximum are dropped. */
  set(name: string, instances: readonly MeshInstance[]): void {
    const e = this.entries.get(name);
    if (!e) throw new Error(`Unknown mesh: ${name}`);
    e.count = Math.min(e.max, instances.length);
    for (let i = 0; i < e.count; i++) this.write(e, i, instances[i]);
    e.dirty = true;
  }

  /** Append one instance without building an array. Pair with clear(). */
  push(name: string, inst: MeshInstance): void {
    const e = this.entries.get(name);
    if (!e) throw new Error(`Unknown mesh: ${name}`);
    if (e.count >= e.max) return;
    this.write(e, e.count++, inst);
    e.dirty = true;
  }

  private write(e: Entry, i: number, s: MeshInstance): void {
    const o = (e.base + i) * WORDS;
    const { f, u } = this;
    const b = s.basis ?? IDENT;
    const k = s.scale ?? 1;
    const sx = typeof k === 'number' ? k : k[0];
    const sy = typeof k === 'number' ? k : k[1];
    const sz = typeof k === 'number' ? k : k[2];
    for (let r = 0; r < 3; r++) {
      f[o + r * 4] = b.r[r] * sx;
      f[o + r * 4 + 1] = b.u[r] * sy;
      f[o + r * 4 + 2] = b.f[r] * sz;
      f[o + r * 4 + 3] = s.pos[r];
    }
    f[o + 12] = s.emit ?? 1;
    f[o + 13] = s.flash ?? 0;
    f[o + 14] = s.damage ?? 0;
    f[o + 15] = s.seed ?? 0;
    u[o + 16] = s.flags ?? 0;
    u[o + 17] = s.ramp ?? 255;
    u[o + 18] = s.id ?? e.base + i;
    u[o + 19] = 0;
  }

  prepare(): void {
    for (const e of this.list) {
      if (e.dirty && e.count) {
        this.gpu.queue.writeBuffer(this.storage!, e.base * STRIDE, this.f, e.base * WORDS, e.count * WORDS);
      }
      e.dirty = false;
    }
  }

  draw(pass: GPURenderPassEncoder, _f: FrameState): void {
    if (!this.visible) return;
    let bound = false;
    for (const e of this.list) {
      if (!e.count) continue;
      if (!bound) {
        pass.setPipeline(this.pipe!);
        pass.setBindGroup(1, this.group!);
        bound = true;
      }
      pass.setVertexBuffer(0, e.buffer!);
      pass.draw(e.data.count, e.count, 0, e.base);
    }
  }
}
