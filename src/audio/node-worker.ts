import { parentPort, type Transferable as NodeTransferable } from 'node:worker_threads';
import { handle, type WorkerIn } from './worker.ts';

parentPort!.on('message', (m: WorkerIn) => handle(m, (o, t) => parentPort!.postMessage(o, t as unknown as NodeTransferable[])));
