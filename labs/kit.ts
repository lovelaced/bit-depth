// Shows a set of layers through the real indexed pipeline, outside the demo.
import { requestGpu } from '../src/gpu/device.ts';
import type { Gpu } from '../src/gpu/device.ts';
import { labFailed, registerLab } from '../src/gpu/labkit.ts';
import { IndexedRenderer, internalSize } from '../src/engine/indexed.ts';
import { Shared } from '../src/engine/shared.ts';
import type { FrameState, Layer } from '../src/engine/types.ts';

export interface LabScene {
  layers: Layer[];
  worldB?: Layer[] | null;
  /** State for song time t. Start from baseState(t). */
  state(t: number): FrameState;
}

/**
 * `make` gets the GPU and the shared bind group. Materials and signs default to 1x1 placeholders;
 * pass real ones through `textures`.
 */
export function indexedLab(
  make: (gpu: Gpu, shared: Shared) => Promise<LabScene> | LabScene,
  textures?: (gpu: Gpu) => Promise<{ materials: GPUTexture; signs: GPUTexture }>,
): void {
  void (async () => {
    const gpu = await requestGpu();
    const d = gpu.device;
    const TB = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT;
    const t = textures ? await textures(gpu) : {
      materials: d.createTexture({ size: [1, 1, 2], format: 'rgba8unorm', usage: TB }),
      signs: d.createTexture({ size: [1, 1], format: 'r8unorm', usage: TB }),
    };
    const shared = new Shared(gpu, t.materials, t.signs);
    const scene = await make(gpu, shared);
    const dummy = d.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: TB }).createView();
    const cache = new Map<string, { r: IndexedRenderer; out: GPUTexture }>();
    const draw = async (time: number, w: number, h: number, view?: { tex: GPUTexture; format: GPUTextureFormat }): Promise<GPUTexture> => {
      const key = `${w}x${h}`;
      let c = cache.get(key);
      if (!c) {
        // Lab thumbnails always use the 960x540 grid, so what you see is what the demo shows.
        const size = h < 540 ? { w: 960, h: 540, scale: 540 / h } : internalSize(w, h);
        const real = h < 540 ? { w: 960, h: 540, scale: 1 } : size;
        const out = d.createTexture({
          size: [real.w * real.scale, real.h * real.scale], format: 'rgba8unorm',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        c = { r: await IndexedRenderer.create(gpu, shared, real, dummy, ['rgba8unorm', gpu.canvasFormat]), out };
        cache.set(key, c);
      }
      const { r, out } = c;
      const st = scene.state(time);
      const run = (s: FrameState) => {
        const enc = d.createCommandEncoder();
        r.render(enc, s, scene.layers, scene.worldB ?? null);
        r.lookup(enc, view ? view.tex.createView() : out.createView(), view?.format ?? 'rgba8unorm', out.width, out.height, 'indexed', s);
        gpu.queue.submit([enc.finish()]);
      };
      if (!view && (st.post.persist > 0 || st.post.mosh > 0 || st.post.melt > 0)) {
        r.resetHistory();
        for (let k = 45; k > 0; k--) run(scene.state(time - k / 60));
      }
      run(st);
      r.pollTiming();
      if (!view) await d.queue.onSubmittedWorkDone();
      return out;
    };
    registerLab(gpu, draw, { gpu, scene, gpuMs: () => [...cache.values()].map((c) => c.r.gpuMs) });

    // Open the page in a normal browser to watch it move. ?from=156&len=8 loops bars.
    const q = new URLSearchParams(location.search);
    if (!q.has('harness')) {
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      canvas.style.cssText = 'width:100vw;aspect-ratio:16/9;display:block;image-rendering:pixelated';
      document.body.style.cssText = 'margin:0;background:#000';
      document.body.append(canvas);
      const ctx = canvas.getContext('webgpu')!;
      ctx.configure({ device: d, format: gpu.canvasFormat });
      const from = Number(q.get('from') ?? 0) * 1.5;
      const len = Number(q.get('len') ?? 8) * 1.5;
      const t0 = performance.now();
      const loop = () => {
        void draw(from + (((performance.now() - t0) / 1000) % len), 1920, 1080, { tex: ctx.getCurrentTexture(), format: gpu.canvasFormat })
          .then(() => requestAnimationFrame(loop));
      };
      loop();
    }
  })().catch(labFailed);
}
