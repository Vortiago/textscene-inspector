import type { RgbaImage } from '../../utils/encodePng.js';
import type { WorkerChannel } from './portChannel.js';

export interface CaptureProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: { events: Record<never, never>; serves: { capture(): Promise<RgbaImage> } };
}

/** Serves the page's captures of the worker's view, each with pixels of its own to transfer. */
export function serveCapture(
  channel: WorkerChannel<CaptureProtocol>,
  captureImage: () => Promise<RgbaImage>
): void {
  // A copy, as two captures in flight share one image, and the first transfer detaches its buffer.
  channel.serve(
    'capture',
    async () => {
      const image = await captureImage();
      return { ...image, data: image.data.slice() };
    },
    (image) => [(image as RgbaImage).data.buffer as ArrayBuffer]
  );
}
