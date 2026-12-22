// Soundtrack acceptance tests. Renders the real mix in Node and measures it.
import { BEEP_FROM, BEEP_LEN, beeperBits } from '../src/audio/bus/beeper.ts';
import { Svf } from '../src/audio/dsp.ts';
import { integrated, truePeak } from '../src/audio/loudness.ts';
import { renderSoundtrackNode } from '../src/audio/render-node.ts';
import { FX, score } from '../src/score/index.ts';
import { markers } from '../src/score/markers.ts';
import { song } from '../src/score/song.ts';
import { BAR_SAMPLES, SAMPLE_RATE, TOTAL_SAMPLES } from '../src/timeline.ts';

export interface Result { name: string; pass: boolean; detail: string }

/** FNV-1a over the sample bits. Two renders must agree on every one. */
function digest(...xs: Float32Array[]): string {
  let h = 0x811c9dc5;
  for (const x of xs) { const u = new Uint32Array(x.buffer, x.byteOffset, x.length); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); }
  return (h >>> 0).toString(16);
}

export async function run(): Promise<Result[]> {
  const out: Result[] = [];
  const add = (name: string, pass: boolean, detail: string): void => { out.push({ name, pass, detail }); };
  const t0 = performance.now();
  const { left: L, right: R, envelopes } = await renderSoundtrackNode();
  const took = (performance.now() - t0) / 1000;
  const cut = (a: number, b: number): [Float32Array, Float32Array] => [L.subarray(Math.round(a * BAR_SAMPLES), Math.round(b * BAR_SAMPLES)), R.subarray(Math.round(a * BAR_SAMPLES), Math.round(b * BAR_SAMPLES))];

  add('Audio length', L.length === 13824000 && R.length === 13824000, `${L.length} samples per channel`);
  add('No invalid samples', L.every(Number.isFinite) && R.every(Number.isFinite), 'every sample is a finite number');
  add('Render time', took <= 15, `${took.toFixed(1)} s on this machine (limit 15 s)`);

  const lufs = integrated(L, R);
  add('Integrated loudness', Math.abs(lufs + 11) <= 1, `${lufs.toFixed(2)} LUFS (target -11 +/- 1)`);
  const tp = truePeak(L, R);
  add('True peak', tp <= -1, `${tp.toFixed(2)} dBTP (limit -1)`);
  const quiet = integrated(...cut(96, 102));
  const boss = integrated(...cut(104, 152));
  add('Reactor is quiet', boss - quiet >= 15, `bars 96-101 at ${quiet.toFixed(1)} LUFS, boss at ${boss.toFixed(1)}: ${(boss - quiet).toFixed(1)} LU apart (needs 15)`);
  const [zl, zr] = cut(103.25, 104);
  add('Silence in bar 103', zl.every((x) => x === 0) && zr.every((x) => x === 0), 'digital zero from beat 2 to the end of the bar');

  // Low end in mono: side energy under 100 Hz against mid energy under 100 Hz.
  let mid = 0, side = 0;
  const f = [new Svf(80, 0.54), new Svf(80, 1.31), new Svf(80, 0.54), new Svf(80, 1.31)];
  for (let i = 0; i < L.length; i++) {
    mid += f[1].run(f[0].run((L[i] + R[i]) / 2)) ** 2;
    side += f[3].run(f[2].run((L[i] - R[i]) / 2)) ** 2;
  }
  const ratio = 10 * Math.log10(side / mid);
  add('Mono below 100 Hz', ratio < -20, `side signal is ${ratio.toFixed(1)} dB relative to mid (needs -20)`);

  const bits = beeperBits();
  const values = new Set(bits);
  add('1-bit audio', values.size === 2 && bits.length === BEEP_LEN * 4, `bars 172-175 use ${values.size} values before the output filter`);
  let mono = true;
  for (let i = BEEP_FROM; i < BEEP_FROM + BEEP_LEN; i++) if (L[i] !== R[i]) { mono = false; break; }
  add('Beeper is one speaker', mono, 'left and right are identical in bars 172-175');

  // The jump across the loop point should look like any other pair of neighboring samples.
  let typical = 0;
  for (const c of [L, R]) for (let i = 1; i < 4800; i++) typical = Math.max(typical, Math.abs(c[i] - c[i - 1]), Math.abs(c[c.length - i] - c[c.length - i - 1]));
  const jump = Math.max(Math.abs(L[0] - L[L.length - 1]), Math.abs(R[0] - R[R.length - 1]));
  add('Loop join', jump <= typical, `step across the loop ${jump.toExponential(1)}, largest nearby step ${typical.toExponential(1)}`);
  const head = integrated(L.subarray(0, 48000), R.subarray(0, 48000));
  const tail = integrated(L.subarray(TOTAL_SAMPLES - 48000), R.subarray(TOTAL_SAMPLES - 48000));
  add('Loop level', Math.abs(head - tail) < 3, `last second ${tail.toFixed(1)} LUFS, first second ${head.toFixed(1)} LUFS`);

  let off = 0;
  let events = 0;
  for (const lane of Object.values(score.lanes)) for (const e of lane.events) { events++; if (Math.abs(e.t * SAMPLE_RATE - Math.round(e.t * SAMPLE_RATE)) > 1e-4) off++; }
  add('Events on whole samples', off === 0, `${events} events, ${off} off the sample grid`);
  const bright = new Set([4, 6]);
  const early = [...song.acids, ...song.subs, ...song.leads, ...song.chords, ...song.beeps, ...song.fx.map((e) => ({ t: e.t, note: e.note ?? 0 }))]
    .filter((e) => e.t < 176 * 1.5 && e.note > 0 && (bright.has(e.note % 12) || ('to' in e && bright.has(Number(e.to) % 12))));
  add('Resolution is saved for bar 176', early.length === 0, `${early.length} E or F sharp notes before the exit`);
  // Every pickup and access door on the timeline must be heard on its marker.
  const fxAt = (t: number, id: number): boolean => score.lanes.fx.events.some((e) => Math.abs(e.t - t) < 1e-6 && e.value === id);
  const missing = [
    ...markers('pickup').filter((k) => !fxAt(k.bar * 1.5, FX.pickup + k.value)),
    ...markers('door').filter((k) => k.value > 1 && !(fxAt(k.bar * 1.5, FX.accessDoor + k.value) && fxAt(k.bar * 1.5 - 0.1875, FX.accessLock + k.value))),
  ];
  add('Pickups and access doors', missing.length === 0, `${markers('pickup').length} pickups and ${markers('door').filter((k) => k.value > 1).length} access doors, ${missing.length} without a sound`);
  add('Envelopes', Object.values(envelopes).every((e) => e.length >= 720), `${Object.keys(envelopes).length} buses at 120 values per second`);

  const again = await renderSoundtrackNode(4);
  const a = digest(L, R), b = digest(again.left, again.right);
  add('Deterministic', a === b, `two renders with different worker counts: ${a} and ${b}`);
  return out;
}

if (import.meta.main ?? process.argv[1]?.endsWith('tests/audio.ts')) {
  const rs = await run();
  for (const r of rs) console.log(`${r.pass ? 'pass' : 'FAIL'}  ${r.name.padEnd(34)} ${r.detail}`);
  process.exit(rs.every((r) => r.pass) ? 0 : 1);
}
