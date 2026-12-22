// Render stills and contact sheets on the real GPU.
//   node tools/shot.ts --page /labs/ship.html --t 1.5,3 --size 960x540 --out shots/ship.png
//   node tools/shot.ts --bars 104-108 --n 16 --cols 4 --size 480x270 --out shots/boss.png
// Without --page it uses the full demo. --bar 12.5 is shorthand for one time in bars.
// --query "quality=low&calm=1" adds URL options. --eval "expr" prints a value from the page.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Page } from './browser.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args.set(a.slice(2), process.argv[i + 1]?.startsWith('--') || i + 1 >= process.argv.length ? '1' : process.argv[++i]);
}
const BAR = 1.5;
const [w, h] = (args.get('size') ?? '960x540').split('x').map(Number);
const out = args.get('out') ?? 'shots/shot.png';
let ts: number[] = (args.get('t') ?? '').split(',').filter(Boolean).map(Number);
if (args.has('bar')) ts = args.get('bar')!.split(',').map((b) => Number(b) * BAR);
if (args.has('bars')) {
  const [a, b] = args.get('bars')!.split('-').map(Number);
  const n = Number(args.get('n') ?? 16);
  ts = Array.from({ length: n }, (_, i) => (a + ((b - a) * i) / n) * BAR);
}
if (!ts.length && !args.has('eval')) ts = [0];

const q = args.get('query') ? '&' + args.get('query') : '';
const path = (args.get('page') ?? '/index.html') + '?harness=1' + q;
const page = await Page.open(path);
let code = 0;
try {
  await page.ready();
  if (args.has('eval')) console.log(JSON.stringify(await page.eval(args.get('eval')!), null, 1));
  if (ts.length) {
    const t0 = Date.now();
    const b64 = ts.length === 1
      ? await page.eval<string>(`lab.shot(${ts[0]},${w},${h})`)
      : await page.eval<string>(`lab.sheet(${JSON.stringify(ts)},${w},${h},${args.get('cols') ?? Math.min(4, ts.length)})`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(b64, 'base64'));
    console.log(`${out}  ${ts.length} frame(s) in ${Date.now() - t0} ms`);
  }
} catch (e) {
  code = 1;
  console.error(e instanceof Error ? e.message : e);
}
const errs = await page.gpuErrors().catch(() => []);
if (errs.length) {
  code = 1;
  console.error('GPU errors:\n' + [...new Set(errs)].slice(0, 6).join('\n---\n'));
}
const noise = page.logs.filter((l) => !l.startsWith('[debug]') && !l.includes('[webgpu]') && !l.includes('[vite]'));
if (noise.length) console.log(noise.slice(0, 30).join('\n'));
await page.close();
process.exit(code);
