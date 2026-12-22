import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { conduct, type Handle, type Soundtrack } from './conduct.ts';

export function renderSoundtrackNode(cores = availableParallelism()): Promise<Soundtrack> {
  const spawn = (): Handle => {
    const w = new Worker(new URL('./node-worker.ts', import.meta.url));
    return {
      post: (m, t) => w.postMessage(m, t),
      onMessage: (f) => { w.on('message', f); },
      onError: (f) => { w.on('error', f); },
      close: () => void w.terminate(),
    };
  };
  return conduct(spawn, cores);
}
