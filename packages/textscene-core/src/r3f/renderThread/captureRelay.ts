import type { RgbaImage } from '../../utils/encodePng.js';
import type { PortChannel } from './portChannel.js';

/** Serves the page's captures of the worker's view, each with pixels of its own to transfer. */
export function serveCapture(channel: PortChannel, captureImage: () => Promise<RgbaImage>): void {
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
