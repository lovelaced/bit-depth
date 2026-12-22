// Scene 8. The only part of the demo with real color: linear HDR at the output's own resolution.
import { dot, smooth } from '../../engine/math.ts';
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { score } from '../../score/index.ts';
import { exitCam, SUN, SUN_SEEN } from './camera.ts';
import { LocalScene } from './local.ts';

const HDR: GPUTextureFormat = 'rgba16float';
const UNIFORM_FLOATS = 112;
const BLOOMS = 7;
type Entry = GPUBindGroupLayoutEntry;

export class ExitScene {
  readonly view: GPUTextureView;
  readonly texture: GPUTexture;
  /** Set by the lab to look at a baked map instead of the scene: name, zoom, u, v. */
  debug: { map: string; zoom: number; u: number; v: number } | null = null;
  readonly gpu: Gpu;
  readonly w: number;
  readonly h: number;
  private cw: number;
  private ch: number;
  private u = new Float32Array(UNIFORM_FLOATS);
  private ub: GPUBuffer;
  private maps: Record<string, GPUTexture> = {};
  private group0!: GPUBindGroup;
  private pipes!: Record<string, GPURenderPipeline>;
  private groups!: Record<string, GPUBindGroup>;
  private hdr: GPUTextureView;
  private graded: GPUTextureView; // display values before edge smoothing
  private local!: LocalScene;
  private cloud: [GPUTextureView, GPUTextureView];
  private bloom: GPUTextureView[] = [];
  private ts?: { set: GPUQuerySet; resolve: GPUBuffer; read: GPUBuffer; busy: boolean };
  /** GPU milliseconds: ship and lettering, clouds, planet, bloom and film. Passes overlap; `total` is wall time. */
  timings: number[] = [];
  total = 0;

  private constructor(gpu: Gpu, w: number, h: number) {
    this.gpu = gpu;
    this.w = w;
    this.h = h;
    const d = gpu.device;
    // Clouds are soft: 1080p is enough for any output. Everything else is native.
    const s = Math.max(1, h / 1080);
    this.cw = Math.round(w / s);
    this.ch = Math.round(h / s);
    const RT = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const tex = (label: string, format: GPUTextureFormat, tw: number, th: number, usage = RT) =>
      d.createTexture({ label, size: [tw, th], format, usage });
    this.texture = tex('exit-out', 'rgba8unorm', w, h, RT | GPUTextureUsage.COPY_SRC);
    this.view = this.texture.createView();
    this.hdr = tex('exit-hdr', HDR, w, h).createView();
    this.graded = tex('exit-graded', HDR, w, h).createView();
    this.cloud = [tex('exit-cloud', HDR, this.cw, this.ch).createView(), tex('exit-cloud-d', 'r32float', this.cw, this.ch).createView()];
    for (let i = 0; i < BLOOMS; i++) {
      this.bloom.push(tex(`exit-bloom${i}`, HDR, Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))).createView());
    }
    this.ub = d.createBuffer({ label: 'exit', size: UNIFORM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    if (gpu.timestamps) {
      this.ts = {
        set: d.createQuerySet({ type: 'timestamp', count: 8 }),
        resolve: d.createBuffer({ size: 64, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
        read: d.createBuffer({ size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
        busy: false,
      };
    }
  }

  static async create(gpu: Gpu, w: number, h: number): Promise<ExitScene> {
    const s = new ExitScene(gpu, w, h);
    await s.bake();
    s.local = await LocalScene.create(gpu, s.layout0, w, h);
    await s.build();
    s.render0();
    return s;
  }

  /** Everything about the planet that does not change is computed once, here. */
  private async bake(): Promise<void> {
    const d = this.gpu.device;
    const BIND = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC;
    const T = (name: string, format: GPUTextureFormat, size: number[], o: Partial<GPUTextureDescriptor> = {}) =>
      (this.maps[name] = d.createTexture({ label: `exit-${name}`, format, size, usage: BIND, ...o }));
    const V3D = { dimension: '3d' as const, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING };
    const mips = (n: number) => Math.floor(Math.log2(n)) - 1;
    const MAP = 4096;
    const maps = this.maps;
    T('trans', HDR, [256, 64]);
    T('ms', HDR, [32, 32]);
    T('sky', HDR, [64, 16]);
    T('shape', 'rgba8unorm', [128, 128, 128], V3D);
    T('detail', 'rgba8unorm', [64, 64, 64], V3D);
    T('weather', 'rgba8unorm', [MAP, MAP], { mipLevelCount: mips(MAP) });
    T('surf', 'rgba8unorm', [MAP, MAP], { mipLevelCount: mips(MAP) });
    T('norm', 'rgba8unorm', [MAP, MAP], { mipLevelCount: mips(MAP) });
    T('od', 'rgba8unorm', [2048, 2048, 2], { usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
    T('lit', HDR, [512, 512], { mipLevelCount: mips(512) });
    const clampS = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    const rep = d.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat',
    });
    const sunB = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.gpu.queue.writeBuffer(sunB, 0, new Float32Array([...SUN, 0]));
    const [noise, luts, bake, mip] = await Promise.all(['exit_noise', 'exit_luts', 'exit_bake', 'exit_mip'].map((n) => shader(this.gpu, n)));
    const v = (n: string, o: GPUTextureViewDescriptor = {}) => maps[n].createView(o);
    const one = (n: string) => v(n, { mipLevelCount: 1 });
    const run = async (module: GPUShaderModule, entryPoint: string, res: Record<number, GPUBindingResource>, size: number[], wg = [8, 8, 1]) => {
      const p = await d.createComputePipelineAsync({ label: `exit-${entryPoint}`, layout: 'auto', compute: { module, entryPoint } });
      const g = d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: Object.entries(res).map(([b, resource]) => ({ binding: Number(b), resource })) });
      const enc = d.createCommandEncoder();
      const c = enc.beginComputePass();
      c.setPipeline(p);
      c.setBindGroup(0, g);
      c.dispatchWorkgroups(Math.ceil(size[0] / wg[0]), Math.ceil(size[1] / wg[1]), Math.ceil((size[2] ?? 1) / wg[2]));
      c.end();
      this.gpu.queue.submit([enc.finish()]);
    };
    const mipPipes = new Map<GPUTextureFormat, GPURenderPipeline>();
    const makeMips = async (name: string) => {
      const t = maps[name];
      let p = mipPipes.get(t.format);
      if (!p) {
        p = await d.createRenderPipelineAsync({
          label: 'exit-mip', layout: 'auto', vertex: { module: mip, entryPoint: 'vs' },
          fragment: { module: mip, entryPoint: 'fs', targets: [{ format: t.format }] },
        });
        mipPipes.set(t.format, p);
      }
      const enc = d.createCommandEncoder();
      for (let i = 1; i < t.mipLevelCount; i++) {
        const pass = enc.beginRenderPass({
          colorAttachments: [{ view: t.createView({ baseMipLevel: i, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }],
        });
        pass.setPipeline(p);
        pass.setBindGroup(0, d.createBindGroup({
          layout: p.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: t.createView({ baseMipLevel: i - 1, mipLevelCount: 1 }) }, { binding: 1, resource: clampS }],
        }));
        pass.draw(3);
        pass.end();
      }
      this.gpu.queue.submit([enc.finish()]);
    };
    await run(luts, 'transmittance', { 0: v('trans') }, [256, 64]);
    await run(luts, 'multiscatter', { 0: v('ms'), 1: clampS, 2: v('trans') }, [32, 32]);
    await run(luts, 'skyirr', { 0: v('sky'), 1: clampS, 2: v('trans'), 3: v('ms') }, [64, 16]);
    await run(noise, 'shape', { 0: v('shape') }, [128, 128, 128], [4, 4, 4]);
    await run(noise, 'detail', { 0: v('detail') }, [64, 64, 64], [4, 4, 4]);
    await run(bake, 'weather', { 1: one('weather') }, [MAP, MAP]);
    await makeMips('weather');
    await run(bake, 'surface', { 1: one('surf'), 2: one('norm') }, [MAP, MAP]);
    await makeMips('surf');
    await makeMips('norm');
    await run(bake, 'sunlight', { 0: { buffer: sunB }, 3: clampS, 4: rep, 5: v('weather'), 6: v('shape'), 7: v('od', { dimension: '2d-array' }) }, [2048, 2048]);
    await run(bake, 'litmap', {
      0: { buffer: sunB }, 3: clampS, 5: v('weather'), 8: v('surf'), 9: v('od', { dimension: '2d-array' }),
      10: v('trans'), 11: v('sky'), 12: one('lit'),
    }, [512, 512]);
    await makeMips('lit');

    const all = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const tx = (binding: number, viewDimension: GPUTextureViewDimension = '2d'): Entry => ({ binding, visibility: all, texture: { viewDimension } });
    this.layout0 = d.createBindGroupLayout({
      label: 'exit',
      entries: [
        { binding: 0, visibility: all, buffer: { type: 'uniform' } },
        { binding: 1, visibility: all, sampler: { type: 'filtering' } },
        { binding: 2, visibility: all, sampler: { type: 'filtering' } },
        tx(3), tx(4), tx(5), tx(6), tx(7), tx(8), tx(9, '2d-array'), tx(10, '3d'), tx(11, '3d'), tx(12),
      ],
    });
    const res: GPUBindingResource[] = [
      { buffer: this.ub }, clampS, rep, v('trans'), v('ms'), v('sky'), v('weather'), v('surf'), v('norm'),
      v('od', { dimension: '2d-array' }), v('shape'), v('detail'), v('lit'),
    ];
    this.group0 = d.createBindGroup({ label: 'exit', layout: this.layout0, entries: res.map((resource, binding) => ({ binding, resource })) });
    await this.gpu.queue.onSubmittedWorkDone();
  }
  private layout0!: GPUBindGroupLayout;

  private async build(): Promise<void> {
    const d = this.gpu.device;
    const [clouds, planet, post] = await Promise.all(['exit_clouds', 'exit_planet', 'exit_post'].map((n) => shader(this.gpu, n)));
    const F = GPUShaderStage.FRAGMENT;
    const lPlanet = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, texture: {} },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 2, visibility: F, texture: {} },
      ],
    });
    const lOne = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, texture: {} }] });
    const lTwo = d.createBindGroupLayout({ entries: [0, 1, 3].map((binding) => ({ binding, visibility: F, texture: {} })) });
    const lDbg = d.createBindGroupLayout({ entries: [{ binding: 2, visibility: F, texture: {} }] });
    const pipe = (label: string, module: GPUShaderModule, entryPoint: string, l1: GPUBindGroupLayout | null, targets: GPUColorTargetState[]) =>
      d.createRenderPipelineAsync({
        label: `exit-${label}`,
        layout: d.createPipelineLayout({ bindGroupLayouts: l1 ? [this.layout0, l1] : [this.layout0] }),
        vertex: { module, entryPoint: 'fullscreen' },
        fragment: { module, entryPoint, targets },
      });
    const upBlend: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' },
    };
    const names = ['clouds', 'planet', 'first', 'down', 'up', 'film', 'finish', 'blit'];
    const made = await Promise.all([
      pipe('clouds', clouds, 'clouds', null, [{ format: HDR }, { format: 'r32float' }]),
      pipe('planet', planet, 'planet', lPlanet, [{ format: HDR }]),
      pipe('bloom-first', post, 'first', lOne, [{ format: HDR }]),
      pipe('bloom-down', post, 'down', lOne, [{ format: HDR }]),
      pipe('bloom-up', post, 'up', lOne, [{ format: HDR, blend: upBlend }]),
      pipe('film', post, 'film', lTwo, [{ format: 'rgba16float' }]),
      pipe('finish', post, 'finish', lOne, [{ format: 'rgba8unorm' }]),
      pipe('blit', post, 'blit', lDbg, [{ format: 'rgba8unorm' }]),
    ]);
    this.pipes = Object.fromEntries(names.map((n, i) => [n, made[i]]));
    const bg = (layout: GPUBindGroupLayout, rs: Record<number, GPUBindingResource>) =>
      d.createBindGroup({ layout, entries: Object.entries(rs).map(([b, resource]) => ({ binding: Number(b), resource })) });
    this.groups = {
      planet: bg(lPlanet, { 0: this.cloud[0], 1: this.cloud[1], 2: this.local.view }),
      first: bg(lOne, { 0: this.hdr }),
      finish: bg(lOne, { 0: this.graded }),
      film: bg(lTwo, { 0: this.hdr, 1: this.bloom[0], 3: this.bloom[4] }),
    };
    this.bloom.forEach((b, i) => (this.groups[`b${i}`] = bg(lOne, { 0: b })));
    for (const m of ['weather', 'surf', 'norm', 'lit']) this.groups[`dbg-${m}`] = bg(lDbg, { 2: this.maps[m].createView() });
  }

  /** Draw once during loading so the driver finishes compiling before playback. */
  private render0(): void {
    const enc = this.gpu.device.createCommandEncoder();
    this.render(enc, 178 * 1.5);
    this.gpu.queue.submit([enc.finish()]);
  }

  render(enc: GPUCommandEncoder, t: number): void {
    const cam = exitCam(t);
    const { u } = this;
    const tanX = Math.tan(cam.fovX / 2);
    u.fill(0);
    u.set([...cam.pos, t - 264], 0);
    u.set([...cam.basis.r, tanX], 4);
    u.set([...cam.basis.u, (tanX * this.h) / this.w], 8);
    u.set([...cam.basis.f, cam.exposure], 12);
    u.set([...SUN, cam.white], 16);
    u.set([this.w, this.h, this.cw, this.ch], 56);
    u.set([cam.stars, cam.dot, cam.dotR * this.w, 0], 60);
    u.set(SUN_SEEN, 84);
    const z = dot(SUN_SEEN, cam.basis.f);
    const sx = dot(SUN_SEEN, cam.basis.r) / Math.max(z, 0.01) / tanX;
    const sy = dot(SUN_SEEN, cam.basis.u) / Math.max(z, 0.01) / ((tanX * this.h) / this.w);
    u[63] = z > 0.1 ? smooth(1.12, 0.96, Math.max(Math.abs(sx), Math.abs(sy))) * cam.stars : 0;
    u[64] = sx * 0.5 + 0.5;
    u[65] = 0.5 - sy * 0.5;
    this.local.update(t, cam, u, tanX, (tanX * this.h) / this.w);
    u[67] = score.lanes.chord.env(t, 1.4);
    u[79] = score.lanes.lead.env(t, 0.45);
    if (this.debug) {
      u[19] = this.debug.zoom;
      u[64] = this.debug.u;
      u[65] = this.debug.v;
    }
    this.gpu.queue.writeBuffer(this.ub, 0, u);
    const timed = this.ts && !this.ts.busy;
    const pass = (
      label: string, views: GPUTextureView[], pipe: string, group?: string, loadOp: GPULoadOp = 'clear', q: [number?, number?] = [],
    ) => {
      const p = enc.beginRenderPass({
        label: `exit-${label}`,
        colorAttachments: views.map((view) => ({ view, loadOp, storeOp: 'store' as const })),
        ...(timed && q.length ? {
          timestampWrites: { querySet: this.ts!.set, beginningOfPassWriteIndex: q[0], endOfPassWriteIndex: q[1] },
        } : {}),
      });
      p.setPipeline(this.pipes[pipe]);
      p.setBindGroup(0, this.group0);
      if (group) p.setBindGroup(1, this.groups[group]);
      p.draw(3);
      p.end();
    };
    if (this.debug) {
      pass('blit', [this.view], 'blit', `dbg-${this.debug.map}`);
      return;
    }
    this.local.draw(enc, this.group0, timed ? this.ts!.set : undefined, 6);
    pass('clouds', this.cloud, 'clouds', undefined, 'clear', [0, 1]);
    pass('planet', [this.hdr], 'planet', 'planet', 'clear', [2, 3]);
    pass('bloom', [this.bloom[0]], 'first', 'first', 'clear', [4]);
    for (let i = 1; i < BLOOMS; i++) pass('bloom', [this.bloom[i]], 'down', `b${i - 1}`);
    for (let i = BLOOMS - 1; i > 0; i--) pass('bloom', [this.bloom[i - 1]], 'up', `b${i}`, 'load');
    pass('film', [this.graded], 'film', 'film');
    pass('finish', [this.view], 'finish', 'finish', 'clear', [undefined, 5]);
    if (timed) {
      enc.resolveQuerySet(this.ts!.set, 0, 8, this.ts!.resolve, 0);
      enc.copyBufferToBuffer(this.ts!.resolve, 0, this.ts!.read, 0, 64);
    }
  }

  /** Lab only: read GPU times after the queue is done. */
  async readTimings(): Promise<number[]> {
    if (!this.ts || this.ts.busy) return this.timings;
    this.ts.busy = true;
    await this.ts.read.mapAsync(GPUMapMode.READ);
    const q = new BigUint64Array(this.ts.read.getMappedRange());
    this.timings = [3, 0, 1, 2].map((i) => Number(q[i * 2 + 1] - q[i * 2]) / 1e6);
    this.total = Number(q[5] - q[6]) / 1e6;
    this.ts.read.unmap();
    this.ts.busy = false;
    return this.timings;
  }
}
