// The acceptance tests from the brief (section 10).
//   npm test                          everything
//   node tests/run.ts flash colors    only these: audio colors seeking loop pipelines flash
//   node tests/run.ts --bars 152-177  only the picture tests that touch these bars
//   --jobs 5                          browsers to run side by side
import { Page } from '../tools/browser.ts';
import { run as audio, type Result } from './audio.ts';
import { GRID, analyzeFlashes } from './flash.ts';

const BAR = 1.5;
const args = new Map<string, string>();
const only: string[] = [];
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) args.set(process.argv[i].slice(2), process.argv[++i]);
  else only.push(process.argv[i]);
}
const wants = (name: string): boolean => only.length === 0 || only.includes(name);
const [from, to] = (args.get('bars') ?? '0-192').split('-').map(Number);
const inside = (bar: number): boolean => bar >= from && bar < to;
const started = Date.now();
const results: Result[] = [];
const add = (name: string, pass: boolean, detail: string): void => { results.push({ name, pass, detail }); };

type Job = (page: Page) => Promise<void>;
const jobs: Job[] = [];
const finish: (() => void)[] = [];

/** Colors allowed at a bar. Each escape stage has one beat to settle. */
const LIMITS: [number, number][] = [[0, 256], [156.25, 128], [160.25, 64], [164.25, 16], [168.25, 4], [172.25, 2]];
const limitAt = (bar: number): number => LIMITS.filter(([b]) => bar >= b).at(-1)![1];

if (wants('colors')) {
  const bars: number[] = [];
  for (let b = 0.37; b < 152; b += 1.63) bars.push(b);
  for (const [b] of LIMITS.slice(1)) bars.push(b + 0.01, b + 0.9, b + 1.8, b + 2.7, b + 3.45);
  for (const b of [152.4, 153.7, 155.2, 175.99]) bars.push(b);
  const list = bars.filter(inside).sort((x, y) => x - y);
  const worst = new Map<number, { n: number; bar: number }>();
  const over: string[] = [];
  for (let i = 0; i < list.length; i += 10) {
    const part = list.slice(i, i + 10);
    jobs.push(async (page) => {
      const r = await page.eval<[number, number][]>(`lab.palettes(${JSON.stringify(part.map((b) => b * BAR))})`);
      r.forEach((c, k) => {
        const lim = limitAt(part[k]);
        const n = Math.max(...c);
        if (n > (worst.get(lim)?.n ?? 0)) worst.set(lim, { n, bar: part[k] });
        if (n > lim) over.push(`${n} at bar ${part[k].toFixed(2)} (limit ${lim})`);
      });
    });
  }
  finish.push(() => add('Color count', over.length === 0 && worst.size > 0, over.length ? over.slice(0, 6).join(', ')
    : `${list.length} frames; most colors per palette: ${[...worst].sort((a, b) => b[0] - a[0]).map(([l, w]) => `${w.n} of ${l}`).join(', ')}`));
}

if (wants('seeking')) {
  const bars = [5.3, 20.6, 34.2, 45.1, 55.7, 62.4, 66.7, 71.8, 75.3, 81.2, 86.1, 90.4, 94.6, 100.3, 109.8, 118.4, 126.2, 133.7, 141.1, 147.3, 151.2, 153.6, 161.3, 169.2, 174.4, 178.3, 186.7].filter(inside);
  const got: { bar: number; d: number }[] = [];
  for (const bar of bars) jobs.push(async (page) => { got.push({ bar, d: await page.eval<number>(`lab.playVsJump(${bar * BAR}, 4)`) }); });
  finish.push(() => {
    got.sort((a, b) => b.d - a.d);
    const bad = got.filter((x) => x.d > 0.01);
    const some = got.filter((x) => x.d > 0);
    const show = (x: { bar: number; d: number }) => `${(x.d * 100).toFixed(2)}% at bar ${x.bar}`;
    add('Seeking', bad.length === 0 && got.length > 0, bad.length ? bad.slice(0, 6).map(show).join(', ')
      : `${got.length} moments, ${got.length - some.length} identical${some.length ? `, the rest up to ${show(some[0])} (limit 1%)` : ''}`);
  });
}

if (wants('loop') && inside(0) && inside(191)) {
  jobs.push(async (page) => {
    const [share, mean] = await page.eval<[number, number]>('lab.difference(287.9999, 0, 960, 540)');
    add('Loop picture', share <= 0.01, `${(share * 100).toFixed(2)}% of pixels differ between the last moment and the first, by ${mean.toFixed(2)} of 255 on average (limit 1%)`);
  });
}

if (wants('pipelines')) {
  jobs.push(async (page) => {
    const r = await page.eval<{ count: number; what: string[] }>('lab.late()');
    add('Pipelines', r.count === 0, r.count ? `${r.count} created late: ${[...new Set(r.what)].slice(0, 5).join(', ')}` : 'nothing created while drawing every beat of the demo');
  });
}

if (wants('flash')) {
  const k0 = Math.round(from * 90);
  const total = Math.round((to - from) * 90);
  const all = new Uint8Array(total * GRID * 2);
  for (let c = 0; c < total; c += 720) {
    jobs.push(async (page) => {
      const end = Math.min(total, c + 720);
      for (let k = c; k < end; k += 60) {
        const n = Math.min(60, end - k);
        all.set(Buffer.from(await page.eval<string>(`lab.luma(${k0 + k}, ${n}, ${k === c})`), 'base64'), k * GRID * 2);
      }
    });
  }
  finish.push(() => {
    const r = analyzeFlashes(all, total);
    const at = (k: number) => ((k0 + k) / 90).toFixed(1);
    const breaches = r.perSecond.map((n, i) => ({ n, bar: from + i / BAR })).filter((x) => x.n > 3);
    add('Flash safety', r.flashes <= 3 && r.redFlashes <= 3, `at most ${r.flashes} a second at bar ${at(r.flashesAt)}, saturated red ${r.redFlashes} (limit 3)`
      + (breaches.length ? `; over at bars ${breaches.slice(0, 8).map((x) => x.bar.toFixed(1)).join(', ')}` : ''));
  });
}

const query = args.get('query') ? '&' + args.get('query') : '';
const broken = new Set<string>();
async function browser(): Promise<void> {
  const page = await Page.open('/index.html?harness=1' + query);
  try {
    await page.ready();
    for (let job = jobs.shift(); job; job = jobs.shift()) await job(page);
    for (const e of await page.gpuErrors()) broken.add(e.split('\n')[0]);
    for (const l of page.logs) if (/failed to build|^\[(error|exception)\]/.test(l)) broken.add(l.split('\n')[0].slice(0, 200));
  } finally {
    await page.close();
  }
}
const pictures = jobs.length > 0;
const n = Math.min(jobs.length, Number(args.get('jobs') ?? 5));
const runs = await Promise.allSettled([
  ...Array.from({ length: n }, browser),
  wants('audio') ? audio().then((r) => { results.push(...r); }) : Promise.resolve(),
]);
for (const f of finish) f();
for (const r of runs) if (r.status === 'rejected') broken.add(String(r.reason).split('\n').slice(0, 2).join(' ').slice(0, 300));
if (pictures || broken.size) add('No errors', broken.size === 0, broken.size ? [...broken].slice(0, 5).join(' | ') : 'every scene builds, no WebGPU errors');

const wide = Math.max(...results.map((r) => r.name.length));
for (const r of results) console.log(`${r.pass ? 'pass' : 'FAIL'}  ${r.name.padEnd(wide)}  ${r.detail}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} of ${results.length} passed in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
