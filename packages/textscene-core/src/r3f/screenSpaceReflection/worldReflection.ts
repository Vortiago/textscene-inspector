/**
 * One world buffer's screen-space reflection, which lives as long as the buffer: its buffers and
 * the camera of its last frame. Each trace reads this frame's prepass and the last frame's colour,
 * and the end of each render copies the finished frame for the next trace
 * (`render_forward_clustered.cpp:2413-2417`).
 */

import * as THREE from 'three';
import { depthCorrection } from '../../godot/math/projection.js';
import type { ScreenSpaceReflection } from '../../resources/environment/types.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import type { PrepassBuffers } from '../screenSpaceEffects/prepassBuffers.js';
import { FittedBuffers } from '../screenSpaceEffects/fittedBuffers.js';
import type {
  ReflectionBuffers,
  ReflectionShape,
} from '../../shaders/effects/reflection/reflectionBuffers.js';
import type { ReflectionDraw } from './reflectionDraw.js';
import { ReflectionFrames } from './reflectionFrames.js';
import { leaveReflection, type ShownReflection } from './ssrUniforms.js';

/** What a trace reads at each render. */
export interface ReflectionSettings {
  ssr: ScreenSpaceReflection;
  /** The project's `screen_space_reflection/half_size`. */
  isHalfSize: boolean;
  draw: ReflectionDraw;
}

/** Flipped, so screen rows run top-down (`ss_effects.cpp:1489`). */
const DEPTH_CORRECTION = new THREE.Matrix4().fromArray(depthCorrection(true));

/** Scratch for one trace. */
const projection = new THREE.Matrix4();
const inverseProjection = new THREE.Matrix4();
const reprojection = new THREE.Matrix4();

export class WorldReflection {
  /** Written by `trace` before it fits the buffers, which only a draw's module can build. */
  private draw: ReflectionDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (renderer, shape: ReflectionShape): ReflectionBuffers =>
      new this.draw!.ReflectionBuffers(renderer, shape),
    (renderer, buffers) => leaveReflection(renderer, shownOf(buffers))
  );
  /** Godot starts both at identity, over a last frame cleared to zero (`ss_effects.cpp:392`). */
  private readonly lastProjection = new THREE.Matrix4();
  private readonly lastView = new THREE.Matrix4();
  private readonly frames = new ReflectionFrames();

  /** The reflection of the last trace, as the colour pass reads it. Null before the first. */
  get reflection(): ShownReflection | null {
    const buffers = this.buffers.current;
    return buffers && shownOf(buffers);
  }

  /** Traces the reflection of the frame `prepass` holds, seen through `camera`, at `settings`. */
  trace(
    renderer: THREE.WebGLRenderer,
    prepass: PrepassBuffers,
    camera: THREE.Camera,
    { ssr, isHalfSize, draw }: ReflectionSettings
  ): void {
    this.draw = draw;
    const { width, height } = prepass.shape;
    const buffers = this.buffers.fit(renderer, { width, height, isHalfSize });
    projection.multiplyMatrices(DEPTH_CORRECTION, camera.projectionMatrix);
    inverseProjection.copy(projection).invert();
    const inputs = {
      depth: prepass.frameDepth,
      normalRoughness: prepass.frameNormalRoughness,
      projection,
      inverseProjection,
      reprojection: this.reprojectionOf(camera),
      isOrthogonal: (camera as THREE.OrthographicCamera).isOrthographicCamera === true,
      maxSteps: ssr.maxSteps,
      fadeIn: ssr.fadeIn,
      fadeOut: ssr.fadeOut,
      depthTolerance: ssr.depthTolerance,
    };
    withFrameStep(renderer, 'Screen-space reflection', () => {
      draw.generateReflection(renderer, buffers, inputs);
    });
  }

  /**
   * Copies the finished `frame` for the next trace, and is true when the preview should draw one
   * more frame to reflect it. The caller restores the renderer's target.
   */
  finish(renderer: THREE.WebGLRenderer, frame: THREE.Texture): boolean {
    this.draw!.copyLastFrame(renderer, this.buffers.current!, frame);
    return this.frames.traced();
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers.release(renderer);
  }

  /**
   * `last_projection * last_view * camera_world * projection^-1` (`render_forward_clustered.cpp:1469-1476`),
   * after which this frame's camera becomes the last frame's.
   */
  private reprojectionOf(camera: THREE.Camera): THREE.Matrix4 {
    reprojection
      .multiplyMatrices(this.lastProjection, this.lastView)
      .multiply(camera.matrixWorld)
      .multiply(inverseProjection);
    this.lastProjection.copy(projection);
    this.lastView.copy(camera.matrixWorldInverse);
    return reprojection;
  }
}

/** What the colour pass reads of `buffers`: the half-size resolve, or the chain at each pixel's mip. */
function shownOf(buffers: ReflectionBuffers): ShownReflection {
  const { final, color, mipLevel } = buffers;
  return final
    ? { reflection: final.texture, mipLevel: mipLevel.texture, resolves: false }
    : { reflection: color.texture, mipLevel: mipLevel.texture, resolves: true };
}
