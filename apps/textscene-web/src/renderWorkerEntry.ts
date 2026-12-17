import { serveRenderWorker } from '@textscene/renderer';

serveRenderWorker(self as unknown as Parameters<typeof serveRenderWorker>[0]);
