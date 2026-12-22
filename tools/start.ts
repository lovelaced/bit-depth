// Photographs the start screen: loading, ready, pointer moved, and the launch.
//   node tools/start.ts [--window 1728x972] [--query a=b] [--out shots/start] [--shots loading,ready,...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { Page } from './browser.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].slice(2), process.argv[i + 1]);
const [width, height] = (args.get('window') ?? '1728x972').split('x').map(Number);
const out = args.get('out') ?? 'shots/start';
mkdirSync('shots', { recursive: true });
const page = await Page.open('/index.html?' + (args.get('query') ?? ''), { width, height });
const t0 = Date.now();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = async (name: string) => {
  const at = Date.now() - t0;
  const r = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}-${String(n++).padStart(2, '0')}-${name}.png`, Buffer.from(r.data, 'base64'));
  console.log(`${name} at ${at} ms`);
};
const ready = () => page.eval<boolean>(`!document.getElementById('start').disabled || document.getElementById('start').hidden`).catch(() => false);
for (let i = 0; i < 40 && !(await ready()); i++) {
  await shot('loading');
  await wait(Number(args.get('every') ?? 350));
}
while (!(await ready())) await wait(100);
await wait(1500);
await shot('ready');
console.log(await page.eval<string>(`document.getElementById('status').textContent + ' | ' + document.getElementById('about').textContent`));
await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width * 0.72, y: height * 0.3 });
await wait(900);
await shot('pointer');
if (args.get('launch') !== 'no') {
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: width * 0.5, y: height * 0.5, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: width * 0.5, y: height * 0.5, button: 'left', clickCount: 1 });
  for (let i = 0; i < 9; i++) {
    await shot('launch');
    await wait(170);
  }
}
const bad = [...page.logs.filter((l) => /^\[(exception|error)\]/.test(l)), ...(await page.gpuErrors())];
if (bad.length) console.log(bad.slice(0, 8).join('\n'));
await page.close();
process.exit(bad.length ? 1 : 0);
