import { describe, expect, it } from 'vitest';
import { declaredTexture2DSize } from './texture2DSize';

describe('declaredTexture2DSize', () => {
  it.each(['CurveTexture', 'CurveXYZTexture', 'GradientTexture1D'])(
    'reports a %s as one row of its width',
    (type) => {
      expect(declaredTexture2DSize(type, { width: '64' })).toEqual({ x: 64, y: 1 });
    }
  );

  it('reports a GradientTexture2D at its declared width and height', () => {
    expect(declaredTexture2DSize('GradientTexture2D', { width: '32', height: '16' })).toEqual({
      x: 32,
      y: 16,
    });
  });
});
