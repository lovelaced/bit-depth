// Soundtrack acceptance tests. Renders the real mix in Node and measures it.
import { BEEP_FROM, BEEP_LEN, beeperBits } from '../src/audio/bus/beeper.ts';
import { renderDry } from '../src/audio/bus/weapons.ts';
import { Svf } from '../src/audio/dsp.ts';
import { integrated, truePeak } from '../src/audio/loudness.ts';
import { FADERS } from '../src/audio/master.ts';
import { renderSoundtrackNode } from '../src/audio/render-node.ts';
import { FX, score } from '../src/score/index.ts';
import { markers, type Marker } from '../src/score/markers.ts';
import { heardVel, song, type SongFx } from '../src/score/song.ts';
import { BAR_SAMPLES, SAMPLE_RATE, TOTAL_SAMPLES } from '../src/timeline.ts';

export interface Result { name: string; pass: boolean; detail: string }

/** FNV-1a over the sample bits. Two renders must agree on every one. */
function digest(...xs: Float32Array[]): string {
  let h = 0x811c9dc5;
  for (const x of xs) { const u = new Uint32Array(x.buffer, x.byteOffset, x.length); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); }
  return (h >>> 0).toString(16);
}

type Add = (name: string, pass: boolean, detail: string) => void;
const some = (list: string[]): string => (list.length ? `: ${list.slice(0, 5).join(', ')}` : '');
const rms = (x: Float32Array, y: Float32Array, from: number, to: number): number => {
  let e = 0;
  for (let i = from; i < to; i++) e += x[i] * x[i] + y[i] * y[i];
  return 10 * Math.log10(e / (2 * (to - from)) + 1e-12);
};

/** Every weapon on the marker list has to be written, on time, and make a sound of its own. */
function weaponTests(add: Add): void {
  /** What a marker must produce: how many shots, and when each one lands, in sixteenths. */
  const plan: Record<string, (m: Marker) => number[]> = {
    arm: () => [0], beam: () => [0], charge: () => [0], plasma: () => [0], plasmaburst: () => [0], watch: () => [0], slow: () => [0], target: () => [0], shotdown: () => [0], lock: () => [0],
    laser: (m) => Array.from({ length: Math.round(m.dur * 16) }, (_, i) => i),
    salvo: (m) => Array.from({ length: m.value }, (_, i) => (i * m.dur * 16) / m.value),
    // These three are played on other buses.
    eyes: () => [0], dive: () => [0], nest: () => [0],
  };
  /** Markers whose sound goes by another name. (`lock` was already the access doors.) */
  const alias: Record<string, string> = { lock: 'clamp' };
  const missing: string[] = [];
  const silent: string[] = [];
  const late: string[] = [];
  const off: string[] = [];
  let marks = 0, shots = 0;
  /** Loudest 50 ms of one event on its own, and how long it takes to be heard at all. */
  const solo = (e: SongFx, seconds: number): { level: number; delay: number } => {
    const n = Math.round(seconds * SAMPLE_RATE);
    const b = renderDry([e], Math.round(e.t * SAMPLE_RATE), n);
    let level = -120, delay = Infinity;
    for (let i = 0; i + 2400 <= n; i += 240) level = Math.max(level, rms(b.L, b.R, i, i + 2400));
    for (let i = 0; i < n; i++) if (Math.abs(b.L[i]) + Math.abs(b.R[i]) > 0.01) { delay = i / SAMPLE_RATE; break; }
    return { level, delay };
  };
  for (const [mark, when] of Object.entries(plan)) {
    const kind = alias[mark] ?? mark;
    const direct = !['eyes', 'dive', 'nest'].includes(kind);
    const list = markers(mark as Marker['kind']);
    if (!list.length) missing.push(`no ${mark} markers at all`);
    for (const m of list) {
      marks++;
      for (const step of when(m)) {
        shots++;
        const t = Math.round((m.bar * 16 + step) * 4500) / SAMPLE_RATE;
        const name = `${kind} at ${(t / 1.5).toFixed(3)}`;
        const e = song.fx.find((x) => x.kind === kind && Math.abs(x.t - t) < 1e-6);
        // Bullet time may delay a shot that starts inside it, never one that starts with it.
        const onLane = score.lanes.fx.events.some((x) => Math.abs(x.t - t) < 1e-6 && x.value === (FX as Record<string, number>)[kind]);
        if (!e || !onLane) { missing.push(name); continue; }
        if (!direct) continue;
        if (!e.direct) { late.push(`${name} would be folded with the bars`); continue; }
        const { level, delay } = solo(e, kind === 'charge' ? m.dur * 1.5 : 0.25);
        if (level < -40) silent.push(name);
        else if (kind !== 'charge' && delay > 0.005) late.push(`${name} by ${(delay * 1000).toFixed(0)} ms`);
        else if (kind !== 'charge' && !(Math.abs(heardVel(level) - (e.heard ?? e.vel)) <= 0.15)) off.push(`${name} says ${(e.heard ?? e.vel).toFixed(2)}, sounds like ${heardVel(level).toFixed(2)}`);
      }
    }
  }
  // Each plasma ball also bursts, each weapon locks, and the horn answers every roar.
  for (const m of markers('plasma')) if (!song.fx.some((e) => e.kind === 'plasmahit' && Math.abs(e.t - (m.bar + 0.75) * 1.5) < 1e-6)) missing.push(`burst of the plasma from ${m.bar}`);
  for (const m of markers('arm')) if (!song.fx.some((e) => e.kind === 'armlock' && e.value === m.value)) missing.push(`lock of weapon ${m.value}`);
  for (const m of markers('roar')) if (!song.leads.some((e) => e.kind === 'warhorn' && Math.abs(e.t - m.bar * 1.5) < 1e-6)) missing.push(`horn at ${m.bar}`);
  add('Every weapon is heard', missing.length === 0 && silent.length === 0, `${marks} markers, ${shots} shots, ${missing.length} missing, ${silent.length} silent${some([...missing, ...silent])}`);
  add('Weapons are on time', late.length === 0, `${late.length} start more than 5 ms after their marker${some(late)}`);
  add('Lane velocity matches loudness', off.length === 0, `${off.length} shots off by more than 0.15${some(off)}`);
}

/** The map folds into our ship: six slams, each louder than the last, then a held breath, then power. */
function mapTests(add: Add, L: Float32Array, R: Float32Array): void {
  const slams = markers('lock').sort((a, b) => a.bar - b.bar);
  const level = (a: number, b: number): number => rms(L, R, Math.round(a * BAR_SAMPLES), Math.round(b * BAR_SAMPLES));
  const mixed = slams.map((m) => level(m.bar, m.bar + 0.04));
  const lift = slams.map((m, i) => mixed[i] - level(m.bar - 0.03, m.bar));
  add('The map locks grow', mixed.length === 6 && mixed.every((x, i) => i === 0 || x > mixed[i - 1]) && Math.min(...lift) > 2,
    `${mixed.map((x) => x.toFixed(1)).join(', ')} dB in the mix, tail to nose, each at least ${Math.min(...lift).toFixed(1)} dB above what came before it`);
  const last = level(91.3125, 91.4), hush = level(91.6, 91.95), power = level(92, 92.25);
  add('A breath before the power-up', last - hush > 6 && power - hush > 6, `${(last - hush).toFixed(1)} dB down after the last lock, ${(power - hush).toFixed(1)} dB back up on 92`);
  const cut = (a: number, b: number): [Float32Array, Float32Array] => [L.subarray(a * BAR_SAMPLES, b * BAR_SAMPLES), R.subarray(a * BAR_SAMPLES, b * BAR_SAMPLES)];
  const map = integrated(...cut(88, 96)), boss = integrated(...cut(104, 152)), peak = integrated(...cut(90.75, 91.4));
  add('The map stays below the boss', boss - map > 1.5 && peak < boss, `map ${map.toFixed(1)}, its slams ${peak.toFixed(1)}, boss ${boss.toFixed(1)} LUFS`);
}

/** Bullet time must slow everything but the beat, and let go on the exact sample. */
function bulletTests(add: Add, L: Float32Array, R: Float32Array, env: Record<string, Float32Array>): void {
  const bad: string[] = [];
  const notes: string[] = [];
  const top = (from: number, to: number): number => {
    const f = [new Svf(4000, 0.54), new Svf(4000, 1.31), new Svf(4000, 0.54), new Svf(4000, 1.31)];
    let e = 0;
    const a = Math.round(from * BAR_SAMPLES), b = Math.round(to * BAR_SAMPLES);
    for (let i = a - 2000; i < b; i++) {
      f[0].run(L[i]); f[1].run(f[0].hp); f[2].run(R[i]); f[3].run(f[2].hp);
      if (i >= a) e += f[1].hp ** 2 + f[3].hp ** 2;
    }
    return 10 * Math.log10(e / (2 * (b - a)) + 1e-12);
  };
  for (const m of markers('slow')) {
    const end = m.bar + m.dur;
    const inside = top(m.bar + m.dur * 0.4, end - 0.005), after = top(end, end + 0.125);
    if (after - inside < 15) bad.push(`top end only returns by ${(after - inside).toFixed(1)} dB at ${end}`);
    notes.push(`+${(after - inside).toFixed(0)} dB at ${end}`);
    // A kick on every beat, and one exactly where time comes back, unless the final hit is there.
    for (let b = m.bar; b < end - 1e-9; b += 0.25) if (!score.lanes.kick.events.some((e) => Math.abs(e.t - b * 1.5) < 1e-6 && e.vel >= 0.7)) bad.push(`no kick on beat ${b}`);
    if (end !== 150 && !score.lanes.kick.events.some((e) => Math.abs(e.t - end * 1.5) < 1e-6 && e.vel >= 0.7)) bad.push(`no kick at ${end}`);
  }
  add('Bullet time', bad.length === 0, `top end comes back ${notes.join(', ')}${some(bad)}`);

  // Drums over weapons, at the moment each main kick or snare lands while something is firing.
  const margins: { bar: number; d: number }[] = [];
  const peak = (bus: 'kick' | 'breaks' | 'weapons', i: number, dir = 1): number => Math.max(env[bus][i], env[bus][i + dir], env[bus][i + 2 * dir]) * 10 ** (FADERS[bus] / 20);
  for (const e of [...score.lanes.kick.events, ...score.lanes.snare.events]) {
    const bar = e.t / 1.5;
    if (bar < 104 || bar >= 150 || e.vel < 0.7 || (bar > 134.1 && bar < 138)) continue;
    // Drum levels are from before the bars were folded, so look them up where they were played.
    const fold = song.edits.find((x) => bar >= x.dst - 1e-9 && bar < x.dst + x.len - 1e-9);
    const from = !fold ? bar : fold.rev ? fold.src + fold.len - (bar - fold.dst) : fold.src + bar - fold.dst;
    const i = Math.floor(e.t * 120), k = Math.min(Math.floor(from * 180 + 1e-6), env.kick.length - 3), dir = fold?.rev ? -1 : 1;
    const guns = peak('weapons', i);
    if (guns < 0.01) continue;
    margins.push({ bar, d: 20 * Math.log10((Math.hypot(peak('kick', k, dir), peak('breaks', k, dir)) + 1e-6) / guns) });
  }
  margins.sort((a, b) => a.d - b.d);
  const under = margins.filter((x) => x.d < 0);
  add('Drums stay on top', margins.length > 50 && under.length <= margins.length * 0.03,
    `${margins.length} main hits under fire, ${under.length} quieter than the weapons, middle one ${margins[margins.length >> 1].d.toFixed(1)} dB above, closest ${margins[0].d.toFixed(1)} dB at bar ${margins[0].bar.toFixed(2)}`);

  const still = score.lanes.kick.events.filter((e) => e.t > 134.2 * 1.5 && e.t < 138 * 1.5 - 1e-6).length;
  const held = rms(L, R, Math.round(135 * BAR_SAMPLES), Math.round(137.5 * BAR_SAMPLES)), slam = rms(L, R, 138 * BAR_SAMPLES, 139 * BAR_SAMPLES);
  add('The long freeze holds', still === 0 && slam - held > 5, `${still} kicks inside it, and bar 138 comes back ${(slam - held).toFixed(1)} dB louder`);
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
  weaponTests(add);
  mapTests(add, L, R);
  bulletTests(add, L, R, envelopes);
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
