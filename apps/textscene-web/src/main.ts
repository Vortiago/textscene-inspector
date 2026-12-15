/**
 * The standalone web previewer: it starts the render worker, then mounts `<TscnPreviewShell>` with
 * the fixture toolbar into the body's `#app` container.
 */

import { startRenderWorker } from './renderThread';

const renderWorker = startRenderWorker(location.search);

const appElement = document.getElementById('app');
if (!appElement) {
  throw new Error('Missing #app container');
}
// Imported after the worker starts: the app's chunks load beside the worker's, not before it.
void Promise.all([import('./logger'), import('./r3f-main')]).then(([{ initLogger }, { mountR3F }]) => {
  initLogger();
  mountR3F(appElement, renderWorker);
});
