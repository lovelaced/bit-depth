// Numbers to mix by, since the machine writing this cannot hear.
//   node tools/audio-look.ts           octave-band balance, crest and width for each stretch
//   node tools/audio-look.ts --buses   level of each bus per eight bars
import { readFileSync } from 'node:fs';
import { BUSES } from '../src/audio/jobs.ts';
import { FADERS } from '../src/audio/master.ts';
import { renderSoundtrackNode } from '../src/audio/render-node.ts';
import { Svf } from '../src/audio/dsp.ts';
import { BAR_SAMPLES } from '../src/timeline.ts';

const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
if (process.argv.includes('--buses')) {
  const s = await renderSoundtrackNode();
  console.log('bars'.padEnd(8) + BUSES.map((b) => b.padStart(8)).join(''));
  for (let b = 0; b < 192; b += 8) {
    const row = BUSES.map((name) => {
      if (name === 'beeper') return '       ';
      let e = 0;
      for (let i = b * 180; i < (b + 8) * 180; i++) e += s.envelopes[name][i] ** 2;
      const v = 10 * Math.log10(e / 1440 + 1e-12) + FADERS[name];
      return (v < -70 ? '.' : v.toFixed(0)).padStart(8);
    });
    console.log(`${b}-${b + 7}`.padEnd(8) + row.join(''));
  }
} else {
  const wav = readFileSync('soundtrack.wav');
  const n = (wav.length - 44) / 6;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = wav.readIntLE(44 + i * 6, 3) / 8388608; R[i] = wav.readIntLE(47 + i * 6, 3) / 8388608; }
  console.log('bars'.padEnd(9) + BANDS.map((b) => String(b).padStart(6)).join('') + '   crest  width');
  const cuts = [0, 4, 16, 24, 32, 33, 40, 48, 56, 64, 66, 68, 72, 80, 82.5, 85, 87.5, 92, 96, 102, 104, 108, 116, 120, 124, 128, 134, 138, 140, 142, 144, 148, 152, 156, 160, 164, 168, 172, 176, 178, 184, 190, 192];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = Math.round(cuts[k] * BAR_SAMPLES), b = Math.round(cuts[k + 1] * BAR_SAMPLES);
    let pk = 0, ms = 0, sd = 0;
    for (let i = a; i < b; i++) { const m = (L[i] + R[i]) / 2; ms += m * m; sd += ((L[i] - R[i]) / 2) ** 2; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
    const row = BANDS.map((hz) => {
      const f = new Svf(hz, 1.41), g = new Svf(hz, 1.41);
      let e = 0;
      for (let i = a; i < b; i++) { f.run((L[i] + R[i]) / 2); const x = f.bp / 1.41; g.run(x); e += (g.bp / 1.41) ** 2; }
      return (10 * Math.log10(e / (b - a) + 1e-12)).toFixed(0).padStart(6);
    });
    console.log(`${cuts[k]}-${cuts[k + 1]}`.padEnd(9) + row.join('') + `  ${(20 * Math.log10(pk / Math.sqrt((ms + sd) / (b - a)))).toFixed(1).padStart(6)} ${(10 * Math.log10((sd + 1e-12) / ms)).toFixed(0).padStart(6)}`);
  }
}
