import { readSave, writeSave } from '../storage';
import { createSimApi, dispatch } from './handler';
import type { SimRequest } from './handler';

const api = createSimApi({ read: (id) => readSave(id), write: (world, name) => writeSave(world, name) });

self.addEventListener('message', (event: MessageEvent<SimRequest>) => {
  void dispatch(api, event.data).then((response) => self.postMessage(response));
});
