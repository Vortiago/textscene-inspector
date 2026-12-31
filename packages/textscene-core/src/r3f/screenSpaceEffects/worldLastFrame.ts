import type * as THREE from 'three';
import {
  lastFrameShape,
  type LastFrameShape,
} from '../../godot/rendering/environment/screenSpaceLastFrame.js';
import type { LastFrameBuffers } from '../../shaders/effects/lastFrame/lastFrameBuffers.js';
import { FittedBuffers } from './fittedBuffers.js';
import { FollowUpFrames, type FrameInputs } from './followUpFrames.js';
import type { LastFrameDraw } from './lastFrameDraw.js';

/** What the last frame is shaped by at each render, past whether SSIL reads it. */
export interface LastFrameSettings extends FrameInputs {
  /** The project's `screen_space_reflection/half_size`. */
  isSsrHalfSize: boolean;
  draw: LastFrameDraw;
}

/** The colour SSR and SSIL read from the frame before (`ss_effects.cpp:366-420`). */
export class WorldLastFrame {
  /** Written by `fit` before it fits the buffers, which only a draw's module can build. */
  private draw: LastFrameDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (_renderer, shape: LastFrameShape): LastFrameBuffers => new this.draw!.LastFrameBuffers(shape)
  );
  private frames: FollowUpFrames | null = null;
  private context: THREE.WebGLState | null = null;

  /** The last frame at the shape a render of `size` reads (`render_forward_clustered.cpp:1589-1591`). */
  fit(
    renderer: THREE.WebGLRenderer,
    size: { width: number; height: number },
    camera: THREE.Camera,
    readsLight: boolean,
    settings: LastFrameSettings
  ): LastFrameBuffers {
    this.draw = settings.draw;
    const previous = this.buffers.current;
    const shape = lastFrameShape(size, readsLight, settings.isSsrHalfSize);
    const buffers = this.buffers.fit(renderer, shape);
    // Switching from six levels to one leaves the reflection with a blank image, as does a restore.
    if (!this.frames || previous !== buffers || this.context !== renderer.state) {
      this.frames = new FollowUpFrames(readsLight);
      this.context = renderer.state;
    }
    this.frames.begin(camera, settings);
    return buffers;
  }

  /** Frames still to draw. The caller restores the renderer's target. */
  finish(renderer: THREE.WebGLRenderer, frame: THREE.Texture): number {
    this.draw!.copyLastFrame(renderer, this.buffers.current!, frame);
    return this.frames!.copied();
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.frames = null;
    this.context = null;
    this.buffers.release(renderer);
  }
}
