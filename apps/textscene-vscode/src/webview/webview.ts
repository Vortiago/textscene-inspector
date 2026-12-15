import { serveRenderWorker } from '@textscene/renderer';
import { looseDeclaredPath } from '@textscene/core/resources/resPath';
import { mountR3FWebview } from './r3f-webview-main';

// The render worker runs this script too (renderWorker.ts), and a worker has no document.
if (globalThis.document) mountR3FWebview();
else
  serveRenderWorker(self as unknown as Parameters<typeof serveRenderWorker>[0], {
    resolveDeclaredPath: looseDeclaredPath,
  });
