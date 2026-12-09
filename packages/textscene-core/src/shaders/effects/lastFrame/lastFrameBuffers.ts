import * as THREE from 'three';
import {
  lastFrameLevelSize,
  type LastFrameShape,
} from '../../../godot/rendering/environment/screenSpaceLastFrame.js';

/**
 * `RB_LAST_FRAME`, R16G16B16A16 with linear reads (`ss_effects.cpp:393`). WebGL zeroes a new
 * texture, as Godot clears it.
 */
const OPTIONS = {
  depthBuffer: false,
  generateMipmaps: false,
  type: THREE.HalfFloatType,
  format: THREE.RGBAFormat,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  wrapS: THREE.ClampToEdgeWrapping,
  wrapT: THREE.ClampToEdgeWrapping,
} as const;

/**
 * One world buffer's last frame, top row first, each level a target of its own. A read at level `n`
 * reads that target at its level 0, which is the same texels: WebGL has no texture view of a level.
 */
export class LastFrameBuffers {
  readonly shape: LastFrameShape;
  readonly levels: readonly THREE.WebGLRenderTarget[];

  constructor(shape: LastFrameShape) {
    this.shape = { ...shape };
    this.levels = Array.from({ length: shape.levels }, (_, level) => {
      const { width, height } = lastFrameLevelSize(shape, level);
      return new THREE.WebGLRenderTarget(width, height, OPTIONS);
    });
  }

  dispose(): void {
    for (const level of this.levels) level.dispose();
  }
}
