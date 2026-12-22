// Schedules the bus jobs over a pool of workers and collects the finished mix.
import { BUSES, type BusName } from './jobs.ts';
import type { WorkerIn, WorkerOut } from './worker.ts';

export interface Soundtrack {
  left: Float32Array;
  right: Float32Array;
  /** RMS level per bus, 120 values per second. */
  envelopes: Record<BusName, Float32Array>;
}
export interface Handle {
  post(m: WorkerIn, transfer: ArrayBuffer[]): void;
  onMessage(f: (o: WorkerOut) => void): void;
  onError(f: (e: unknown) => void): void;
  close(): void;
}

export function conduct(spawn: () => Handle, cores: number, onProgress?: (u: number) => void): Promise<Soundtrack> {
  return new Promise((resolve, reject) => {
    const envelopes = {} as Record<BusName, Float32Array>;
    const queue = [...BUSES];
    const total = queue.length;
    let mixed = 0;
    const pool: Handle[] = [];
    const fail = (e: unknown): void => { pool.forEach((h) => h.close()); mixer.close(); reject(e instanceof Error ? e : new Error(String((e as ErrorEvent)?.message ?? e))); };
    const mixer = spawn();
    mixer.onError(fail);
    mixer.onMessage((o) => {
      if (o.kind === 'mixed') {
        mixed++;
        onProgress?.((mixed / total) * 0.8);
        if (mixed === total) mixer.post({ kind: 'master' }, []);
      } else if (o.kind === 'step') onProgress?.(0.8 + 0.2 * o.u);
      else if (o.kind === 'done') {
        mixer.close();
        resolve({ left: o.L, right: o.R, envelopes });
      }
    });
    const n = Math.max(1, Math.min(total, cores - 1));
    for (let i = 0; i < n; i++) {
      const h = spawn();
      pool.push(h);
      const next = (): void => {
        const name = queue.shift();
        if (name) h.post({ kind: 'bus', name }, []);
        else h.close();
      };
      h.onError(fail);
      h.onMessage((o) => {
        if (o.kind !== 'bus') return;
        envelopes[o.bus.name] = o.bus.env.slice();
        mixer.post({ kind: 'mix', bus: o.bus }, [o.bus.L.buffer, o.bus.R.buffer] as ArrayBuffer[]);
        next();
      });
      next();
    }
  });
}
