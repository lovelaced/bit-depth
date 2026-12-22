import { handle, type WorkerIn } from './worker.ts';

const scope = self as unknown as { onmessage: (e: MessageEvent<WorkerIn>) => void; postMessage(m: unknown, t: Transferable[]): void };
scope.onmessage = (e) => handle(e.data, (o, t) => scope.postMessage(o, t));
