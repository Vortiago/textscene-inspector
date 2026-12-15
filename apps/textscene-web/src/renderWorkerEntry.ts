/** The web previewer's render worker: it draws the view the page hands it (ADR-0122). */
import { serveRenderWorker } from '@textscene/renderer';

serveRenderWorker(self as unknown as Parameters<typeof serveRenderWorker>[0]);
