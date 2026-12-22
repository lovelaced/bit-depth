import { requestGpu, NoWebGpuError } from './gpu/device.ts';
import type { Gpu } from './gpu/device.ts';
import { labFailed, registerLab } from './gpu/labkit.ts';
import { blobToBase64, readTexture } from './gpu/readback.ts';
import { renderSoundtrack } from './audio/render.ts';
import { Demo } from './demo.ts';
import type { DemoOptions } from './demo.ts';
import { BAR, DURATION, SAMPLE_RATE } from './timeline.ts';
import { internalSize } from './engine/indexed.ts';
import { DebugPanel } from './ui/debug.ts';
import { LEAD, StartScreen } from './ui/start.ts';

const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
/** Everything we ship, zipped, in KB. The build writes it into the page (see vite.config.ts). */
const filesize = document.documentElement.dataset.kb || undefined;
const options = (): DemoOptions => ({
  quality: (['low', 'medium', 'high'].includes(q.get('quality') ?? '') ? q.get('quality') : 'high') as DemoOptions['quality'],
  rawIndex: q.get('debug') === 'indices',
  skipExit: q.has('noexit'),
  tolerant: q.has('harness'),
  filesize,
});

/** The largest 16:9 picture that fits, in device pixels. */
function outputSize(): [number, number] {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(640, Math.floor((q.has('debug') || !document.fullscreenEnabled ? innerWidth : screen.width) * dpr));
  const H = Math.max(360, Math.floor((q.has('debug') || !document.fullscreenEnabled ? innerHeight : screen.height) * dpr));
  let w = Math.min(W, Math.floor((H * 16) / 9));
  w -= w % 16;
  return [w, (w * 9) / 16];
}

async function harness(gpu: Gpu): Promise<void> {
  const cache = new Map<string, { demo: Demo; out: GPUTexture }>();
  const get = async (w: number, h: number) => {
    // Small thumbnails still render the real 960x540 grid.
    const [W, H] = h < 540 ? [960, 540] : [w, h];
    const key = `${W}x${H}`;
    let c = cache.get(key);
    if (!c) {
      const demo = await Demo.create(gpu, W, H, options(), ['rgba8unorm']);
      const out = gpu.device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
      c = { demo, out };
      cache.set(key, c);
    }
    return c;
  };
  registerLab(gpu, async (t, w, h) => {
    const { demo, out } = await get(w, h);
    demo.seekRender(t, out.createView(), 'rgba8unorm');
    await gpu.queue.onSubmittedWorkDone();
    return out;
  }, {
    get, readTexture, gpu,
    /** Play forward from a to b at 60 fps without seeking, then return the last frame's pixels hash. */
    async play(a: number, b: number, w: number, h: number) {
      const { demo, out } = await get(w, h);
      demo.renderer.resetHistory();
      for (let k = Math.round(a * 60); k <= Math.round(b * 60); k++) demo.render(k / 60 + 1e-5, out.createView(), 'rgba8unorm');
      await gpu.queue.onSubmittedWorkDone();
      return out;
    },
    /** Raw RGBA of consecutive frames, base64, for the video tool. Call in order; `first` rebuilds history. */
    async frames(k0: number, n: number, w: number, h: number, first: boolean) {
      const { demo, out } = await get(w, h);
      const parts: string[] = [];
      for (let k = k0; k < k0 + n; k++) {
        const t = k / 60 + 1e-5;
        if (first && k === k0) demo.seekRender(t, out.createView(), 'rgba8unorm');
        else demo.render(t, out.createView(), 'rgba8unorm');
        const img = await readTexture(gpu, out);
        parts.push(await blobToBase64(new Blob([img.data as Uint8Array<ArrayBuffer>])));
      }
      return parts;
    },
    /** Distinct colors on screen after seeking to each time. */
    async colors(ts: number[], w: number, h: number) {
      const { demo, out } = await get(w, h);
      const r: number[] = [];
      for (const t of ts) {
        demo.seekRender(t, out.createView(), 'rgba8unorm');
        const { data } = await readTexture(gpu, out);
        const seen = new Set<number>();
        const px = new Uint32Array(data.buffer);
        for (let i = 0; i < px.length; i++) seen.add(px[i]);
        r.push(seen.size);
      }
      return r;
    },
    /** Distinct colors in the finished picture for each palette in use, after seeking to each time. */
    async palettes(ts: number[]) {
      const { demo, out } = await get(960, 540); // one output pixel per index pixel
      const r: [number, number][] = [];
      for (const t of ts) {
        demo.seekRender(t, out.createView(), 'rgba8unorm');
        const px = new Uint32Array((await readTexture(gpu, out)).data.buffer);
        const ix = (await readTexture(gpu, demo.renderer.index)).data;
        const seen = [new Set<number>(), new Set<number>()];
        for (let i = 0; i < px.length; i++) seen[ix[i * 2 + 1] & 1].add(px[i]);
        r.push([seen[0].size, seen[1].size]);
      }
      return r;
    },
    /** Share of pixels that differ between playing up to t for `lead` seconds and jumping straight to it. */
    async playVsJump(t: number, lead: number) {
      const { demo, out } = await get(960, 540);
      const view = out.createView();
      const k1 = Math.round(t * 60);
      demo.renderer.resetHistory();
      for (let k = Math.max(0, k1 - Math.round(lead * 60)); k <= k1; k++) demo.render(k / 60 + 1e-5, view, 'rgba8unorm');
      const a = new Uint32Array((await readTexture(gpu, out)).data.buffer);
      demo.seekRender(k1 / 60 + 1e-5, view, 'rgba8unorm');
      const b = new Uint32Array((await readTexture(gpu, out)).data.buffer);
      let n = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
      return n / a.length;
    },
    /** Share of pixels that differ between two moments, and the mean difference per channel (0..255). */
    async difference(t0: number, t1: number, w: number, h: number) {
      const { demo, out } = await get(w, h);
      const grab = async (t: number) => {
        demo.seekRender(t, out.createView(), 'rgba8unorm');
        return (await readTexture(gpu, out)).data;
      };
      const a = await grab(t0);
      const b = await grab(t1);
      let n = 0;
      let sum = 0;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        if (d > 0) n++;
        sum += d;
      }
      return [n / (a.length / 4), sum / (a.length * 0.75)];
    },
    /** Render a frame on every beat of the demo and list anything created along the way. */
    async late() {
      const { demo, out } = await get(960, 540);
      const view = out.createView();
      gpu.late.sealed = true;
      for (let k = 0; k < 768; k++) {
        demo.render((k / 4 + 0.03) * BAR, view, 'rgba8unorm');
        if (k % 16 === 15) await gpu.queue.onSubmittedWorkDone();
      }
      gpu.late.sealed = false;
      return { count: gpu.late.count, what: gpu.late.what };
    },
    /** GPU milliseconds for each time in ts. */
    async timing(ts: number[], w: number, h: number) {
      const { demo, out } = await get(w, h);
      const r: number[] = [];
      for (const t of ts) {
        for (let k = 0; k < 3; k++) {
          demo.render(t + k / 60, out.createView(), 'rgba8unorm');
          demo.renderer.pollTiming();
          await gpu.queue.onSubmittedWorkDone();
          await new Promise((f) => setTimeout(f, 2));
        }
        r.push(demo.renderer.gpuMs);
      }
      return r;
    },
  });
}

let start: StartScreen | undefined;

async function boot(): Promise<void> {
  if (q.has('harness')) return harness(await requestGpu(() => {}));

  const [w, h] = outputSize();
  canvas.width = w;
  canvas.height = h;
  if (filesize) $('about').textContent = `4 minutes 48 seconds in ${filesize} KB, zipped.`;
  start = new StartScreen(canvas, internalSize(w, h), { w, h });
  start.say('Getting the mine ready');
  let lost = false;
  const gpu = await requestGpu((why) => {
    lost = true;
    console.warn(`graphics device lost: ${why}`);
    start!.fail('The graphics card stopped responding. Reload the page to start again.');
  });
  const ctx = canvas.getContext('webgpu')!;
  ctx.configure({ device: gpu.device, format: gpu.canvasFormat });

  let pg = 0;
  let pa = 0;
  const show = () => start!.progress(pg * 0.35 + pa * 0.65);
  const silent = q.has('still') || q.has('mute');
  const still = q.get('still');
  const buildDemo = async (): Promise<Demo> => {
    const demo = await Demo.create(gpu, w, h, options(), [gpu.canvasFormat], (a, b) => { pg = a / b; show(); });
    // Draw a few moments from every scene, out of sight, so the first real frame of each is not the slow one.
    const out = gpu.device.createTexture({ label: 'warm-up', size: [w, h], format: gpu.canvasFormat, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    for (const b of [1, 20, 45, 60, 66, 76, 90, 98, 110, 130, 146, 154, 173, 178, 188]) demo.render(b * BAR, out.createView(), gpu.canvasFormat);
    await gpu.queue.onSubmittedWorkDone();
    out.destroy();
    demo.renderer.resetHistory();
    gpu.late.sealed = true;
    if (still === null) start!.attach(demo, (t) => demo.render(t, ctx.getCurrentTexture().createView(), gpu.canvasFormat));
    return demo;
  };
  const [demo, sound] = await Promise.all([
    buildDemo(),
    silent ? null : renderSoundtrack((x) => { pa = x; start!.say('Writing the soundtrack'); show(); }),
  ]);
  if (still !== null) {
    start.close();
    document.body.classList.add('playing');
    demo.seekRender(Number(still), ctx.getCurrentTexture().createView(), gpu.canvasFormat);
    return;
  }

  const startBar = Number(q.get('bar') ?? 0);
  const loop = q.get('loop')?.split('-').map(Number);
  // Copying 288 seconds of sound takes a moment, so do it before the click.
  const buf = new AudioBuffer({ numberOfChannels: 2, length: Math.round(DURATION * SAMPLE_RATE), sampleRate: SAMPLE_RATE });
  if (sound) {
    buf.copyToChannel(sound.left as Float32Array<ArrayBuffer>, 0);
    buf.copyToChannel(sound.right as Float32Array<ArrayBuffer>, 1);
  }
  void start.ready().then(() => {
    if (!q.has('debug')) void document.documentElement.requestFullscreen?.().catch(() => {});
    document.body.classList.add('playing');
    start!.launch();
    const ac = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'playback' });
    let node: AudioBufferSourceNode | undefined;
    let base = 0; // audio clock time at which song time is `from`
    let from = 0;
    const a = loop ? loop[0] * BAR : 0;
    const b = loop ? (loop[1] + 1) * BAR : DURATION;
    const playFrom = (t: number) => {
      node?.stop();
      node = ac.createBufferSource();
      node.buffer = buf;
      node.loop = true;
      node.loopStart = a;
      node.loopEnd = b;
      node.connect(ac.destination);
      base = ac.currentTime + 0.06;
      from = t;
      node.start(base, t);
      demo.renderer.resetHistory();
    };
    // From the top, the last bar of the song leads in.
    let leading = !loop && startBar === 0;
    playFrom(loop ? a : leading ? DURATION - LEAD : startBar * BAR);
    if (!leading) start!.close();
    let paused: number | null = null;
    /** What the listener is hearing right now. */
    const songTime = (): number => {
      if (paused !== null) return paused;
      const latency = ac.outputLatency || ac.baseLatency || 0;
      let t = from + (ac.currentTime - base - latency);
      if (t < from) t = Math.max(t, from - 0.06);
      if (t >= b) t = a + ((t - a) % (b - a));
      return Math.max(0, t);
    };
    const seek = (t: number) => {
      const u = Math.min(DURATION - 0.01, Math.max(0, t));
      if (paused !== null) {
        paused = u;
        demo.seekRender(u, ctx.getCurrentTexture().createView(), gpu.canvasFormat);
      } else playFrom(u);
    };
    const toggle = () => {
      if (paused === null) {
        paused = songTime();
        node?.stop();
        node = undefined;
      } else {
        const t = paused;
        paused = null;
        playFrom(t);
      }
    };
    const panel = q.has('debug') ? new DebugPanel(gpu, demo, songTime, seek) : null;
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === ' ') toggle();
      else if (e.key === 'ArrowRight') seek(songTime() + BAR * (e.shiftKey ? 4 : 1));
      else if (e.key === 'ArrowLeft') seek(songTime() - BAR * (e.shiftKey ? 4 : 1));
      else if (e.key === 'f') void document.documentElement.requestFullscreen?.();
      else return;
      e.preventDefault();
    });
    let last = -1;
    const frame = () => {
      if (lost) return;
      const t = songTime();
      if (leading && t < DURATION - LEAD - 0.1) {
        leading = false;
        start!.close();
      }
      if (leading) start!.lead(t);
      else if (t !== last) {
        demo.render(t, ctx.getCurrentTexture().createView(), gpu.canvasFormat);
        demo.renderer.pollTiming();
      }
      last = t;
      panel?.update(t);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

boot().catch((e) => {
  labFailed(e);
  start?.fail(e instanceof NoWebGpuError
    ? 'This demo needs WebGPU, and this browser does not offer it. A current desktop version of Chrome, Edge or Safari will work.'
    : `Something went wrong while loading: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
});
