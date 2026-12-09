/**
 * A canvas's back buffer: the copy of its target that `hint_screen_texture` reads, with Godot's
 * blurred levels (`texture_storage.cpp:4347-4470`). It holds Godot's rows, top first, as the frame does.
 */

import * as THREE from 'three';
import { copyTexels, WHOLE_TEXELS } from '../texelCopy';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import type { LevelRegion } from '../../shaders/effects/gaussianBlur';
import { BlurredLevels, fitWithLevels, STORED_NEAREST } from './blurredLevels';
import type { CanvasFrameTarget } from '../canvasGroup/groupEntries';
import type { TargetRect } from './copyPlan';

/** `Rect2i(rect)`, which truncates each value toward zero (`rect2i.h:384`). */
const truncated = ({ x, y, width, height }: TargetRect): LevelRegion => ({
  x: Math.trunc(x),
  y: Math.trunc(y),
  width: Math.trunc(width),
  height: Math.trunc(height),
});

/**
 * The region `rect` copies of a `width` by `height` target: the whole target for an empty rect, else
 * the intersection, null when that is empty (`texture_storage.cpp:4355-4365`).
 * @perFrame
 */
export function copiedRegion(rect: TargetRect, width: number, height: number): LevelRegion | null {
  const asked = truncated(rect);
  if (asked.x === 0 && asked.y === 0 && asked.width === 0 && asked.height === 0)
    return { x: 0, y: 0, width, height };
  const x = Math.max(asked.x, 0);
  const y = Math.max(asked.y, 0);
  const right = Math.min(asked.x + asked.width, width);
  const bottom = Math.min(asked.y + asked.height, height);
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

export class CanvasBackBuffer {
  /** The same texture object at every size, so a binding made before a frame reads its copies. */
  readonly target = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  private readonly levels = new BlurredLevels();
  private gl!: THREE.WebGLRenderer;
  private source!: THREE.Texture;
  private region: LevelRegion | null = null;

  /**
   * `render_target_copy_to_back_buffer`: `rect` of `frame`, then its levels when `withLevels`.
   * @perFrame
   */
  copy(gl: THREE.WebGLRenderer, frame: CanvasFrameTarget, rect: TargetRect, withLevels: boolean): void {
    fitWithLevels(this.target, frame.width, frame.height, frame.texture);
    const region = copiedRegion(rect, frame.width, frame.height);
    if (!region) return;
    this.gl = gl;
    this.source = frame.texture;
    this.region = region;
    drawOffscreen(gl, this.copyRegion);
    // The first level reads the frame, not the buffer (`texture_storage.cpp:4378`).
    if (withLevels) this.levels.build(gl, this.target, frame.texture, region);
  }

  /**
   * `render_target_gen_back_buffer_mipmaps`: the levels of `rect` from the buffer's own base.
   * @perFrame
   */
  buildLevels(gl: THREE.WebGLRenderer, frame: CanvasFrameTarget, rect: TargetRect): void {
    fitWithLevels(this.target, frame.width, frame.height, frame.texture);
    const region = copiedRegion(rect, frame.width, frame.height);
    if (region) this.levels.build(gl, this.target, this.target.texture, region);
  }

  /**
   * The group `buffer` drawn into Godot's back buffer, which is the group's buffer there: all of it
   * for a CanvasGroup, `region` for a clip owner, whose buffer starts as a copy of `region`.
   * @perFrame
   */
  takeGroup(
    gl: THREE.WebGLRenderer,
    frame: CanvasFrameTarget,
    buffer: THREE.WebGLRenderTarget,
    region: LevelRegion | null
  ): void {
    fitWithLevels(this.target, frame.width, frame.height, frame.texture);
    this.gl = gl;
    this.source = buffer.texture;
    this.region = region ?? { x: 0, y: 0, width: frame.width, height: frame.height };
    drawOffscreen(gl, this.copyRegion);
    const levels = Math.min(buffer.texture.mipmaps?.length ?? 1, this.target.texture.mipmaps?.length ?? 1);
    for (let level = 1; level < levels; level++)
      gl.copyTextureToTexture(buffer.texture, this.target.texture, null, null, level, level);
  }

  /** @perFrame */
  private readonly copyRegion = () => {
    const { target, region } = this;
    target.scissor.set(region!.x, region!.y, region!.width, region!.height);
    target.scissorTest = true;
    try {
      copyTexels(this.gl, this.source, target, WHOLE_TEXELS);
    } finally {
      target.scissorTest = false;
    }
  };

  dispose(): void {
    this.target.dispose();
    this.levels.dispose();
  }
}
