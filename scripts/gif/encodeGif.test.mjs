import { describe, expect, it } from 'vitest';

import { encodeGif, scaleToWidth } from './encodeGif.mjs';

/** A frame of one RGBA colour. */
function solidFrame(width, height, [r, g, b]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  return { data, width, height };
}

const GRAPHIC_CONTROL = Buffer.from([0x21, 0xf9, 0x04]);

/** Each graphic control extension: its transparency flag, its delay in hundredths of a second, its index. */
function graphicControls(gif) {
  const bytes = Buffer.from(gif);
  const controls = [];
  for (let at = bytes.indexOf(GRAPHIC_CONTROL); at !== -1; at = bytes.indexOf(GRAPHIC_CONTROL, at + 1)) {
    controls.push({
      transparent: (bytes[at + 3] & 1) === 1,
      delay: bytes.readUInt16LE(at + 4),
      index: bytes[at + 6],
    });
  }
  return controls;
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
    const gif = encodeGif([solidFrame(2, 2, [0, 0, 0]), solidFrame(2, 2, [9, 9, 9])], 20);
    expect(graphicControls(gif).map(({ delay }) => delay)).toEqual([5, 5]);
  });

  it('makes every frame after the first transparent at the UNCHANGED index', () => {
    const still = solidFrame(8, 8, [40, 80, 120]);
    const [first, ...later] = graphicControls(encodeGif([still, still, still], 2));
    expect(first.transparent).toBe(false);
    expect(later.map(({ transparent, index }) => ({ transparent, index }))).toEqual([
      { transparent: true, index: 255 },
      { transparent: true, index: 255 },
    ]);
  });

  it('keeps a 256-entry colour table for frames of one colour, so the transparent index is in it', () => {
    const bytes = encodeGif([solidFrame(4, 4, [10, 20, 30]), solidFrame(4, 4, [10, 20, 30])], 2);
    // The packed byte of the logical screen descriptor: its low three bits give 2^(n + 1) entries.
    expect(2 ** ((bytes[10] & 7) + 1)).toBe(256);
  });

  it('encodes a frame held in a view into a larger buffer as it encodes a copy of it', () => {
    const frame = solidFrame(4, 4, [200, 30, 60]);
    const pooled = new Uint8Array(frame.data.length + 64);
    pooled.set(frame.data, 64);
    const view = { ...frame, data: pooled.subarray(64) };
    expect(encodeGif([view], 2)).toEqual(encodeGif([frame], 2));
  });

  it('refuses an empty list of frames', () => {
    expect(() => encodeGif([], 2)).toThrow(/expected at least one frame/);
  });

  it('keeps a colour that only a 1 px vertical line holds', () => {
    const frame = solidFrame(16, 16, [0, 0, 0]);
    for (let y = 0; y < 16; y++) frame.data.set([255, 255, 0, 255], (y * 16 + 3) * 4);
    const bytes = Buffer.from(encodeGif([frame], 2));
    const table = bytes.subarray(13, 13 + 256 * 3);
    const hasYellow = Array.from({ length: 256 }, (_, i) => table.subarray(i * 3, i * 3 + 3)).some(
      ([r, g, b]) => r > 200 && g > 200 && b < 50
    );
    expect(hasYellow).toBe(true);
  });
});
