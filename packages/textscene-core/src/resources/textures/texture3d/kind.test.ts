import { describe, expect, it } from 'vitest';
import { IMPORTED_FILE, type Follow, type HeldResource } from '../../reading';
import { TEXTURE_3D } from './kind';

const importedFile = (address: string): HeldResource => ({
  type: IMPORTED_FILE,
  properties: {},
  address,
  isLocalToScene: false,
  isHeldLocally: true,
});

const NO_FOLLOW = {} as Follow;

describe('TEXTURE_3D', () => {
  it('reads an OpenEXR file as an imported 3D texture, as an SDF bake saves one', () => {
    expect(TEXTURE_3D.decode(importedFile('res://sdf.exr'), NO_FOLLOW)).toEqual({
      form: 'file',
      path: 'res://sdf.exr',
    });
  });

  it('reads no file that is no image (edge case)', () => {
    expect(TEXTURE_3D.decode(importedFile('res://notes.txt'), NO_FOLLOW)).toBeNull();
  });
});
