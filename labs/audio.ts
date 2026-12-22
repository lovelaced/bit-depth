import { integrated, truePeak } from '../src/audio/loudness.ts';
import { renderSoundtrack } from '../src/audio/render.ts';
import { score } from '../src/score/index.ts';
import { BAR, DURATION, SCENES } from '../src/timeline.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const MOMENTS: readonly (readonly [number, string])[] = [
  [0, 'Opening drone'], [9, 'Blue key and door'], [24, 'Acid enters alone'], [32, 'The wall breathes'], [38, 'Blackout'], [56, 'Two acid lines'],
  [64, 'Two worlds'], [80, 'Three rooms'], [92, 'Our ship powers up'], [101, 'One missile, then silence'], [104, 'The warship wakes'], [108, 'Shockwaves'],
  [116, 'The mix melts'], [128, 'Folded bars'], [134, 'Frozen blast'], [138, 'Slam'], [144, 'Hats and sub'], [150, 'Color drains'], [152, 'Escape, 16-bit'],
  [164, '4-bit'], [168, '2-bit'], [172, '1-bit'], [175, 'The last pixel, then color'], [188, 'Into the loop'],
];

try {
  const t0 = performance.now();
  const s = await renderSoundtrack((u) => { $('status').textContent = `Building the soundtrack: ${Math.round(u * 100)}%`; });
  const ms = performance.now() - t0;
  let hash = 0x811c9dc5;
  for (const x of [s.left, s.right]) { const u = new Uint32Array(x.buffer, x.byteOffset, x.length); for (let i = 0; i < u.length; i++) hash = Math.imul(hash ^ u[i], 0x01000193); }
  const info = { ms: Math.round(ms), samples: s.left.length, lufs: integrated(s.left, s.right), truePeak: truePeak(s.left, s.right), hash: (hash >>> 0).toString(16), cores: navigator.hardwareConcurrency };
  $('status').textContent = `Ready in ${(ms / 1000).toFixed(1)} s. ${info.lufs.toFixed(1)} LUFS, true peak ${info.truePeak.toFixed(1)} dBTP.`;

  const c = $<HTMLCanvasElement>('view');
  const g = c.getContext('2d')!;
  const names = Object.keys(s.envelopes) as (keyof typeof s.envelopes)[];
  const base = document.createElement('canvas');
  base.width = c.width; base.height = c.height;
  const b = base.getContext('2d')!;
  const rh = c.height / names.length;
  SCENES.forEach((x, i) => { b.fillStyle = i % 2 ? '#1b1613' : '#120f0d'; b.fillRect((x.start / 192) * c.width, 0, ((x.end - x.start) / 192) * c.width, c.height); });
  names.forEach((name, k) => {
    const e = s.envelopes[name];
    const beep = name === 'beeper';
    b.fillStyle = `hsl(${k * 36} 70% 60%)`;
    for (let x = 0; x < c.width; x++) {
      const at = beep ? ((x / c.width) * 192 - 172) * 180 : (x / c.width) * e.length;
      let m = 0;
      for (let i = 0; i < 18; i++) m = Math.max(m, e[Math.floor(at) + i] ?? 0);
      const h = Math.min(1, m * 1.6) * (rh - 6);
      b.fillRect(x, (k + 1) * rh - h - 2, 1, h);
    }
    b.fillStyle = '#e8dfd2'; b.font = '18px system-ui'; b.fillText(name, 8, k * rh + 20);
  });

  let ctx: AudioContext | undefined;
  let buf: AudioBuffer | undefined;
  let src: AudioBufferSourceNode | undefined;
  let start = 0, from = 0;
  const now = (): number => (src && ctx ? (from + ctx.currentTime - start) % DURATION : from);
  const stop = (): void => { from = now(); src?.stop(); src = undefined; $('play').textContent = 'Play'; $('play').classList.remove('on'); };
  const play = (t: number): void => {
    ctx ??= new AudioContext({ sampleRate: 48000 });
    if (!buf) { buf = ctx.createBuffer(2, s.left.length, 48000); buf.copyToChannel(s.left as Float32Array<ArrayBuffer>, 0); buf.copyToChannel(s.right as Float32Array<ArrayBuffer>, 1); }
    src?.stop();
    src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true; src.connect(ctx.destination);
    from = t; start = ctx.currentTime;
    src.start(0, t);
    $('play').textContent = 'Stop'; $('play').classList.add('on');
  };
  $<HTMLButtonElement>('play').disabled = false;
  $('play').onclick = () => (src ? stop() : play(from));
  c.onclick = (e) => play((e.offsetX / c.clientWidth) * DURATION);
  for (const [bar, name] of MOMENTS) {
    const el = document.createElement('button');
    el.textContent = `${bar}: ${name}`;
    el.onclick = () => play(bar * BAR);
    $('moments').append(el);
  }
  const draw = (): void => {
    const t = now();
    g.drawImage(base, 0, 0);
    g.fillStyle = '#fff';
    g.fillRect((t / DURATION) * c.width, 0, 2, c.height);
    const bar = t / BAR;
    const scene = SCENES.find((x) => bar >= x.start && bar < x.end);
    $('where').textContent = `Bar ${Math.floor(bar)}, beat ${Math.floor((bar % 1) * 4) + 1}. ${scene?.name ?? ''}`;
    requestAnimationFrame(draw);
  };
  draw();
  (globalThis as unknown as { lab: unknown }).lab = { info, events: Object.fromEntries(Object.entries(score.lanes).map(([k, v]) => [k, v.events.length])) };
} catch (e) {
  (globalThis as unknown as { labError: string }).labError = e instanceof Error ? `${e.message}\n${e.stack}` : String(e);
  $('status').textContent = 'The soundtrack could not be built. The browser console has the details.';
}
