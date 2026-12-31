import type * as THREE from 'three';
import {
  lastFrameShape,
  type LastFrameShape,
} from '../../godot/rendering/environment/screenSpaceLastFrame.js';
import type { LastFrameBuffers } from '../../shaders/effects/lastFrame/lastFrameBuffers.js';
import { FittedBuffers } from './fittedBuffers.js';
import { FollowUpFrames, IndirectLightFrames } from './followUpFrames.js';
import type { LastFrameDraw } from './lastFrameDraw.js';

/** What the last frame is shaped by at each render, past whether SSIL reads it. */
export interface LastFrameSettings {
  /** The project's `screen_space_reflection/half_size`. */
  isSsrHalfSize: boolean;
  draw: LastFrameDraw;
  readonly revision: number;
  readonly hasWork: boolean;
}

/** The colour SSR and SSIL read from the frame before (`ss_effects.cpp:366-420`). */
export class WorldLastFrame {
  /** Written by `fit` before it fits the buffers, which only a draw's module can build. */
  private draw: LastFrameDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (_renderer, shape: LastFrameShape): LastFrameBuffers => new this.draw!.LastFrameBuffers(shape)
  );
  private readonly frames = new FollowUpFrames();
  private light: IndirectLightFrames | null = null;
  private context: THREE.WebGLState | null = null;

  /** The last frame at the shape a render of `size` reads (`render_forward_clustered.cpp:1589-1591`). */
  fit(
    renderer: THREE.WebGLRenderer,
    size: { width: number; height: number },
    lightCamera: THREE.Camera | null,
    settings: LastFrameSettings
  ): LastFrameBuffers {
    this.draw = settings.draw;
    const previous = this.buffers.current;
    const shape = lastFrameShape(size, !!lightCamera, settings.isSsrHalfSize);
    const buffers = this.buffers.fit(renderer, shape);
    // Both a resize and a context restore give the light a blank image again.
    if (previous !== buffers || this.context !== renderer.state) this.light = null;
    this.context = renderer.state;
    if (lightCamera) {
      this.light ??= new IndirectLightFrames();
      this.light.begin(lightCamera, settings.revision, settings.hasWork);
    } else this.light = null;
    return buffers;
  }

  /** Frames still to draw. The caller restores the renderer's target. */
  finish(renderer: THREE.WebGLRenderer, frame: THREE.Texture): number {
    this.draw!.copyLastFrame(renderer, this.buffers.current!, frame);
    return this.light ? this.light.copied() : Number(this.frames.copied());
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.light = null;
    this.context = null;
    this.buffers.release(renderer);
  }
}
