import { expect, it } from 'vitest';
import { resourceSliceRegistry } from '../../sliceRegistration';
import './index';

it('loads an AnimatedTexture on the resource bus', () => {
  expect(resourceSliceRegistry.byTypeName('AnimatedTexture')).toMatchObject({
    slice: 'animatedtexture',
    kind: 'godot-text',
    busType: 'resource',
  });
});
