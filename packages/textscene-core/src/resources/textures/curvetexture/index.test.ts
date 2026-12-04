import { describe, expect, it } from 'vitest';
import './index';
import { resourceSliceRegistry } from '../../sliceRegistration';

describe('curvetexture slice registration', () => {
  it('claims the CurveTexture type name for the resource bus', () => {
    expect(resourceSliceRegistry.byTypeName('CurveTexture')).toMatchObject({
      slice: 'curvetexture',
      kind: 'godot-text',
      busType: 'resource',
    });
  });

  it('claims the CurveXYZTexture type name for the resource bus', () => {
    expect(resourceSliceRegistry.byTypeName('CurveXYZTexture')).toMatchObject({
      slice: 'curvetexture',
      kind: 'godot-text',
      busType: 'resource',
    });
  });

  it('claims no file extension, since it builds its pixels', () => {
    expect(resourceSliceRegistry.byTypeName('CurveTexture')!.extensions).toBeUndefined();
  });
});
