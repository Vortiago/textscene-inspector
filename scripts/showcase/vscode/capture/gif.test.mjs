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

/** Each graphic control extension (0x21 0xF9 0x04): its transparency flag and transparent index. */
function graphicControls(bytes) {
  const controls = [];
  for (let at = bytes.indexOf(GCE); at !== -1; at = bytes.indexOf(GCE, at + 1)) {
    controls.push({ transparent: (bytes[at + 3] & 1) === 1, index: bytes[at + 6] });
  }
  return controls;
}

const GCE = Buffer.from([0x21, 0xf9, 0x04]);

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

  it('makes every frame after the first transparent at the UNCHANGED index', () => {
    const still = solidFrame(8, 8, [40, 80, 120]);
    const bytes = Buffer.from(encodeGif([still, still, still], 2));
    const [first, ...later] = graphicControls(bytes);
    expect(first.transparent).toBe(false);
    expect(later).toEqual([
      { transparent: true, index: 255 },
      { transparent: true, index: 255 },
    ]);
  });
});

describe('encodeGif palette', () => {
  it('keeps a 256-entry colour table for frames of one colour, so the transparent index is in it', () => {
    const bytes = encodeGif([solidFrame(4, 4, [10, 20, 30]), solidFrame(4, 4, [10, 20, 30])], 2);
    // The packed byte of the logical screen descriptor: its low three bits give 2^(n + 1) entries.
    expect(2 ** ((bytes[10] & 7) + 1)).toBe(256);
  });
});

describe('writeGifFromFrames', () => {
  it('refuses a folder with no PNG frames', () => {
    const empty = mkdtempSync(join(tmpdir(), 'gif-frames-'));
    writeFileSync(join(empty, 'notes.txt'), '');
    expect(() => writeGifFromFrames(empty, join(empty, 'out.gif'), 2)).toThrow(/expected PNG frames/);
  });
});
