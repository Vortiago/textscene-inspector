import { Texture, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { texturePropertiesOf } from './textureProperties.js';

const context = (get: (texture: Texture) => object) => ({ properties: { get } }) as unknown as WebGLRenderer;

describe('texturePropertiesOf', () => {
  it('reads the state owned by the renderer for this texture', () => {
    const texture = new Texture();
    const held = { __version: 3, __webglTexture: {} };
    const renderer = context((value) => (value === texture ? held : {}));
    expect(texturePropertiesOf(renderer, texture)).toBe(held);
  });

  it('finds no GL handle in a different context', () => {
    const texture = new Texture();
    texturePropertiesOf(
      context(() => ({ __webglTexture: {} })),
      texture
    );
    expect(
      texturePropertiesOf(
        context(() => ({})),
        texture
      ).__webglTexture
    ).toBeUndefined();
  });

  it('propagates an error reading renderer state', () => {
    const renderer = context(() => {
      throw new Error('renderer unavailable');
    });
    expect(() => texturePropertiesOf(renderer, new Texture())).toThrow('renderer unavailable');
  });
});
