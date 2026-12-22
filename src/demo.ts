// Owns the renderer and all scenes. render(t) draws any moment of the demo.
import type { Gpu } from './gpu/device.ts';
import { IndexedRenderer, internalSize } from './engine/indexed.ts';
import type { GlassPlane, OutputMode } from './engine/indexed.ts';
import { MeshLayer } from './engine/meshlayer.ts';
import { Shared } from './engine/shared.ts';
import { baseState } from './engine/state.ts';
import type { FrameState } from './engine/types.ts';
import { CockpitLayer } from './meshes/cockpit.ts';
import { EXIT_OPEN, THROUGH, createBreakout } from './scenes/breakout.ts';
import { createDescent } from './scenes/descent.ts';
import { createEscape } from './scenes/escape.ts';
import { createGeometry } from './scenes/geometry.ts';
import { createWorlds } from './scenes/worlds.ts';
import { createAutomap, mapInside } from './scenes/automap/automap.ts';
import { GLASS_GAIN, MapDisplay } from './scenes/automap/display.ts';
import { createArena } from './scenes/arena/arena.ts';
import { ExitScene } from './scenes/exit/exit.ts';
import { HOME, homecoming, wrapped } from './scenes/homecoming.ts';
import { buildBlock } from './scenes/numerals.ts';
import type { Ctx, Scene } from './scenes/context.ts';
import { BAR } from './timeline.ts';
import { MineBuffers, MineLayer } from './world/minelayer.ts';
import { LAYER, createMaterials } from './world/materials.ts';
import { buildMine } from './world/route.ts';
import { addPickups } from './meshes/pickups.ts';
import { registerProps } from './scenes/props.ts';
import { createSignAtlas, defaultSigns } from './world/lettering.ts';

export interface DemoOptions {
  quality: 'low' | 'medium' | 'high';
  /** The planet is drawn at most this many lines tall and scaled up. Everything indexed stays as it is. */
  exitLines?: number;
  rawIndex: boolean;
  /** Size of the whole demo in KB, painted on the wall beside the mine mouth. */
  filesize?: string;
  /** Leave out the exit scene, for quick captures of everything else. */
  skipExit?: boolean;
  /** Capture tools only: replace a scene that fails to build with the descent, and say so. */
  tolerant?: boolean;
}

export class Demo {
  readonly gpu: Gpu;
  readonly outW: number;
  readonly outH: number;
  readonly renderer: IndexedRenderer;
  readonly exit: ExitScene | null;
  readonly opts: DemoOptions;
  readonly ctx: Ctx;
  readonly map: MapDisplay;
  /** Scenes in order, each from its start bar up to the next one's. */
  private scenes: { from: number; scene: Scene }[];
  private scratch?: FrameState;
  last?: FrameState;

  private constructor(gpu: Gpu, w: number, h: number, r: IndexedRenderer, exit: ExitScene | null, ctx: Ctx, map: MapDisplay, scenes: { from: number; scene: Scene }[], opts: DemoOptions) {
    this.gpu = gpu;
    this.outW = w;
    this.outH = h;
    this.renderer = r;
    this.exit = exit;
    this.ctx = ctx;
    this.map = map;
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
    const signs = createSignAtlas(gpu, defaultSigns(opts.filesize));
    const shared = new Shared(gpu, materials.tex, signs.tex);
    const world = buildMine();
    const buffers = new MineBuffers(gpu, world.mine, LAYER, signs);
    const mine = await step(MineLayer.create(gpu, buffers));
    const props = new MeshLayer(gpu);
    props.add('block', buildBlock(), 480);
    registerProps(props);
    addPickups(props, 24);
    await step(props.build());
    const size = internalSize(outW, outH);
    const map = await MapDisplay.create(gpu, world, size.w, size.h);
    const cockpit = await step(CockpitLayer.create(gpu, map.view));
    const less = Math.min(1, (opts.exitLines ?? Infinity) / outH);
    const exit = opts.skipExit ? null : await step(ExitScene.create(gpu, Math.round(outW * less), Math.round(outH * less)));
    const blank = d.createTexture({ label: 'no exit', size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
    const renderer = await step(IndexedRenderer.create(gpu, shared, size, exit?.view ?? blank.createView(), formats));
    const ctx: Ctx = { gpu, shared, world, mine, props, cockpit };
    const descent = await createDescent(ctx);
    const guard = <T extends Scene>(name: string, p: Promise<T>): Promise<T> => (opts.tolerant
      ? p.catch((e) => {
        console.warn(`scene "${name}" failed to build: ${String(e).slice(0, 300)}`);
        return descent as T;
      })
      : p);
    const [geometry, arena] = await Promise.all([
      guard('geometry', createGeometry(ctx)),
      guard('arena', createArena(gpu, shared, { cockpit, quality: opts.quality, world, mineBehindExit: true })),
    ]);
    const escape = await createEscape(ctx);
    const scenes = await step(Promise.all([
      { from: 0, scene: descent },
      guard('worlds', createWorlds(ctx)).then((scene) => ({ from: 64, scene })),
      { from: 72, scene: geometry },
      guard('automap', createAutomap(ctx, { map, outer: geometry, arena })).then((scene) => ({ from: 88, scene })),
      { from: 96, scene: arena },
      { from: EXIT_OPEN, scene: createBreakout(ctx, arena, escape) },
      { from: THROUGH, scene: escape },
    ]));
    const demo = new Demo(gpu, outW, outH, renderer, exit, ctx, map, scenes, opts);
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
    const home = bar >= HOME.from && this.exit !== null;
    const s = this.state(home ? wrapped(t) : Math.min(t, 176 * BAR - 1e-4));
    this.ctx.cockpit.view.glass = GLASS_GAIN;
    if (home) glass = homecoming(t, s, this.ctx.cockpit.view);
    this.map.render(enc, home ? wrapped(t) : t, s, this.ctx.cockpit.view, mapInside(bar));
    if (home) {
      if (bar < HOME.pixel) {
        this.exit!.render(enc, t);
        if (mode === 'indexed') mode = 'exit-in-glass';
      }
      this.renderer.render(enc, s, this.sceneFor(0).layers(wrapped(t)), null);
    } else if (bar >= 176 && this.exit) {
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
