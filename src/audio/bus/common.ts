import { BAR, TOTAL_SAMPLES } from '../../timeline.ts';
import { song } from '../../score/song.ts';
import { SR, stereo, type Stereo } from '../dsp.ts';
import { REVERBS, reverb, type ReverbSpec } from '../space.ts';

/** Everything is rendered past the end, then the tail is folded onto the start so the loop is seamless. */
export const TAIL = 9 * SR;
export const N = TOTAL_SAMPLES;
export const FULL = N + TAIL;
export const S = (t: number): number => Math.round(t * SR);
export const barS = (bar: number): number => Math.round(bar * BAR * SR);

export const buffer = (): Stereo => stereo(FULL);

export function foldTail(b: Stereo): Stereo {
  for (let i = 0; i < TAIL; i++) {
    b.L[i] += b.L[N + i];
    b.R[i] += b.R[N + i];
  }
  return { L: b.L.subarray(0, N), R: b.R.subarray(0, N) };
}

/** Which room we are in, by bar. */
const ERAS: readonly (readonly [number, number, ReverbSpec])[] = [
  [0, 40, REVERBS.mine],
  [40, 64, REVERBS.plate],
  [64, 72, REVERBS.cavern],
  [72, 80, REVERBS.plate],
  [80, 104, REVERBS.cavern],
  [104, 116, REVERBS.box],
  [116, 128, REVERBS.plate],
  [128, 148, REVERBS.box],
  [148, 152, REVERBS.mine],
  [152, 172, REVERBS.plate],
  [176, 200, REVERBS.sky],
];
export function rooms(send: Stereo, out: Stereo, gain = 1): void {
  for (const [a, b, spec] of ERAS) {
    const from = barS(a);
    const to = Math.min(FULL, barS(b));
    const part: Stereo = { L: send.L.slice(from, to), R: send.R.slice(from, to) };
    const tail = Math.min(FULL - from, to - from + Math.ceil(spec.time * SR));
    const inn = { L: new Float32Array(tail), R: new Float32Array(tail) };
    inn.L.set(part.L.subarray(0, Math.min(part.L.length, tail)));
    inn.R.set(part.R.subarray(0, Math.min(part.R.length, tail)));
    reverb(inn, { L: out.L.subarray(from, from + tail), R: out.R.subarray(from, from + tail) }, { ...spec, gain: spec.gain * gain });
  }
}

/** Kick hits that push other instruments out of the way. */
export const duckHits = song.kicks.filter((k) => k.kind !== 'heart').map((k) => ({ s: S(k.t), v: k.kind === 'tom' ? 0.5 * k.vel : k.vel }));
