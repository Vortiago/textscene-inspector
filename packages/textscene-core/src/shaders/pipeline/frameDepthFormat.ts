import * as THREE from 'three';

export interface DepthFormat {
  readonly type: THREE.TextureDataType;
  readonly format: THREE.DepthTexturePixelFormat;
}

/** @perFrame */
export const bufferDepthType = (hasStencil: boolean): THREE.TextureDataType =>
  hasStencil ? THREE.UnsignedInt248Type : THREE.UnsignedIntType;

/** @perFrame */
export const bufferDepthPixelFormat = (hasStencil: boolean): THREE.DepthTexturePixelFormat =>
  hasStencil ? THREE.DepthStencilFormat : THREE.DepthFormat;

/**
 * The depth of three's depth buffer, which a target without a depth texture holds too.
 * @perFrame
 */
export const bufferDepthFormat = (hasStencil: boolean): DepthFormat => ({
  type: bufferDepthType(hasStencil),
  format: bufferDepthPixelFormat(hasStencil),
});

/**
 * The depth format of `target`, which the copy takes, as a blit copies only between equal formats.
 * @perFrame
 */
export function frameDepthFormatOf(target: THREE.WebGLRenderTarget): DepthFormat {
  const { depthTexture } = target;
  if (!depthTexture) return bufferDepthFormat(target.stencilBuffer);
  return { type: depthTexture.type, format: depthTexture.format as THREE.DepthTexturePixelFormat };
}
