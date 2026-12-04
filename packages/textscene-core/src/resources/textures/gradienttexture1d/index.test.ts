import { describe, expect, it } from 'vitest';
import './index';
import { resourceSliceRegistry } from '../../sliceRegistration';

describe('gradienttexture1d slice registration', () => {
  it('claims the GradientTexture1D type name for the resource bus', () => {
    expect(resourceSliceRegistry.byTypeName('GradientTexture1D')).toMatchObject({
      slice: 'gradienttexture1d',
      kind: 'godot-text',
      busType: 'resource',
    });
  });

  it('claims no file extension, since it builds its pixels', () => {
    expect(resourceSliceRegistry.byTypeName('GradientTexture1D')!.extensions).toBeUndefined();
  });
});
