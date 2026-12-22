// Owns the renderer and all scenes. render(t) draws any moment of the demo.
import type { Gpu } from './gpu/device.ts';
import { IndexedRenderer, internalSize } from './engine/indexed.ts';
import type { GlassPlane, OutputMode } from './engine/indexed.ts';
import { MeshLayer } from './engine/meshlayer.ts';
import { Shared } from './engine/shared.ts';
import { baseState } from './engine/state.ts';
import type { FrameState } from './engine/types.ts';
import { CockpitLayer } from './meshes/cockpit.ts';
import { createDescent } from './scenes/descent.ts';
import { createEscape } from './scenes/escape.ts';
import { createGeometry } from './scenes/geometry.ts';
import { createWorlds } from './scenes/worlds.ts';
import { ExitScene } from './scenes/exit/exit.ts';
import { buildBlock } from './scenes/numerals.ts';
import type { Ctx, Scene } from './scenes/context.ts';
import { BAR } from './timeline.ts';
import { MineBuffers, MineLayer } from './world/minelayer.ts';
import { LAYER, createMaterials } from './world/materials.ts';
import { buildMine } from './world/route.ts';
import { addPickups } from './meshes/pickups.ts';
import { registerProps } from './scenes/props.ts';
import { createSignAtlas } from './world/lettering.ts';

export interface DemoOptions {
  calm: boolean;
  quality: 'low' | 'medium' | 'high';
  rawIndex: boolean;
  /** Leave out the exit scene, for quick captures of everything else. */
  skipExit?: boolean;
}

export class Demo {
  readonly gpu: Gpu;
  readonly outW: number;
  readonly outH: number;
  readonly renderer: IndexedRenderer;
  readonly exit: ExitScene | null;
  readonly opts: DemoOptions;
  readonly ctx: Ctx;
  /** Scenes in order, each from its start bar up to the next one's. */
  private scenes: { from: number; scene: Scene }[];
  private scratch?: FrameState;
  last?: FrameState;

  private constructor(gpu: Gpu, w: number, h: number, r: IndexedRenderer, exit: ExitScene | null, ctx: Ctx, scenes: { from: number; scene: Scene }[], opts: DemoOptions) {
    this.gpu = gpu;
    this.outW = w;
    this.outH = h;
    this.renderer = r;
    this.exit = exit;
    this.ctx = ctx;
    this.opts = opts;
    this.scenes = scenes;
  }

  static async create(
    gpu: Gpu, outW: number, outH: number, opts: DemoOptions, formats: GPUTextureFormat[], onStep: (done: number, total: number) => void = () => {},
  ): Promise<Demo> {
    const d = gpu.device;
    let n = 0;
    const step = <T>(p: Promise<T>): Promise<T> => p.then((v) => {
      onStep(++n, 8);
      return v;
    });
    const materials = await step(createMaterials(gpu));
    const signs = createSignAtlas(gpu);
    const shared = new Shared(gpu, materials.tex, signs.tex);
    const world = buildMine();
    const buffers = new MineBuffers(gpu, world.mine, LAYER, signs.rects);
    const title = signs.rects.get('title')!;
    const color = signs.letters.get('title')!.slice(4, 9);
    if (color.length === 5) buffers.titleHalf = (color[4].x + color[4].w - color[0].x) / title.w;
    const mine = await step(MineLayer.create(gpu, buffers));
    const props = new MeshLayer(gpu);
    props.add('block', buildBlock(), 220);
    registerProps(props);
    addPickups(props, 24);
    await step(props.build());
    const display = d.createTexture({ label: 'map display', size: [960, 540], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    const px = new Uint8Array(4 * 4 * 4).fill(255);
    for (let i = 0; i < 16; i++) px.set([255, Math.round((14 / 15) * 255), 0, 255], i * 4);
    gpu.queue.writeTexture({ texture: display, origin: [478, 268] }, px, { bytesPerRow: 16 }, [4, 4]);
    const cockpit = await step(CockpitLayer.create(gpu, display.createView()));
    const exit = opts.skipExit ? null : await step(ExitScene.create(gpu, outW, outH));
    const blank = d.createTexture({ label: 'no exit', size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
    const renderer = await step(IndexedRenderer.create(gpu, shared, internalSize(outW, outH), exit?.view ?? blank.createView(), formats));
    const ctx: Ctx = { gpu, shared, world, mine, props, cockpit, calm: opts.calm };
    const scenes = await step(Promise.all([
      createDescent(ctx).then((scene) => ({ from: 0, scene })),
      createWorlds(ctx).then((scene) => ({ from: 64, scene })),
      createGeometry(ctx).then((scene) => ({ from: 72, scene })),
      createEscape(ctx).then((scene) => ({ from: 151.9, scene })),
    ]));
    const demo = new Demo(gpu, outW, outH, renderer, exit, ctx, scenes, opts);
    onStep(8, 8);
    return demo;
  }

  private sceneFor(bar: number): Scene {
    let k = this.scenes.length - 1;
    while (k > 0 && bar < this.scenes[k].from) k--;
    return this.scenes[k].scene;
  }

  state(t: number): FrameState {
    const s = baseState(t);
    s.calm = this.opts.calm;
    return this.sceneFor(t / BAR).state(t, s);
  }

  /** Seconds of history that feedback needs before a jump lands exactly. */
  preroll(t: number): number {
    const p = this.state(t).post;
    return p.persist > 0 || p.mosh > 0 || p.melt > 0 ? 2 : 0;
  }

  render(t: number, view: GPUTextureView, format: GPUTextureFormat): void {
    const bar = t / BAR;
    const enc = this.gpu.device.createCommandEncoder({ label: 'frame' });
    let mode: OutputMode = this.opts.rawIndex ? 'raw-index' : 'indexed';
    let glass: GlassPlane | undefined;
    const s = this.state(Math.min(t, 176 * BAR - 1e-4));
    if (bar >= 176 && this.exit) {
      this.exit.render(enc, t);
      mode = 'exit';
    } else {
      const scene = this.sceneFor(bar);
      this.renderer.render(enc, s, scene.layers(t), scene.worldB?.(t) ?? null);
    }
    this.renderer.lookup(enc, view, format, this.outW, this.outH, mode, s, glass);
    this.gpu.queue.submit([enc.finish()]);
    this.last = s;
    void this.scratch;
  }

  /** Render a moment exactly as playback would, rebuilding feedback first. */
  seekRender(t: number, view: GPUTextureView, format: GPUTextureFormat): void {
    this.renderer.resetHistory();
    const pre = this.preroll(t);
    if (pre > 0) {
      const from = Math.max(0, Math.floor((t - pre) * 60));
      const to = Math.floor(t * 60 + 1e-6);
      for (let k = from; k < to; k++) this.render(k / 60 + 1e-5, view, format);
    }
    this.render(t, view, format);
  }
}
