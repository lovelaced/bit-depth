// The indexed-color renderer: G-buffer, fog, bloom, quantize, feedback, lookup.
import type { Gpu } from '../gpu/device.ts';
import { shader } from '../gpu/shader.ts';
import { xformInv } from './math.ts';
import type { Basis, V3 } from './math.ts';
import { paletteToSrgb } from './palettes.ts';
import { NEAR, Shared } from './shared.ts';
import { DEPTH_FORMAT } from './types.ts';
import type { FrameState, Layer } from './types.ts';

export interface InternalSize {
  w: number;
  h: number;
  scale: number;
}
export const internalSize = (outW: number, outH: number): InternalSize => {
  const scale = Math.max(1, Math.round(outH / 540));
  return { w: Math.ceil(outW / scale), h: Math.ceil(outH / scale), scale };
};

export interface GlassPlane {
  center: V3; // in the same space as the camera
  basis: Basis; // r, u span the glass
  halfW: number;
  halfH: number;
  /** Draw the exit scene over the whole glass even where the cockpit mesh did not flag it. */
  ignoreMask: boolean;
}
export type OutputMode = 'indexed' | 'raw-index' | 'exit' | 'exit-in-glass';

const BLOOM_LEVELS = 5;
const POST_FLOATS = 28 + 64;

/** Raw view of a packed index: high four bits in red, low four in green and blue. */
const HALVES = Float32Array.from({ length: 1024 }, (_, i) => [(i >> 6) / 15, ((i >> 2) & 15) / 15, ((i >> 2) & 15) / 15, 1][i & 3]);

export class IndexedRenderer {
  readonly size: InternalSize;
  readonly index: GPUTexture; // rg8uint: palette index, flags. After feedback.
  readonly depthView: GPUTextureView;
  /** Group 1 for volume passes: lum, idx, normal textures of the geometry pass. */
  readonly gbufferGroup: GPUBindGroup;
  static gbufferLayout(gpu: Gpu): GPUBindGroupLayout {
    const g = gpu as Gpu & { gbufLayout?: GPUBindGroupLayout };
    return (g.gbufLayout ??= gpu.device.createBindGroupLayout({
      label: 'gbuffer-read',
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'uint' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      ],
    }));
  }

  private gpu: Gpu;
  private shared: Shared;
  private lum: [GPUTextureView, GPUTextureView];
  private idx: [GPUTextureView, GPUTextureView];
  private nrm: GPUTextureView;
  private lumB: GPUTextureView;
  private idxB: GPUTextureView;
  private quantized: GPUTexture;
  private hist: [GPUTexture, GPUTexture];
  private bloomViews: GPUTextureView[] = [];
  private postBuf: GPUBuffer;
  private post = new Float32Array(POST_FLOATS);
  private palBuf: GPUBuffer;
  private pal = new Float32Array(2048);
  private lookBuf: GPUBuffer;
  private look = new Float32Array(24);
  private pipes!: Record<'extract' | 'down' | 'up' | 'quant' | 'feedback', GPURenderPipeline>;
  private lookupPipes = new Map<GPUTextureFormat, GPURenderPipeline>();
  private groups!: {
    extract: [GPUBindGroup, GPUBindGroup];
    quant: [GPUBindGroup, GPUBindGroup];
    down: GPUBindGroup[];
    up: GPUBindGroup[];
    feedback: [GPUBindGroup, GPUBindGroup];
    lookup: GPUBindGroup;
  };
  private lastTick = -1;
  private flip = 0;
  private ts?: { set: GPUQuerySet; resolve: GPUBuffer; read: GPUBuffer; busy: boolean };
  gpuMs = 0;

  private constructor(gpu: Gpu, shared: Shared, size: InternalSize, exitView: GPUTextureView) {
    this.gpu = gpu;
    this.shared = shared;
    this.size = size;
    const d = gpu.device;
    const { w, h } = size;
    const RT = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const tex = (label: string, format: GPUTextureFormat, usage = RT, tw = w, th = h) =>
      d.createTexture({ label, size: [tw, th], format, usage });
    const view = (label: string, format: GPUTextureFormat) => tex(label, format).createView();
    this.lum = [view('lum0', 'rgba16float'), view('lum1', 'rgba16float')];
    this.idx = [view('idx0', 'rgba8uint'), view('idx1', 'rgba8uint')];
    this.nrm = view('nrm', 'rgba8unorm');
    this.lumB = view('lumB', 'rgba16float');
    this.idxB = view('idxB', 'rgba8uint');
    this.depthView = tex('depth', DEPTH_FORMAT).createView();
    this.quantized = tex('quantized', 'rg8uint', RT | GPUTextureUsage.COPY_SRC);
    this.hist = [tex('hist0', 'rg8uint', RT | GPUTextureUsage.COPY_SRC), tex('hist1', 'rg8uint', RT | GPUTextureUsage.COPY_SRC)];
    this.index = tex('index', 'rg8uint', RT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST);
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloomViews.push(tex(`bloom${i}`, 'rgba16float', RT, Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))).createView());
    }
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.postBuf = d.createBuffer({ label: 'post', size: POST_FLOATS * 4, usage: U });
    this.palBuf = d.createBuffer({ label: 'palette', size: 8192, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.lookBuf = d.createBuffer({ label: 'look', size: 96, usage: U });
    this.gbufferGroup = d.createBindGroup({
      layout: IndexedRenderer.gbufferLayout(gpu),
      entries: [
        { binding: 0, resource: this.lum[0] },
        { binding: 1, resource: this.idx[0] },
        { binding: 2, resource: this.nrm },
      ],
    });
    this.exitView = exitView;
    if (gpu.timestamps) {
      this.ts = {
        set: d.createQuerySet({ type: 'timestamp', count: 2 }),
        resolve: d.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
        read: d.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
        busy: false,
      };
    }
  }
  private exitView: GPUTextureView;

  static async create(
    gpu: Gpu, shared: Shared, size: InternalSize, exitView: GPUTextureView, outFormats: GPUTextureFormat[],
  ): Promise<IndexedRenderer> {
    const self = new IndexedRenderer(gpu, shared, size, exitView);
    const d = gpu.device;
    const post = await shader(gpu, 'post');
    const look = await shader(gpu, 'lookup');
    const linear = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const FR = GPUShaderStage.FRAGMENT;
    const kinds: Record<number, GPUBindGroupLayoutEntry> = {
      0: { binding: 0, visibility: FR, buffer: { type: 'uniform' } },
      1: { binding: 1, visibility: FR, texture: { sampleType: 'unfilterable-float' } },
      2: { binding: 2, visibility: FR, texture: { sampleType: 'uint' } },
      3: { binding: 3, visibility: FR, texture: { sampleType: 'unfilterable-float' } },
      4: { binding: 4, visibility: FR, texture: { sampleType: 'float' } },
      5: { binding: 5, visibility: FR, sampler: { type: 'filtering' } },
      6: { binding: 6, visibility: FR, texture: { sampleType: 'uint' } },
      7: { binding: 7, visibility: FR, texture: { sampleType: 'uint' } },
      8: { binding: 8, visibility: FR, texture: { sampleType: 'unfilterable-float' } },
    };
    const lay = (ids: number[]) => d.createBindGroupLayout({ entries: ids.map((i) => kinds[i]) });
    const res: Record<number, GPUBindingResource> = {
      0: { buffer: self.postBuf }, 3: self.nrm, 5: linear, 8: self.lumB,
    };
    const grp = (l: GPUBindGroupLayout, ids: number[], over: Record<number, GPUBindingResource> = {}) =>
      d.createBindGroup({ layout: l, entries: ids.map((i) => ({ binding: i, resource: over[i] ?? res[i] })) });
    const pipe = (label: string, entry: string, l: GPUBindGroupLayout, targets: GPUColorTargetState[]) =>
      d.createRenderPipelineAsync({
        label,
        layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), l] }),
        vertex: { module: post, entryPoint: 'fullscreen' },
        fragment: { module: post, entryPoint: entry, targets },
      });
    const lExtract = lay([0, 1, 2]);
    const lBloom = lay([4, 5]);
    const lQuant = lay([0, 1, 2, 3, 4, 5, 8]);
    const lFeed = lay([0, 6, 7]);
    const addBlend: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
    const [extract, down, up, quant, feedback] = await Promise.all([
      pipe('bloom-extract', 'bloomExtract', lExtract, [{ format: 'rgba16float' }]),
      pipe('bloom-down', 'bloomDown', lBloom, [{ format: 'rgba16float' }]),
      pipe('bloom-up', 'bloomUp', lBloom, [{ format: 'rgba16float', blend: addBlend }]),
      pipe('quantize', 'quantize', lQuant, [{ format: 'rg8uint' }]),
      pipe('feedback', 'feedback', lFeed, [{ format: 'rg8uint' }]),
    ]);
    self.pipes = { extract, down, up, quant, feedback };
    const lLook = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: FR, buffer: { type: 'uniform' } },
        { binding: 1, visibility: FR, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: FR, texture: { sampleType: 'uint' } },
        { binding: 3, visibility: FR, texture: { sampleType: 'float' } },
        { binding: 4, visibility: FR, sampler: { type: 'filtering' } },
      ],
    });
    for (const format of new Set(outFormats)) {
      self.lookupPipes.set(format, await d.createRenderPipelineAsync({
        label: `lookup-${format}`,
        layout: d.createPipelineLayout({ bindGroupLayouts: [lLook] }),
        vertex: { module: look, entryPoint: 'vs' },
        fragment: { module: look, entryPoint: 'fs', targets: [{ format }] },
      }));
    }
    const qv = self.quantized.createView();
    const pick = (k: number) => ({ 1: self.lum[k], 2: self.idx[k] });
    self.groups = {
      extract: [grp(lExtract, [0, 1, 2], pick(0)), grp(lExtract, [0, 1, 2], pick(1))],
      quant: [
        grp(lQuant, [0, 1, 2, 3, 4, 5, 8], { ...pick(0), 4: self.bloomViews[0] }),
        grp(lQuant, [0, 1, 2, 3, 4, 5, 8], { ...pick(1), 4: self.bloomViews[0] }),
      ],
      down: self.bloomViews.map((v) => grp(lBloom, [4, 5], { 4: v })),
      up: self.bloomViews.map((v) => grp(lBloom, [4, 5], { 4: v })),
      feedback: [
        grp(lFeed, [0, 6, 7], { 6: qv, 7: self.hist[0].createView() }),
        grp(lFeed, [0, 6, 7], { 6: qv, 7: self.hist[1].createView() }),
      ],
      lookup: d.createBindGroup({
        layout: lLook,
        entries: [
          { binding: 0, resource: { buffer: self.lookBuf } },
          { binding: 1, resource: { buffer: self.palBuf } },
          { binding: 2, resource: self.index.createView() },
          { binding: 3, resource: exitView },
          { binding: 4, resource: linear },
        ],
      }),
    };
    return self;
  }

  /** Forget feedback history, for example after a seek. */
  resetHistory(): void {
    this.lastTick = -1;
  }

  private writePost(f: FrameState, fresh: boolean): void {
    const p = this.post;
    const s = f.post;
    p.set([
      s.exposure, s.gamma, s.bloom, s.bloomThreshold, s.shades, s.dither, s.line, s.lineRamp,
      s.lineLum, s.lineOnly, s.duotone, s.pack, s.persist, s.zoom, s.twist, s.mosh,
      s.drift[0], s.drift[1], s.melt, s.altAll,
      s.waveCenter[0], s.waveCenter[1], s.waveCenter[2], s.waveRadius,
      s.waveWidth, fresh ? 1 : 0, s.streak, s.flood,
    ]);
    for (let r = 0; r < 16; r++) {
      p[28 + r * 4] = f.palette.a[(r * 16 + 9) * 3 + 1];
      p[28 + r * 4 + 1] = f.palette.a[(r * 16 + 9) * 3 + 2];
    }
    this.gpu.queue.writeBuffer(this.postBuf, 0, p);
    paletteToSrgb(f.palette.a, this.pal, 0);
    paletteToSrgb(f.palette.b, this.pal, 1024);
    this.gpu.queue.writeBuffer(this.palBuf, 0, this.pal);
  }

  /**
   * Render the indexed picture for one moment. Afterwards `index` holds the final palette indices.
   * `worldB` layers draw the second world during the two-worlds scene.
   */
  render(enc: GPUCommandEncoder, f: FrameState, layers: readonly Layer[], worldB: readonly Layer[] | null): void {
    const { size, groups, pipes } = this;
    const fb = f.post.persist > 0 || f.post.mosh > 0 || f.post.melt > 0;
    const fresh = this.lastTick < 0 || f.tick < this.lastTick || f.tick - this.lastTick > 8;
    this.shared.update(f, size.w, size.h);
    this.writePost(f, fresh);
    for (const l of layers) l.prepare?.(enc, f);
    if (worldB) for (const l of worldB) if (!layers.includes(l)) l.prepare?.(enc, f);

    const geometry = (lum: GPUTextureView, idx: GPUTextureView, ls: readonly Layer[], timed: boolean) => {
      const pass = enc.beginRenderPass({
        label: 'geometry',
        colorAttachments: [
          { view: lum, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 10000] },
          { view: idx, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 1, 0] },
          { view: this.nrm, loadOp: 'clear', storeOp: 'store', clearValue: [0.5, 0.5, 0, 0] },
        ],
        depthStencilAttachment: { view: this.depthView, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0 },
        ...(timed && this.ts && !this.ts.busy
          ? { timestampWrites: { querySet: this.ts.set, beginningOfPassWriteIndex: 0 } } : {}),
      });
      pass.setBindGroup(0, this.shared.group);
      for (const l of ls) l.draw?.(pass, f);
      pass.end();
    };
    if (worldB) geometry(this.lumB, this.idxB, worldB, true);
    geometry(this.lum[0], this.idx[0], layers, !worldB);

    const vol = layers.find((l) => l.volume);
    let k: 0 | 1 = 0;
    if (vol) {
      const pass = enc.beginRenderPass({
        label: 'volume',
        colorAttachments: [
          { view: this.lum[1], loadOp: 'clear', storeOp: 'store' },
          { view: this.idx[1], loadOp: 'clear', storeOp: 'store' },
        ],
      });
      pass.setBindGroup(0, this.shared.group);
      pass.setBindGroup(1, this.gbufferGroup);
      vol.volume!(pass, f);
      pass.end();
      k = 1;
    }

    const full = (
      label: string, pipe: GPURenderPipeline, group: GPUBindGroup, view: GPUTextureView, load: GPULoadOp = 'clear', timed = false,
    ) => {
      const pass = enc.beginRenderPass({
        label,
        colorAttachments: [{ view, loadOp: load, storeOp: 'store' }],
        ...(timed && this.ts && !this.ts.busy ? { timestampWrites: { querySet: this.ts.set, endOfPassWriteIndex: 1 } } : {}),
      });
      pass.setPipeline(pipe);
      pass.setBindGroup(0, this.shared.group);
      pass.setBindGroup(1, group);
      pass.draw(3);
      pass.end();
    };
    full('bloom-extract', pipes.extract, groups.extract[k], this.bloomViews[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) full('bloom-down', pipes.down, groups.down[i - 1], this.bloomViews[i]);
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) full('bloom-up', pipes.up, groups.up[i], this.bloomViews[i - 1], 'load');
    full('quantize', pipes.quant, groups.quant[k], this.quantized.createView(), 'clear', true);

    const copy = (src: GPUTexture) => enc.copyTextureToTexture({ texture: src }, { texture: this.index }, [size.w, size.h]);
    if (fb) {
      // One step per 60 Hz tick. Between ticks (120 Hz displays) the last step is shown again.
      if (fresh || f.tick !== this.lastTick) {
        full('feedback', pipes.feedback, groups.feedback[this.flip as 0 | 1], this.hist[1 - this.flip].createView());
        this.flip = 1 - this.flip;
        this.lastTick = f.tick;
      }
      copy(this.hist[this.flip]);
    } else {
      this.lastTick = -1;
      copy(this.quantized);
    }
    if (this.ts && !this.ts.busy) {
      enc.resolveQuerySet(this.ts.set, 0, 2, this.ts.resolve, 0);
      enc.copyBufferToBuffer(this.ts.resolve, 0, this.ts.read, 0, 16);
    }
  }

  /** Read GPU time for the last frame. Call after submit; updates gpuMs a few frames later. */
  pollTiming(): void {
    const ts = this.ts;
    if (!ts || ts.busy) return;
    ts.busy = true;
    void ts.read.mapAsync(GPUMapMode.READ).then(() => {
      const [a, b] = new BigUint64Array(ts.read.getMappedRange());
      const ms = Number(b - a) / 1e6;
      if (ms > 0 && ms < 1000) this.gpuMs = ms;
      ts.read.unmap();
      ts.busy = false;
    }).catch(() => { ts.busy = false; });
  }

  /** Colors. `mode` chooses between the indexed picture, the raw buffer and the exit scene. */
  lookup(
    enc: GPUCommandEncoder, out: GPUTextureView, format: GPUTextureFormat, outW: number, outH: number,
    mode: OutputMode, f: FrameState, glass?: GlassPlane,
  ): void {
    const L = this.look;
    L.fill(0);
    L[0] = outW;
    L[1] = outH;
    L[2] = this.size.scale;
    L[3] = mode === 'indexed' ? 0 : mode === 'raw-index' ? 1 : mode === 'exit' ? 2 : 3;
    if (glass) {
      const p = f.cam.pos;
      const c = xformInv(f.cam.basis, [glass.center[0] - p[0], glass.center[1] - p[1], glass.center[2] - p[2]]);
      const r = xformInv(f.cam.basis, glass.basis.r);
      const u = xformInv(f.cam.basis, glass.basis.u);
      L.set([c[0], c[1], c[2], glass.ignoreMask ? 1 : 0], 8);
      L.set([r[0] / glass.halfW, r[1] / glass.halfW, r[2] / glass.halfW, 0], 12);
      L.set([u[0] / glass.halfH, u[1] / glass.halfH, u[2] / glass.halfH, 0], 16);
    }
    const tanX = Math.tan(f.cam.fovX / 2);
    L[20] = tanX;
    L[21] = (tanX * outH) / outW;
    if (mode === 'raw-index' && f.post.pack > 0) { // two pictures in one byte: show its halves as two colors
      L[3] = 0;
      this.gpu.queue.writeBuffer(this.palBuf, 0, HALVES);
    }
    this.gpu.queue.writeBuffer(this.lookBuf, 0, L);
    const pass = enc.beginRenderPass({ label: 'lookup', colorAttachments: [{ view: out, loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(this.lookupPipes.get(format)!);
    pass.setBindGroup(0, this.groups.lookup);
    pass.draw(3);
    pass.end();
  }
}
export { NEAR };
