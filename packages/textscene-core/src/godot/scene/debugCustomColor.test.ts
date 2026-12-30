import { describe, expect, it } from 'vitest';
import { customDebugColour } from './debugCustomColor';

describe('customDebugColour', () => {
  it('is the authored colour', () => {
    const orange = { r: 1, g: 0.5, b: 0, a: 1 };
    expect(customDebugColour(orange)).toEqual(orange);
  });

  it('is a black that is not opaque', () => {
    const clear = { r: 0, g: 0, b: 0, a: 0 };
    expect(customDebugColour(clear)).toEqual(clear);
  });

  it.each([
    ['an opaque black', { r: 0, g: 0, b: 0, a: 1 }],
    ['no colour', undefined],
  ])('is undefined for %s', (_label, color) => {
    expect(customDebugColour(color)).toBeUndefined();
  });
});
