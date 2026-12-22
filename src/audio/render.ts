import { conduct, type Handle, type Soundtrack } from './conduct.ts';

export type { Soundtrack } from './conduct.ts';

/** Synthesize the whole soundtrack. Calls onProgress with 0..1. */
export function renderSoundtrack(onProgress?: (u: number) => void): Promise<Soundtrack> {
  const spawn = (): Handle => {
    const w = new Worker(new URL('./web-worker.ts', import.meta.url), { type: 'module' });
    return {
      post: (m, t) => w.postMessage(m, t),
      onMessage: (f) => { w.onmessage = (e) => f(e.data); },
      onError: (f) => { w.onerror = f; },
      close: () => w.terminate(),
    };
  };
  return conduct(spawn, navigator.hardwareConcurrency || 4, onProgress);
}
