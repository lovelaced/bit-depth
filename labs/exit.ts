// ?map=weather|surf|norm|lit&zoom=0.3&u=0&v=0.1 shows a baked map instead of the scene.
import { requestGpu } from '../src/gpu/device.ts';
import { labFailed, registerLab } from '../src/gpu/labkit.ts';
import { ExitScene } from '../src/scenes/exit/exit.ts';

void (async () => {
  const gpu = await requestGpu();
  const q = new URLSearchParams(location.search);
  const t0 = performance.now();
  const cache = new Map<string, ExitScene>();
  const get = async (w: number, h: number) => {
    const k = `${w}x${h}`;
    if (!cache.has(k)) cache.set(k, await ExitScene.create(gpu, w, h));
    return cache.get(k)!;
  };
  const boot = { ms: 0 };
  const draw = async (t: number, w: number, h: number) => {
    const s = await get(w, h);
    if (q.has('map')) s.debug = { map: q.get('map')!, zoom: Number(q.get('zoom') ?? 1), u: Number(q.get('u') ?? 0), v: Number(q.get('v') ?? 0) };
    const enc = gpu.device.createCommandEncoder();
    s.render(enc, t);
    gpu.queue.submit([enc.finish()]);
    await gpu.queue.onSubmittedWorkDone();
    if (!s.debug) await s.readTimings();
    return s.texture;
  };
  const perf = async (w: number, h: number, bars: number[]) => {
    const out: Record<string, number[]> = {};
    for (const b of bars) {
      const all: number[][] = [];
      const totals: number[] = [];
      for (let i = 0; i < 12; i++) {
        await draw(b * 1.5, w, h);
        all.push([...(await get(w, h)).timings]); totals.push((await get(w, h)).total);
      }
      const sum = all.map((x) => x.reduce((a, c) => a + c, 0));
      const tot: number = Math.min(...totals); const best = all[sum.indexOf([...sum].sort((a, c) => a - c)[6])];
      out[`bar ${b}`] = [...best, tot].map((x) => Math.round(x * 100) / 100);
    }
    return out;
  };
  if (q.has('harness')) await get(960, 540).then(() => (boot.ms = performance.now() - t0));
  registerLab(gpu, draw, { gpu, perf, boot, texture: async (w: number, h: number) => (await get(w, h)).texture });
  if (!q.has('harness')) {
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    c.style.cssText = 'width:100vw;aspect-ratio:16/9;display:block';
    document.body.style.cssText = 'margin:0;background:#000';
    document.body.append(c);
    const ctx = c.getContext('webgpu')!;
    ctx.configure({ device: gpu.device, format: 'rgba8unorm', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    const s = await get(1920, 1080);
    const start = performance.now();
    const loop = () => {
      const t = 264 + (((performance.now() - start) / 1000) % 24);
      const enc = gpu.device.createCommandEncoder();
      s.render(enc, t);
      enc.copyTextureToTexture({ texture: s.texture }, { texture: ctx.getCurrentTexture() }, [1920, 1080]);
      gpu.queue.submit([enc.finish()]);
      requestAnimationFrame(loop);
    };
    loop();
  }
})().catch(labFailed);
