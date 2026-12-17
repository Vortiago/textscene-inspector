import { bandRows } from '../../processing/textureBands';
import { RGBA_BYTES, type MipLevel } from '../../processing/mipChain';
import type { ImageSize } from './imageSize';

/** IHDR's width, height and bit depth, after the signature and the chunk's length and type (PNG 11.2.2). */
const WIDTH_OFFSET = 16;
const HEIGHT_OFFSET = 20;
const DEPTH_OFFSET = 24;

/** Undefined for the image path. No format conversion: one can round away the RGB under zero alpha. */
export async function readLargePng(data: ArrayBuffer): Promise<MipLevel | undefined> {
  if (data.byteLength <= DEPTH_OFFSET || !globalThis.ImageDecoder) return undefined;
  const header = new DataView(data);
  const size = { width: header.getUint32(WIDTH_OFFSET), height: header.getUint32(HEIGHT_OFFSET) };
  const rows = bandRows(size.width);
  if (size.height <= rows || header.getUint8(DEPTH_OFFSET) !== 8) return undefined;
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
