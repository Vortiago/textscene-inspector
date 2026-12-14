import { describe, expect, it } from 'vitest';
import { imageSizeInto } from './imageSize.js';

describe('imageSizeInto', () => {
  it('uses the decoded dimensions before the display size', () => {
    const out = { width: 0, height: 0 };
    const image = { width: 12, height: 10, naturalWidth: 48, naturalHeight: 40 };
    expect(imageSizeInto(out, image)).toBe(out);
    expect(out).toEqual({ width: 48, height: 40 });
  });

  it('picks up a size change on the same texture image', () => {
    const out = { width: 0, height: 0 };
    const image = { width: 24, height: 32 };
    imageSizeInto(out, image);
    expect(out).toEqual({ width: 24, height: 32 });
    image.width = 72;
    expect(imageSizeInto(out, image)).toEqual({ width: 72, height: 32 });
  });

  it.each([null, undefined, {}, { width: 42 }, { width: 0, height: 2 }])(
    'leaves both fields untouched when dimensions are missing from %o',
    (image) => {
      const out = { width: 4, height: 8 };
      expect(imageSizeInto(out, image)).toBeUndefined();
      expect(out).toEqual({ width: 4, height: 8 });
    }
  );
});
