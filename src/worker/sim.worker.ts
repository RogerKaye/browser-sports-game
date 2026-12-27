import { createSimApi, dispatch } from './handler';
import type { SimRequest } from './handler';
import { browserStore } from './store';

const api = createSimApi(browserStore);

self.addEventListener('message', (event: MessageEvent<SimRequest>) => {
  void dispatch(api, event.data).then((response) => self.postMessage(response));
});
