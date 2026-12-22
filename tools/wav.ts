// Render the soundtrack to soundtrack.wav and print measurements.
//   node tools/wav.ts [--cores 8] [--out soundtrack.wav] [--bits 24]
import { writeFileSync } from 'node:fs';
import { renderSoundtrackNode } from '../src/audio/render-node.ts';
import { integrated, truePeak } from '../src/audio/loudness.ts';
import { BAR_SAMPLES, SAMPLE_RATE, SCENES } from '../src/timeline.ts';

const arg = (k: string, d: string): string => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const t0 = performance.now();
const s = await renderSoundtrackNode(arg('cores', '') ? Number(arg('cores', '')) : undefined);
const took = (performance.now() - t0) / 1000;
const n = s.left.length;
const bytes = Number(arg('bits', '24')) / 8;
const wav = Buffer.alloc(44 + n * 2 * bytes);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2 * bytes, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(SAMPLE_RATE, 24); wav.writeUInt32LE(SAMPLE_RATE * 2 * bytes, 28);
wav.writeUInt16LE(2 * bytes, 32); wav.writeUInt16LE(8 * bytes, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2 * bytes, 40);
const full = 2 ** (8 * bytes - 1) - 1;
for (let i = 0; i < n; i++) {
  wav.writeIntLE(Math.round(s.left[i] * full), 44 + i * 2 * bytes, bytes);
  wav.writeIntLE(Math.round(s.right[i] * full), 44 + (i * 2 + 1) * bytes, bytes);
}
const out = arg('out', 'soundtrack.wav');
writeFileSync(out, wav);

const part = (a: number, b: number): [Float32Array, Float32Array] => [s.left.subarray(a * BAR_SAMPLES, b * BAR_SAMPLES), s.right.subarray(a * BAR_SAMPLES, b * BAR_SAMPLES)];
const row = (name: string, a: number, b: number): void => {
  const [l, r] = part(a, b);
  let mid = 0, side = 0;
  for (let i = 0; i < l.length; i++) { mid += (l[i] + r[i]) ** 2; side += (l[i] - r[i]) ** 2; }
  console.log(`${name.padEnd(30)} ${integrated(l, r).toFixed(1).padStart(6)} LUFS  ${truePeak(l, r).toFixed(1).padStart(5)} dBTP  width ${(10 * Math.log10((side + 1e-12) / (mid + 1e-12))).toFixed(1)} dB`);
};
console.log(`${out}: ${n} samples per channel, rendered in ${took.toFixed(1)} s`);
row('Whole demo', 0, 192);
for (const x of SCENES) row(`${x.id}. ${x.name} (${x.start}-${x.end - 1})`, x.start, x.end);
for (const [name, a, b] of [['Reactor hum', 96, 102], ['Boss: color', 108, 115], ['Boss: texture', 116, 124], ['Boss: storms', 124, 128], ['Boss: geometry', 128, 134], ['Boss: frozen', 135, 137], ['Boss: slam', 138, 140], ['Boss: stripped', 144, 148], ['Escape 16-bit', 152, 156], ['Escape 12-bit', 156, 160], ['Escape 8-bit', 160, 164], ['Escape 4-bit', 164, 168], ['Escape 2-bit', 168, 172], ['Escape 1-bit', 172, 176], ['Exit opening', 176, 178]] as const) row(name, a, b);
