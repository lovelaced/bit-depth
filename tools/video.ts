// Record a range of bars to an MP4 with sound.
//   node tools/video.ts --bars 152-178 --size 1920x1080 --out shots/escape.mp4 [--crf 18] [--jobs 4]
// Needs ffmpeg and soundtrack.wav (npm run wav).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Page } from './browser.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].slice(2), process.argv[i + 1]);
const [a, b] = args.get('bars')!.split('-').map(Number);
const [w, h] = (args.get('size') ?? '1920x1080').split('x').map(Number);
const out = args.get('out') ?? 'shots/video.mp4';
const from = Math.round(a * 90);
const total = Math.round((b - a) * 90);
const jobs = Math.max(1, Math.min(Number(args.get('jobs') ?? 4), Math.ceil(total / 240)));
const dir = mkdtempSync(join(tmpdir(), 'lco-video-'));
const t0 = Date.now();

const ffmpeg = (a: string[], stdin: 'pipe' | 'ignore') => spawn('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: [stdin, 'inherit', 'inherit'] });
const done = (p: ChildProcess) => new Promise<void>((res, rej) => p.once('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited with ${c}`)))));

// Each browser records its own stretch, then the pieces are joined without re-encoding.
const pieces = await Promise.all(Array.from({ length: jobs }, async (_, j) => {
  const k0 = Math.round((total * j) / jobs);
  const k1 = Math.round((total * (j + 1)) / jobs);
  const file = join(dir, `${j}.mp4`);
  const page = await Page.open('/index.html?harness=1' + (args.get('query') ? '&' + args.get('query') : ''));
  await page.ready();
  const ff = ffmpeg([
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', '60', '-i', '-',
    ...(args.has('vf') ? ['-vf', args.get('vf')!] : []),
    '-c:v', 'libx264', '-preset', args.get('preset') ?? 'fast', '-crf', args.get('crf') ?? '18', '-pix_fmt', args.get('pix') ?? 'yuv420p', file,
  ], 'pipe');
  const end = done(ff);
  for (let k = k0; k < k1; k += 6) {
    const parts = await page.eval<string[]>(`lab.frames(${from + k}, ${Math.min(6, k1 - k)}, ${w}, ${h}, ${k === k0})`);
    for (const p of parts) if (!ff.stdin!.write(Buffer.from(p, 'base64'))) await new Promise((r) => ff.stdin!.once('drain', r));
  }
  ff.stdin!.end();
  await end;
  await page.close();
  return file;
}));
writeFileSync(join(dir, 'list.txt'), pieces.map((f) => `file '${f}'`).join('\n'));
const sound = existsSync('soundtrack.wav');
await done(ffmpeg([
  '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'),
  ...(sound ? ['-ss', String(a * 1.5), '-t', String((b - a) * 1.5), '-i', 'soundtrack.wav', '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '256k'] : []),
  '-c:v', 'copy', '-movflags', '+faststart', out,
], 'ignore'));
rmSync(dir, { recursive: true, force: true });
console.log(`${out}  ${total} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s${sound ? '' : '  (no soundtrack.wav, silent)'}`);
process.exit(0);
