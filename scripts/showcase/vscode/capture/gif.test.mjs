import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { encodeGif, scaleToWidth, writeGifFromFrames } from './gif.mjs';

/** A frame of one RGBA colour. */
function solidFrame(width, height, [r, g, b]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  return { data, width, height };
}

describe('scaleToWidth', () => {
  it('averages each block of source pixels into one pixel', () => {
    const frame = { data: new Uint8Array([0, 0, 0, 255, 200, 100, 50, 255]), width: 2, height: 1 };
    expect(scaleToWidth(frame, 1)).toEqual({ data: new Uint8Array([100, 50, 25, 255]), width: 1, height: 1 });
  });

  it('keeps the aspect ratio', () => {
    expect(scaleToWidth(solidFrame(1384, 833, [9, 9, 9]), 960)).toMatchObject({ width: 960, height: 578 });
  });

  it('leaves a frame no wider than the target as it is', () => {
    const frame = solidFrame(4, 2, [1, 2, 3]);
    expect(scaleToWidth(frame, 960)).toBe(frame);
  });
});

describe('encodeGif', () => {
  it('writes a GIF89a that loops forever', () => {
    const bytes = encodeGif([solidFrame(4, 4, [255, 0, 0]), solidFrame(4, 4, [0, 0, 255])], 2);
    expect(Buffer.from(bytes.subarray(0, 6)).toString('ascii')).toBe('GIF89a');
    expect(Buffer.from(bytes).includes(Buffer.from('NETSCAPE2.0'))).toBe(true);
  });

  it('gives each frame the delay of its frame rate', () => {
    const bytes = Buffer.from(encodeGif([solidFrame(2, 2, [0, 0, 0]), solidFrame(2, 2, [9, 9, 9])], 20));
    // A graphic control extension: 0x21 0xF9 0x04, the flags, then the delay in hundredths of a second.
    const control = bytes.indexOf(Buffer.from([0x21, 0xf9, 0x04]));
    expect(bytes.readUInt16LE(control + 4)).toBe(5);
  });

  it('marks a pixel the previous frame already shows as transparent', () => {
    const still = solidFrame(8, 8, [40, 80, 120]);
    const repeated = Buffer.from(encodeGif([still, still, still], 2));
    const changing = Buffer.from(encodeGif([still, solidFrame(8, 8, [200, 10, 10]), still], 2));
    expect(repeated.length).toBeLessThan(changing.length);
  });
});

describe('writeGifFromFrames', () => {
  it('refuses a folder with no PNG frames', () => {
    const empty = mkdtempSync(join(tmpdir(), 'gif-frames-'));
    writeFileSync(join(empty, 'notes.txt'), '');
    expect(() => writeGifFromFrames(empty, join(empty, 'out.gif'), 2)).toThrow(/expected PNG frames/);
  });
});
