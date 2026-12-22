import { describe, expect, it } from 'vitest';
import { authoredTexture2DSize } from './additionalSizeAtLoad';

describe('authoredTexture2DSize', () => {
  it.each([
    // placeholder_textures.h:39, placeholder_textures.cpp:35-46
    ['PlaceholderTexture2D', {}, { x: 1, y: 1 }],
    ['PlaceholderTexture2D', { size: 'Vector2(33.7, -2.4)' }, { x: 33, y: -2 }],
    // mesh_texture.cpp:59-61
    ['MeshTexture', { image_size: 'Vector2(8, 4)' }, { x: 8, y: 4 }],
    // external_texture.cpp:48-55
    ['ExternalTexture', { size: 'Vector2(0, 4)' }, { x: 256, y: 256 }],
  ])('stores what the setter of a %s stores for %o', (type, properties, size) => {
    expect(authoredTexture2DSize(type, properties as Record<string, string>)).toEqual(size);
  });

  it('gives no size for text Godot cannot parse', () => {
    expect(authoredTexture2DSize('PlaceholderTexture2D', { size: 'Vector2(1' })).toBeNull();
  });
});
