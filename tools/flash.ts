// Flash check for a range of bars: node tools/flash.ts --bars 152-178 [--jobs 4]
// The range is split between several browsers, then analyzed as one piece.
import { Page } from './browser.ts';
import { GRID, analyzeFlashes } from '../tests/flash.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].slice(2), process.argv[i + 1]);
const [a, b] = (args.get('bars') ?? '0-192').split('-').map(Number);
const from = Math.round(a * 90);
const total = Math.round((b - a) * 90);
const all = new Uint8Array(total * GRID * 2);
const jobs = Math.max(1, Math.min(Number(args.get('jobs') ?? 4), Math.ceil(total / 300)));
await Promise.all(Array.from({ length: jobs }, async (_, j) => {
  const k0 = Math.round((total * j) / jobs);
  const k1 = Math.round((total * (j + 1)) / jobs);
  const page = await Page.open('/index.html?harness=1' + (args.get('query') ? '&' + args.get('query') : ''));
  try {
    await page.ready();
    for (let k = k0; k < k1; k += 60) {
      const n = Math.min(60, k1 - k);
      all.set(Buffer.from(await page.eval<string>(`lab.luma(${from + k}, ${n}, ${k === k0})`), 'base64'), k * GRID * 2);
    }
  } finally {
    await page.close();
  }
}));
const r = analyzeFlashes(all, total);
const at = (k: number) => ((from + k) / 90).toFixed(2);
console.log(`flashes per second, large regions: ${r.flashes} at bar ${at(r.flashesAt)} (limit 3)   red: ${r.redFlashes} at bar ${at(r.redAt)}`);
console.log('  ' + r.perSecond.map((x, i) => `${(a + i / 1.5).toFixed(1)}:${x}`).join(' '));
console.log(`advisory, busiest cells: ${(r.local * 100).toFixed(0)}% of the frame at bar ${at(r.localAt)}`);
console.log('  ' + r.localPerSecond.map((x, i) => `${(a + i / 1.5).toFixed(1)}:${Math.round(x * 100)}`).join(' '));
process.exit(r.flashes > 3 || r.redFlashes > 3 ? 1 : 0);
