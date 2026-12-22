import { requestGpu, NoWebGpuError } from './gpu/device.ts';
import type { Gpu } from './gpu/device.ts';
import { labFailed, registerLab } from './gpu/labkit.ts';
import { blobToBase64, readTexture } from './gpu/readback.ts';
import { renderSoundtrack } from './audio/render.ts';
import { Demo } from './demo.ts';
import type { DemoOptions } from './demo.ts';
import { BAR, DURATION, SAMPLE_RATE } from './timeline.ts';
import { TITLE } from './credits.ts';
import { DebugPanel } from './ui/debug.ts';
import { drawTitle } from './ui/title.ts';

const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
const options = (): DemoOptions => ({
  calm: q.has('calm') || $<HTMLInputElement>('calm').checked,
  quality: (['low', 'medium', 'high'].includes(q.get('quality') ?? '') ? q.get('quality') : 'high') as DemoOptions['quality'],
  rawIndex: q.get('debug') === 'indices',
  skipExit: q.has('noexit'),
  tolerant: q.has('harness'),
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

function fit(w: number, h: number): void {
  const k = Math.min(innerWidth / w, innerHeight / h);
  canvas.style.width = `${w * k}px`;
  canvas.style.height = `${h * k}px`;
}

function say(text: string): void {
  $('status').textContent = text;
}
function progress(x: number): void {
  ($('bar').firstElementChild as HTMLElement).style.width = `${Math.round(x * 100)}%`;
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
    /**
     * Play k0..k0+n at 60 fps and return, per frame, relative luminance on a 32x18 grid (0..255, linear)
     * followed by the share of saturated red in each cell.
     */
    async luma(k0: number, n: number, first: boolean) {
      const { demo, out } = await get(960, 540);
      const lin = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
      const res = new Uint8Array(n * 32 * 18 * 2);
      for (let k = 0; k < n; k++) {
        const t = (k0 + k) / 60 + 1e-5;
        if (first && k === 0) demo.seekRender(t, out.createView(), 'rgba8unorm');
        else demo.render(t, out.createView(), 'rgba8unorm');
        const { data } = await readTexture(gpu, out);
        const sum = new Float32Array(576);
        const red = new Float32Array(576);
        for (let y = 0; y < 540; y += 2) {
          const cy = Math.floor(y / 30) * 32;
          for (let x = (y >> 1) & 1; x < 960; x += 2) {
            const o = (y * 960 + x) * 4;
            const R = lin[data[o]], G = lin[data[o + 1]], B = lin[data[o + 2]];
            const c = cy + Math.floor(x / 30);
            sum[c] += 0.2126 * R + 0.7152 * G + 0.0722 * B;
            if (R / (R + G + B + 1e-4) >= 0.8 && R > 0.1) red[c]++;
          }
        }
        for (let c = 0; c < 576; c++) {
          res[(k * 2) * 576 + c] = Math.round((sum[c] / 225) * 255);
          res[(k * 2 + 1) * 576 + c] = Math.round((red[c] / 225) * 255);
        }
      }
      return blobToBase64(new Blob([res]));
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

async function boot(): Promise<void> {
  drawTitle($('title'), TITLE);
  let lost = false;
  const gpu = await requestGpu((why) => {
    lost = true;
    document.body.classList.remove('playing');
    say(`The graphics device stopped responding. Reload the page to start again. (${why})`);
    $('start').hidden = true;
  });
  if (q.has('harness')) return harness(gpu);

  const [w, h] = outputSize();
  canvas.width = w;
  canvas.height = h;
  fit(w, h);
  addEventListener('resize', () => fit(w, h));
  const ctx = canvas.getContext('webgpu')!;
  ctx.configure({ device: gpu.device, format: gpu.canvasFormat });

  let pg = 0;
  let pa = 0;
  const show = () => progress(pg * 0.35 + pa * 0.65);
  const silent = q.has('still') || q.has('mute');
  const [demo, sound] = await Promise.all([
    Demo.create(gpu, w, h, options(), [gpu.canvasFormat], (a, b) => { pg = a / b; show(); }),
    silent ? null : renderSoundtrack((x) => { pa = x; say('Writing the soundtrack'); show(); }),
  ]);
  progress(1);
  // Draw a few moments from every scene so the first real frame of each is not the slow one.
  for (const b of [1, 20, 45, 60, 66, 76, 90, 98, 110, 130, 146, 154, 173, 178, 188]) demo.render(b * BAR, ctx.getCurrentTexture().createView(), gpu.canvasFormat);
  await gpu.queue.onSubmittedWorkDone();
  demo.renderer.resetHistory();
  gpu.late.sealed = true;

  const still = q.get('still');
  if (still !== null) {
    document.body.classList.add('playing');
    demo.seekRender(Number(still), ctx.getCurrentTexture().createView(), gpu.canvasFormat);
    return;
  }

  const startBar = Number(q.get('bar') ?? 0);
  const loop = q.get('loop')?.split('-').map(Number);
  say('Ready');
  const btn = $<HTMLButtonElement>('start');
  btn.disabled = false;
  btn.focus();
  $('calm').addEventListener('change', () => { demo.opts.calm = options().calm; demo.ctx.calm = demo.opts.calm; });

  btn.addEventListener('click', () => {
    if (!q.has('debug')) void document.documentElement.requestFullscreen?.().catch(() => {});
    document.body.classList.add('playing');
    const ac = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'playback' });
    const buf = ac.createBuffer(2, Math.round(DURATION * SAMPLE_RATE), SAMPLE_RATE);
    if (sound) {
      buf.copyToChannel(sound.left as Float32Array<ArrayBuffer>, 0);
      buf.copyToChannel(sound.right as Float32Array<ArrayBuffer>, 1);
    }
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
    playFrom(loop ? a : startBar * BAR);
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
      if (t !== last) {
        demo.render(t, ctx.getCurrentTexture().createView(), gpu.canvasFormat);
        demo.renderer.pollTiming();
      }
      last = t;
      panel?.update(t);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, { once: true });
}

boot().catch((e) => {
  labFailed(e);
  if (e instanceof NoWebGpuError) {
    say('This demo needs WebGPU, and this browser does not offer it. A current desktop version of Chrome, Edge or Safari will work.');
  } else say(`Something went wrong while loading: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
  $('bar').hidden = true;
  $('start').hidden = true;
});
