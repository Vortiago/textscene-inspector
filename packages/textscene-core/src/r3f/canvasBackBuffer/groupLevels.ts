/**
 * A CanvasGroup's `use_mipmaps`: Godot blurs the levels of the group's buffer over its rect once the
 * group is drawn (`renderer_canvas_render_rd.cpp:853-855`).
 */

import type * as THREE from 'three';
import { BlurredLevels, fitWithLevels } from './blurredLevels';
import { copiedRegion } from './canvasBackBuffer';
import type { TargetRect } from './copyPlan';

export class GroupLevels {
  /** `global_rect_cache` in target pixels, the fitted rect grown by the clear margin, written by the group's fit each frame. Zero is the whole target. */
  readonly rect = { x: 0, y: 0, width: 0, height: 0 };
  private readonly blurred = new BlurredLevels();

  /** Writes `rect`. */
  place({ x, y, width, height }: TargetRect): void {
    Object.assign(this.rect, { x, y, width, height });
  }

  /**
   * Sizes `buffer` to `frame`'s size with a back buffer's levels, before the group draws into it.
   * @perFrame
   */
  fit(buffer: THREE.WebGLRenderTarget, width: number, height: number): void {
    fitWithLevels(buffer, width, height, buffer.texture);
  }

  /**
   * Blurs `buffer`'s levels over `rect`.
   * @perFrame
   */
  build(gl: THREE.WebGLRenderer, buffer: THREE.WebGLRenderTarget): void {
    const region = copiedRegion(this.rect, buffer.width, buffer.height);
    if (region) this.blurred.build(gl, buffer, buffer.texture, region);
  }

  dispose(): void {
    this.blurred.dispose();
  }
}
