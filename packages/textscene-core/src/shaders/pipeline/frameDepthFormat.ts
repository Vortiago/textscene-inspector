import * as THREE from 'three';

export interface DepthFormat {
  readonly type: THREE.TextureDataType;
  readonly format: THREE.DepthTexturePixelFormat;
}

/**
 * The depth of three's depth buffer, which a target without a depth texture holds too.
 * @perFrame
 */
export const bufferDepthFormat = (hasStencil: boolean): DepthFormat =>
  hasStencil
    ? { type: THREE.UnsignedInt248Type, format: THREE.DepthStencilFormat }
    : { type: THREE.UnsignedIntType, format: THREE.DepthFormat };

/**
 * The depth format of `target`, which the copy takes, as a blit copies only between equal formats.
 * @perFrame
 */
export function frameDepthFormatOf(target: THREE.WebGLRenderTarget): DepthFormat {
  const { depthTexture } = target;
  if (!depthTexture) return bufferDepthFormat(target.stencilBuffer);
  return { type: depthTexture.type, format: depthTexture.format as THREE.DepthTexturePixelFormat };
}
