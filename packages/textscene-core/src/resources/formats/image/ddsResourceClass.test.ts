import { describe, expect, it } from 'vitest';
import { ddsFile } from './dds.testkit';
import { ddsResourceHeader } from './ddsResourceClass';

describe('ddsResourceHeader', () => {
  it('reports the 2D size from the same native header read', () => {
    const bytes = ddsFile();
    new DataView(bytes).setUint32(16, 8, true);
    expect(ddsResourceHeader(bytes)).toEqual({ resourceType: 'ImageTexture', textureSize: { x: 8, y: 1 } });
  });

  it.each([
    ['legacy 2D', ddsFile(), 'ImageTexture'],
    ['legacy cube', ddsFile(0xfe00), 'Cubemap'],
    ['legacy volume', ddsFile(0x200000, 2), 'ImageTexture3D'],
    ['DX10 array', ddsFile(0, 0, [3, 0, 2]), 'Texture2DArray'],
    ['DX10 cube array', ddsFile(0xfe00, 0, [3, 4, 2]), 'CubemapArray'],
    ['DX10 cube flag without legacy caps', ddsFile(0, 0, [3, 4, 2]), 'Texture2DArray'],
    ['DX10 3D dimension overriding cube caps', ddsFile(0xfe00, 2, [4, 0, 1]), 'ImageTexture3D'],
  ] as const)('selects the native class for %s', (_case, bytes, expected) => {
    expect(ddsResourceHeader(bytes)?.resourceType ?? null).toBe(expected);
  });

  it.each([
    [8, 'ImageTexture'],
    [16, null],
  ] as const)('checks a BC1 top-level pitch of %d against the image dimensions', (pitch, expected) => {
    const bytes = ddsFile(0, 0, [3, 0, 1], 4);
    const header = new DataView(bytes);
    header.setUint32(8, 0x81007, true);
    header.setUint32(20, pitch, true);
    header.setUint32(128, 71, true);
    expect(ddsResourceHeader(bytes)?.resourceType ?? null).toBe(expected);
  });

  it.each([
    [1, 4, 'ImageTexture'],
    [2, 4, null],
    [3, 4, 'ImageTexture'],
    [4, 4, null],
  ] as const)('checks a %d-level chain against the base width %d', (levels, width, expected) => {
    for (const compressed of [false, true]) {
      const bytes = ddsFile(0, 0, compressed ? [3, 0, 1] : undefined, width);
      const header = new DataView(bytes);
      header.setUint32(8, compressed ? 0xa1007 : 0x2100f, true);
      header.setUint32(28, levels, true);
      if (compressed) {
        header.setUint32(20, 8, true);
        header.setUint32(128, 71, true);
      }
      expect(ddsResourceHeader(bytes)?.resourceType ?? null).toBe(expected);
    }
  });

  it('checks compressed image storage after the native loader expands an uneven top block', () => {
    const bytes = ddsFile(0, 0, [3, 0, 1], 4);
    const header = new DataView(bytes);
    header.setUint32(8, 0xa1007, true);
    header.setUint32(16, 7, true);
    header.setUint32(20, 24, true);
    header.setUint32(28, 3, true);
    header.setUint32(128, 71, true);
    expect(ddsResourceHeader(bytes)).toBeNull();
    header.setUint32(112, 0xfe00, true);
    expect(ddsResourceHeader(bytes)?.resourceType).toBe('Cubemap');
  });

  it.each([
    ['empty', ddsFile().slice(0, 0), null],
    ['incomplete RGBA masks', ddsFile().slice(0, 100), null],
    ['complete RGBA masks', ddsFile().slice(0, 108), 'ImageTexture'],
    ['DX10 without format', ddsFile(0, 0, [3, 0, 2]).slice(0, 128), null],
    ['DX10 without layer count', ddsFile(0, 0, [3, 0, 2]).slice(0, 132), 'ImageTexture'],
    ['DX10 with layer count', ddsFile(0, 0, [3, 0, 2]).slice(0, 144), 'Texture2DArray'],
  ] as const)('reads a shortened header with %s', (_case, bytes, expected) => {
    expect(ddsResourceHeader(bytes)?.resourceType ?? null).toBe(expected);
  });

  it.each([
    ['magic', 0, 0],
    ['header size', 4, 16],
    ['RGBA mask', 92, 1],
  ] as const)('declines an unrecognized %s', (_case, offset, value) => {
    const bytes = ddsFile();
    new DataView(bytes).setUint32(offset, value, true);
    expect(ddsResourceHeader(bytes)).toBeNull();
  });

  it.each([
    ['DXGI format', 128, 999],
    ['FourCC', 84, 0x454b4146],
  ] as const)('declines an unrecognized %s in a DX10 header', (_case, offset, value) => {
    const bytes = ddsFile(0, 0, [3, 0, 2]);
    new DataView(bytes).setUint32(offset, value, true);
    expect(ddsResourceHeader(bytes)).toBeNull();
  });
});
