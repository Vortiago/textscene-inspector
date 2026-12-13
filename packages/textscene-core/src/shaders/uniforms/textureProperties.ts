import type { Texture, WebGLRenderer } from 'three';

export interface TextureProperties {
  __webglTexture?: WebGLTexture;
  __version?: number;
}

/**
 * @canonical Read three's per-renderer texture state
 * @perFrame
 */
export function texturePropertiesOf(renderer: WebGLRenderer, texture: Texture): TextureProperties {
  return renderer.properties.get(texture) as TextureProperties;
}
