import { requestGpu, NoWebGpuError } from './gpu/device.ts';
import type { Gpu } from './gpu/device.ts';
import { labFailed, registerLab } from './gpu/labkit.ts';
import { readTexture } from './gpu/readback.ts';
import { renderSoundtrack } from './audio/render.ts';
import { Demo } from './demo.ts';
import type { DemoOptions } from './demo.ts';
import { BAR, DURATION, SAMPLE_RATE } from './timeline.ts';
import { DebugPanel } from './ui/debug.ts';

const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
const options = (): DemoOptions => ({
  calm: q.has('calm') || $<HTMLInputElement>('calm').checked,
  quality: (['low', 'medium', 'high'].includes(q.get('quality') ?? '') ? q.get('quality') : 'high') as DemoOptions['quality'],
  rawIndex: q.get('debug') === 'indices',
  skipExit: q.has('noexit'),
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
