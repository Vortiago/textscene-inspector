import * as THREE from 'three';
import { clearColourToZero } from '../../pipeline/clearToZero.js';
import {
  lastFrameLevelSize,
  type LastFrameShape,
} from '../../../godot/rendering/environment/screenSpaceLastFrame.js';

/** WebGL zeroes a new texture, as Godot clears it (`ss_effects.cpp:393-394`). */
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

/** Each level is a target of its own, as WebGL has no texture view of one level. */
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

  /** Start the level at the same zero as a fresh allocation. The caller restores the target. */
  clearLevel(renderer: THREE.WebGLRenderer, level: number): void {
    renderer.setRenderTarget(this.levels[level]!);
    clearColourToZero(renderer);
  }

  dispose(): void {
    for (const level of this.levels) level.dispose();
  }
}
