import type * as THREE from 'three';
import {
  lastFrameShape,
  type LastFrameShape,
} from '../../godot/rendering/environment/screenSpaceLastFrame.js';
import type { LastFrameBuffers } from '../../shaders/effects/lastFrame/lastFrameBuffers.js';
import { FittedBuffers } from './fittedBuffers.js';
import { FollowUpFrames } from './followUpFrames.js';
import type { LastFrameDraw } from './lastFrameDraw.js';

/** What the last frame is shaped by at each render, past whether SSIL reads it. */
export interface LastFrameSettings {
  /** The project's `screen_space_reflection/half_size`. */
  isSsrHalfSize: boolean;
  draw: LastFrameDraw;
}

/** The colour SSR and SSIL read from the frame before, which the end of each render keeps (`ss_effects.cpp:366-420`). */
export class WorldLastFrame {
  /** Written by `fit` before it fits the buffers, which only a draw's module can build. */
  private draw: LastFrameDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (_renderer, shape: LastFrameShape): LastFrameBuffers => new this.draw!.LastFrameBuffers(shape)
  );
  private readonly frames = new FollowUpFrames();

  /** The last frame at the shape a render of `size` at `settings` reads (`render_forward_clustered.cpp:1589-1591`). */
  fit(
    renderer: THREE.WebGLRenderer,
    size: { width: number; height: number },
    readsSsil: boolean,
    { isSsrHalfSize, draw }: LastFrameSettings
  ): LastFrameBuffers {
    this.draw = draw;
    return this.buffers.fit(renderer, lastFrameShape(size, readsSsil, isSsrHalfSize));
  }

  /**
   * Keeps the finished `frame` for the next render, and is true when the preview should draw one
   * more frame to show it. The caller restores the renderer's target.
   */
  finish(renderer: THREE.WebGLRenderer, frame: THREE.Texture): boolean {
    this.draw!.copyLastFrame(renderer, this.buffers.current!, frame);
    return this.frames.copied();
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers.release(renderer);
  }
}
