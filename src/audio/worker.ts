import { addBus, master, type Pulse } from './master.ts';
import { BUSES, runBus, type BusName, type BusResult } from './jobs.ts';
import { stereo, type Stereo } from './dsp.ts';
import { TOTAL_SAMPLES } from '../timeline.ts';

export type WorkerIn = { kind: 'bus'; name: BusName } | { kind: 'mix'; bus: BusResult } | { kind: 'master' };
export type WorkerOut =
  | { kind: 'bus'; bus: BusResult }
  | { kind: 'mixed' }
  | { kind: 'step'; u: number }
  | { kind: 'done'; L: Float32Array; R: Float32Array };

let mix: Stereo | undefined;
let beeper: Stereo | undefined;
let weapons: Stereo | undefined;
/** The kick during bullet time, kept apart because it does not slow down. */
const pulse: Pulse[] = [];
// Rounding makes a sum depend on its order, so buses are always added in the same order,
// whichever worker happens to finish first.
const waiting = new Map<BusName, BusResult>();
let turn = 0;

/** Shared by the browser worker and the Node worker. */
export function handle(m: WorkerIn, post: (o: WorkerOut, transfer: ArrayBuffer[]) => void): void {
  if (m.kind === 'bus') {
    const bus = runBus(m.name);
    post({ kind: 'bus', bus }, [bus.L.buffer, bus.R.buffer, bus.env.buffer] as ArrayBuffer[]);
  } else if (m.kind === 'mix') {
    mix ??= stereo(TOTAL_SAMPLES);
    waiting.set(m.bus.name, m.bus);
    for (let b = waiting.get(BUSES[turn]); b; b = waiting.get(BUSES[turn])) {
      waiting.delete(b.name);
      if (b.name === 'beeper') beeper = b;
      else if (b.name === 'weapons') weapons = b;
      else addBus(mix, b, b.name, pulse);
      turn++;
      post({ kind: 'mixed' }, []);
    }
  } else {
    const o = master(mix!, { beeper: beeper!, weapons: weapons!, pulse }, (u) => post({ kind: 'step', u }, []));
    post({ kind: 'done', L: o.L, R: o.R }, [o.L.buffer, o.R.buffer] as ArrayBuffer[]);
  }
}
