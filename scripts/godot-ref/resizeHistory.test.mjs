import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { checkResizeDraw, resizeHistory } from './resizeHistory.mjs';
import { isStale } from './diff.mjs';

function frame(red, green, width = 2) {
  const image = new PNG({ width, height: 1 });
  image.data.fill(255);
  image.data[0] = red;
  image.data[1] = green;
  return image;
}

const direct = { reference: frame(30, 10), preview: frame(30, 10) };
const resized = { reference: frame(33, 16), preview: frame(33, 17) };

describe('resizeHistory', () => {
  it('requires a visible change in Godot and the same signed change in the preview within rounding', () => {
    expect(resizeHistory(direct, resized)).toEqual({ godotPixels: 1 });
  });

  it('refuses a change in the preview alone or only rounding in Godot', () => {
    expect(resizeHistory(direct, { ...resized, reference: direct.reference })).toBeNull();
    expect(resizeHistory(direct, { reference: frame(31, 10), preview: frame(32, 10) })).toBeNull();
  });

  it('rejects opposite rounding errors that make the change disagree, even on one channel', () => {
    expect(resizeHistory({ ...direct, preview: frame(30, 9) }, resized)).toBeNull();
  });

  it('rejects an error elsewhere in the frame even if the signed change agrees', () => {
    expect(
      resizeHistory({ ...direct, preview: frame(50, 10) }, { ...resized, preview: frame(53, 16) })
    ).toBeNull();
  });

  it('cannot establish a history from a failed or wrongly sized render', () => {
    expect(resizeHistory(direct, undefined)).toBeNull();
    expect(resizeHistory(direct, { ...resized, reference: frame(33, 16, 3) })).toBeNull();
    expect(resizeHistory(direct, { ...resized, preview: frame(33, 17, 3) })).toBeNull();
  });
});

describe('checkResizeDraw', () => {
  const history = resizeHistory(direct, resized);
  const check = { check: 'resize', changedPixels: 1 };
  const live = PNG.sync.write(resized.preview);

  it('retains both direct-open differences when the fresh GPU draw agrees exactly', () => {
    const freshFrame = checkResizeDraw(check, history, live, live);
    expect(freshFrame.resize).toEqual({ directPixels: 1, godotPixels: 1 });
    expect(isStale({ freshFrame })).toBe(false);
  });

  it('fails for a single step in one channel on the rebuilt drawing buffer', () => {
    const freshFrame = checkResizeDraw(check, history, PNG.sync.write(frame(33, 16)), live);
    expect(isStale({ freshFrame })).toBe(true);
  });

  it('fails if the rebuilt drawing buffer has a different size', () => {
    expect(() => checkResizeDraw(check, history, PNG.sync.write(frame(33, 17, 3)), live)).toThrow(/size/);
  });
});
