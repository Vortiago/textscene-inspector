import { describe, expect, it } from 'vitest';

import { editedTexts } from './liveEditGif.mjs';

describe('editedTexts', () => {
  const original = 'size = 1\ncolor = Color(1, 0, 0, 1)\n';
  const pattern = /color = Color\([^)]*\)/;

  it('replaces the match in the original once for each value, so edits never compound', () => {
    expect(editedTexts(original, pattern, ['color = A', 'color = B'])).toEqual([
      'size = 1\ncolor = A\n',
      'size = 1\ncolor = B\n',
    ]);
  });

  it('refuses a pattern the original does not hold', () => {
    expect(() => editedTexts(original, /albedo/, ['x'])).toThrow('expected a match for /albedo/, found none');
  });

  it('gives no text for no values', () => {
    expect(editedTexts(original, pattern, [])).toEqual([]);
  });
});
