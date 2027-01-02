import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime.js';
import {
  lastFrameShape,
  ssrLastFrameLevel,
  SSIL_LAST_FRAME_LEVEL,
  type LastFrameShape,
} from '../../godot/rendering/environment/screenSpaceLastFrame.js';
import { ssrTraceSize } from '../../godot/rendering/environment/screenSpaceReflection.js';
import type { ReflectionSettings } from '../screenSpaceReflection/worldReflection.js';
import type { LastFrameBuffers } from '../../shaders/effects/lastFrame/lastFrameBuffers.js';
import { FittedBuffers } from './fittedBuffers.js';
import { FollowUpFrames, type FrameInputs } from './followUpFrames.js';
import type { LastFrameDraw } from './lastFrameDraw.js';

/** What the last frame is shaped by at each render, past whether SSIL reads it. */
export interface LastFrameSettings extends FrameInputs {
  /** Only a host drawing on demand signals a change by requesting another frame. */
  drawsContinuously: boolean;
  draw: LastFrameDraw;
}

/** One viewport's follow-up also draws the others. Restarting their traces could keep a still view busy. */
class HistoryRequests {
  private frame = -1;
  private requested = -1;
  private input = -1;
  private jumps = 0;
  private playing = false;

  /** A change to shader playback can share a frame with a requested redraw. @perFrame */
  inputFrame(renderer: THREE.WebGLRenderer, drawsContinuously: boolean): number {
    const { frame, step, jumps } = canvasShaderTime(renderer);
    if (frame !== this.frame) {
      const playing = step !== 0;
      if (
        (!drawsContinuously && frame !== this.requested) ||
        jumps !== this.jumps ||
        playing !== this.playing
      )
        this.input = frame;
      this.frame = frame;
      this.jumps = jumps;
      this.playing = playing;
    }
    return this.input;
  }

  /** @perFrame */
  askNext(): void {
    this.requested = this.frame + 1;
  }
}

const requestsOf = perObject((_renderer: THREE.WebGLRenderer) => new HistoryRequests());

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
    reflection: ReflectionSettings | null,
    settings: LastFrameSettings
  ): LastFrameBuffers {
    this.draw = settings.draw;
    const previous = this.buffers.current;
    const shape = lastFrameShape(size, readsLight, reflection?.isHalfSize ?? false);
    const buffers = this.buffers.fit(renderer, shape);
    // Switching from six levels to one leaves the reflection with a blank image, as does a restore.
    if (!this.frames || previous !== buffers || this.context !== renderer.state) {
      this.frames = new FollowUpFrames(readsLight);
      this.context = renderer.state;
    }
    const input = requestsOf(renderer).inputFrame(renderer, settings.drawsContinuously);
    // Half floats can retain colour from the old scene. Clear the levels read before the next copy.
    if (this.frames.begin(camera, settings, input)) {
      if (readsLight) buffers.clearLevel(renderer, SSIL_LAST_FRAME_LEVEL);
      if (reflection) {
        const traceSize = ssrTraceSize(size, reflection.isHalfSize);
        buffers.clearLevel(renderer, ssrLastFrameLevel(shape, traceSize));
      }
    }
    return buffers;
  }

  /** Frames still to draw. The caller restores the renderer's target. */
  finish(renderer: THREE.WebGLRenderer, frame: THREE.Texture): number {
    this.draw!.copyLastFrame(renderer, this.buffers.current!, frame);
    const left = this.frames!.copied();
    if (left) requestsOf(renderer).askNext();
    return left;
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.frames = null;
    this.context = null;
    this.buffers.release(renderer);
  }
}
