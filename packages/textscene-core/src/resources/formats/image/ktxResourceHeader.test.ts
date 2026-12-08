import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KTX_HEADER_BYTES, ktxResourceHeader } from './ktxResourceHeader';

function header(file: string): ArrayBuffer {
  const bytes = readFileSync(join(import.meta.dirname, 'testing', file));
  return Uint8Array.from(bytes.subarray(0, KTX_HEADER_BYTES)).buffer;
}

describe('ktxResourceHeader', () => {
  it.each(['pixel.ktx', 'pixel.ktx2'])('reads the bounded header of %s', (file) => {
    expect(ktxResourceHeader(header(file))).toEqual({
      resourceType: 'ImageTexture',
      textureSize: { x: 1, y: 1 },
    });
  });

  it.each([
    [0x8058, 2, false],
    [0x8058, 3, true],
    [0x8051, 2, true],
  ] as const)('checks native mip storage for internal format %d at %d levels', (format, levels, loaded) => {
    const bytes = header('pixel.ktx');
    const words = new DataView(bytes);
    words.setUint32(28, format, true);
    words.setUint32(36, 4, true);
    words.setUint32(40, 4, true);
    words.setUint32(56, levels, true);
    expect(ktxResourceHeader(bytes) !== null).toBe(loaded);
  });

  it.each([
    ['pixel.ktx', 48, 1],
    ['pixel.ktx2', 32, 1],
    ['pixel.ktx', 44, 2],
    ['pixel.ktx2', 28, 2],
    ['pixel.ktx', 52, 6],
    ['pixel.ktx2', 36, 6],
    ['pixel.ktx', 28, 0x8229],
    ['pixel.ktx2', 12, 37],
  ] as const)('declines the unsupported field in %s at %d', (file, offset, value) => {
    const bytes = header(file);
    new DataView(bytes).setUint32(offset, value, true);
    expect(ktxResourceHeader(bytes)).toBeNull();
  });
});
