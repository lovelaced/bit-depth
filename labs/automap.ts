// The map, bars 88 to 95, inside the full demo, plus checks that measure what the eye can miss:
//   node tools/shot.ts --page /labs/automap.html --query "noexit=1" --eval "lab.check()"
// Open the page in a browser to loop the scene. ?from=88&len=8 picks the bars.
import { requestGpu } from '../src/gpu/device.ts';
import { labFailed, registerLab } from '../src/gpu/labkit.ts';
import { readTexture } from '../src/gpu/readback.ts';
import { Demo } from '../src/demo.ts';
import { automapDebug } from '../src/scenes/automap/automap.ts';
import { AT } from '../src/scenes/automap/view.ts';
import { BAR } from '../src/timeline.ts';

const q = new URLSearchParams(location.search);

void (async () => {
  const gpu = await requestGpu();
  const cache = new Map<string, { demo: Demo; out: GPUTexture }>();
  const get = async (w: number, h: number) => {
    const [W, H] = h < 540 ? [960, 540] : [w, h];
    const key = `${W}x${H}`;
    let c = cache.get(key);
    if (!c) {
      const demo = await Demo.create(gpu, W, H, { calm: q.has('calm'), quality: 'high', rawIndex: false, skipExit: true, tolerant: true }, ['rgba8unorm', gpu.canvasFormat]);
      c = { demo, out: gpu.device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }) };
      cache.set(key, c);
    }
    return c;
  };
  const picture = async (t: number, w: number, h: number): Promise<Uint32Array> => {
    const { demo, out } = await get(w, h);
    demo.seekRender(t, out.createView(), 'rgba8unorm');
    return new Uint32Array((await readTexture(gpu, out)).data.buffer);
  };
  /** Pixels that differ between the same moment seen through the cockpit glass and drawn full screen. */
  const seam = async (w: number, h: number, bar: number = AT.inside): Promise<{ size: string; different: number; of: number; lit: number }> => {
    const t = bar * BAR;
    automapDebug.force = 'outer';
    const a = await picture(t, w, h);
    automapDebug.force = 'inner';
    const b = await picture(t, w, h);
    automapDebug.force = null;
    let different = 0, lit = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) different++;
      if (b[i] !== b[0]) lit++; // so a blank picture cannot pass
    }
    return { size: `${w}x${h}`, different, of: a.length, lit };
  };
  /** Bright pixels on the map glass, on the internal grid. The opening wants exactly one. */
  const brightOnGlass = async (bar: number, w: number, h: number): Promise<number> => {
    await picture(bar * BAR, w, h);
    const { demo } = await get(w, h);
    const ix = (await readTexture(gpu, demo.renderer.index)).data;
    let n = 0;
    for (let i = 0; i < ix.length; i += 2) if (ix[i + 1] & 2 && (ix[i] & 15) >= 6) n++;
    return n;
  };
  registerLab(gpu, async (t, w, h) => {
    const { demo, out } = await get(w, h);
    demo.seekRender(t, out.createView(), 'rgba8unorm');
    await gpu.queue.onSubmittedWorkDone();
    return out;
  }, {
    get, seam, brightOnGlass,
    async check() {
      const pixel: Record<string, number[]> = {};
      const bars = Array.from({ length: 40 }, (_, i) => i * 0.1);
      for (const [w, h] of [[960, 540], [1280, 720], [2560, 1440]]) {
        const r: number[] = [];
        for (const b of bars) r.push(await brightOnGlass(b, w, h));
        pixel[`${w}x${h}`] = r;
      }
      return { control: await seam(960, 540, AT.inside - 0.02), seam: [await seam(960, 540), await seam(1280, 720), await seam(1920, 1080), await seam(2560, 1440)], pixel };
    },
  });

  if (!q.has('harness')) {
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    canvas.style.cssText = 'width:100vw;aspect-ratio:16/9;display:block;image-rendering:pixelated';
    document.body.style.cssText = 'margin:0;background:#000';
    document.body.append(canvas);
    const ctx = canvas.getContext('webgpu')!;
    ctx.configure({ device: gpu.device, format: gpu.canvasFormat });
    const { demo } = await get(1920, 1080);
    const from = Number(q.get('from') ?? 88) * BAR, len = Number(q.get('len') ?? 8) * BAR;
    const t0 = performance.now();
    const loop = (): void => {
      demo.render(from + (((performance.now() - t0) / 1000) % len), ctx.getCurrentTexture().createView(), gpu.canvasFormat);
      requestAnimationFrame(loop);
    };
    loop();
  }
})().catch(labFailed);
