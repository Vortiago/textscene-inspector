import { bandRows } from '../../processing/textureBands';
import { RGBA_BYTES, type MipLevel } from '../../processing/mipChain';
import type { ImageSize } from './imageSize';

/** PNG signature, IHDR length and type, width and height (PNG specification 11.2.2). */
const DEPTH_OFFSET = 24;

/** An explicit format conversion can round away the RGB under zero alpha. */
export async function readLargePng(data: ArrayBuffer, size: ImageSize): Promise<MipLevel | undefined> {
  const rows = bandRows(size.width);
  if (size.height <= rows || new Uint8Array(data)[DEPTH_OFFSET] !== 8 || !globalThis.ImageDecoder)
    return undefined;
  let decoder: ImageDecoder | undefined;
  let frame: VideoFrame | undefined;
  try {
    decoder = new ImageDecoder({
      type: 'image/png',
      data,
      colorSpaceConversion: 'none',
      preferAnimation: false,
    });
    frame = (await decoder.decode()).image;
    if (decoder.tracks.selectedTrack?.animated) return undefined;
    if (('rotation' in frame && frame.rotation) || ('flip' in frame && frame.flip)) return undefined;
    if (frame.displayWidth !== size.width || frame.displayHeight !== size.height) return undefined;
    return await copyRows(frame, size, rows);
  } catch {
    return undefined;
  } finally {
    frame?.close();
    decoder?.close();
  }
}

async function copyRows(frame: VideoFrame, { width, height }: ImageSize, rows: number) {
  const { format } = frame;
  if (format !== 'RGBA' && format !== 'BGRA' && format !== 'RGBX' && format !== 'BGRX') return undefined;
  const stride = width * RGBA_BYTES;
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += rows) {
    if (y > 0) await globalThis.scheduler?.yield?.();
    const count = Math.min(height - y, rows);
    const output = data.subarray(y * stride, (y + count) * stride);
    await frame.copyTo(output, { rect: { x: 0, y, width, height: count } });
    if (format.startsWith('B')) {
      for (let i = 0; i < output.length; i += RGBA_BYTES) {
        const blue = output[i]!;
        output[i] = output[i + 2]!;
        output[i + 2] = blue;
      }
    }
    if (format.endsWith('X')) {
      for (let i = 3; i < output.length; i += RGBA_BYTES) output[i] = 255;
    }
  }
  return { data, width, height };
}
