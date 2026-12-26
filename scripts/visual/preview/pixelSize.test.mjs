import { describe, expect, it } from 'vitest';
import { pixelSize } from './pixelSize.mjs';

describe('pixelSize', () => {
  it('reads width and height in whole pixels', () => {
    expect(pixelSize('--viewport', '1920x1080')).toEqual({ width: 1920, height: 1080 });
  });

  it.each(['0x480', '640x0', '640.5x480', '640X480', '640x480px'])('rejects %s', (value) => {
    expect(() => pixelSize('--canvas', value)).toThrow('--canvas');
  });

  it('accepts one pixel and the largest safe integer', () => {
    expect(pixelSize('--viewport', `1x${Number.MAX_SAFE_INTEGER}`)).toEqual({
      width: 1,
      height: Number.MAX_SAFE_INTEGER,
    });
  });

  it.each(['9007199254740992x1', '1x9007199254740992'])('rejects an unsafe size %s', (value) => {
    expect(() => pixelSize('--viewport', value)).toThrow('--viewport');
  });
});
