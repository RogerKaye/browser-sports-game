import { readSave, writeSave } from '../storage';
import { createSimApi, dispatch } from './handler';
import type { SimApi, SimMethod, SimRequest, SimResponse } from './handler';

type Send = (request: SimRequest) => void;

/** Typed async wrapper around the simulation worker. */
export class SimClient {
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  private readonly send: Send;

  constructor() {
    this.send = typeof Worker === 'undefined' ? this.connectInline() : this.connectWorker();
  }

  call<M extends SimMethod>(method: M, ...args: Parameters<SimApi[M]>): ReturnType<SimApi[M]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ id, method, args });
    }) as ReturnType<SimApi[M]>;
  }

  private connectWorker(): Send {
    const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (e: MessageEvent<SimResponse>) => this.settle(e.data));
    // Without this, a worker that fails to load would leave every caller waiting forever.
    worker.addEventListener('error', (e) => {
      for (const { reject } of this.waiting.values()) reject(new Error(e.message || 'The simulation stopped unexpectedly'));
      this.waiting.clear();
    });
    return (request) => worker.postMessage(request);
  }

  private connectInline(): Send {
    const api = createSimApi({ read: (id) => readSave(id), write: (world, name) => writeSave(world, name) });
    // Copy like postMessage would, so the UI never holds objects the engine is about to change.
    return (request) => void dispatch(api, request).then((r) => this.settle(structuredClone(r)));
  }

  private settle(response: SimResponse): void {
    const caller = this.waiting.get(response.id);
    this.waiting.delete(response.id);
    if (response.ok) caller?.resolve(response.value);
    else caller?.reject(new Error(response.error));
  }
}
