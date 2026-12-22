// Opens the real page, clicks start and lets it play. Checks that it runs, keeps time and creates nothing late.
//   node tools/playtest.ts --query "loop=152-177" --seconds 12 [--window 1600x900]
import { mkdirSync, writeFileSync } from 'node:fs';
import { Page } from './browser.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].slice(2), process.argv[i + 1]);
const page = await Page.open('/index.html?debug=1&' + (args.get('query') ?? ''), { width: Number((args.get('window') ?? '1600x900').split('x')[0]), height: Number((args.get('window') ?? '1600x900').split('x')[1]) });
const t0 = Date.now();
let ready = '';
while (Date.now() - t0 < 60000) {
  ready = await page.eval<string>(`document.getElementById('start').disabled ? '' : document.getElementById('status').textContent`).catch(() => '');
  if (ready || page.logs.some((l) => l.startsWith('[exception]') || l.startsWith('[error]'))) break;
  await new Promise((r) => setTimeout(r, 100));
}
console.log(`start screen: "${ready}" after ${Date.now() - t0} ms`);
const shot = async (name: string) => {
  const r = await page.send('Page.captureScreenshot', { format: 'png' });
  mkdirSync('shots', { recursive: true });
  writeFileSync(`shots/${name}.png`, Buffer.from(r.data, 'base64'));
};
await shot('boot');
await page.eval(`document.getElementById('start').click()`);
const secs = Number(args.get('seconds') ?? 10);
let text = '';
for (let i = 0; i < 4; i++) {
  await new Promise((r) => setTimeout(r, (secs * 250)));
  text = await page.eval<string>(`document.querySelector('#debug > div')?.textContent ?? 'no panel'`);
  console.log(text);
}
await shot('playing');
const bad = [...page.logs.filter((l) => /^\[(exception|error)\]/.test(l)), ...(await page.gpuErrors())];
if (bad.length) console.log(bad.slice(0, 8).join('\n'));
await page.close();
process.exit(bad.length || !/late resources 0$/.test(text) ? 1 : 0);
