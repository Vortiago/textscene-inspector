import * as THREE from 'three';
import { depthCorrection } from '../../godot/math/projection.js';
import { SSIL_LAST_FRAME_LEVEL } from '../../godot/rendering/environment/screenSpaceLastFrame.js';
import type { SsilProjectSettings } from '../../godot/rendering/environment/screenSpaceIndirectLighting.js';
import type { ScreenSpaceIndirectLighting } from '../../resources/environment/types.js';
import type {
  IndirectLightBuffers,
  IndirectLightShape,
} from '../../shaders/effects/indirectLight/indirectLightBuffers.js';
import type { LastFrameBuffers } from '../../shaders/effects/lastFrame/lastFrameBuffers.js';
import type { ScreenSpaceDepthBuffers } from '../../shaders/effects/screenSpaceDepth/screenSpaceDepthBuffers.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { leaveSlot } from '../sharedTexture.js';
import { FittedBuffers } from '../screenSpaceEffects/fittedBuffers.js';
import type { PrepassBuffers } from '../screenSpaceEffects/prepassBuffers.js';
import type { IndirectLightDraw } from './indirectLightDraw.js';
import { indirectLightSlot } from './ssilUniforms.js';

/** What a generation reads at each render. */
export interface IndirectLightSettings {
  ssil: ScreenSpaceIndirectLighting;
  project: SsilProjectSettings;
  draw: IndirectLightDraw;
}

/** Flipped, so screen rows run top-down (`render_forward_clustered.cpp:1445-1446`). */
const DEPTH_CORRECTION = new THREE.Matrix4().fromArray(depthCorrection(true));

/** Scratch for one generation. */
const projection = new THREE.Matrix4();
const inverseProjection = new THREE.Matrix4();
const view = new THREE.Matrix4();
const reprojection = new THREE.Matrix4();

/** One world buffer's screen-space indirect light, which lives as long as the buffer, and the camera of its last frame. */
export class WorldIndirectLight {
  /** Written by `generate` before it fits the buffers, which only a draw's module can build. */
  private draw: IndirectLightDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (_renderer, shape: IndirectLightShape): IndirectLightBuffers =>
      new this.draw!.IndirectLightBuffers(shape),
    (renderer, buffers) => leaveSlot(renderer, indirectLightSlot, buffers.light.texture)
  );
  /** Godot starts both at identity, over a last frame cleared to zero (`ss_effects.cpp:394`). */
  private readonly lastProjection = new THREE.Matrix4();
  private readonly lastView = new THREE.Matrix4();

  /** The light of the last generation, as the colour pass reads it. Null before the first. */
  get light(): THREE.Texture | null {
    return this.buffers.current?.light.texture ?? null;
  }

  /** Draws the indirect light of the frame `prepass` and `depth` hold over `lastFrame`, seen through `camera`. */
  generate(
    renderer: THREE.WebGLRenderer,
    frame: { prepass: PrepassBuffers; depth: ScreenSpaceDepthBuffers; lastFrame: LastFrameBuffers },
    camera: THREE.Camera,
    { ssil, project, draw }: IndirectLightSettings
  ): void {
    this.draw = draw;
    const { prepass, depth, lastFrame } = frame;
    const { width, height } = prepass.shape;
    const { quality, isHalfSize } = project;
    const buffers = this.buffers.fit(renderer, { width, height, project: { quality, isHalfSize } });
    withFrameStep(renderer, 'Screen-space indirect lighting', () => {
      draw.generateIndirectLight(renderer, buffers, {
        depth,
        normalRoughness: prepass.frameNormalRoughness,
        lastFrame: lastFrame.levels[SSIL_LAST_FRAME_LEVEL]!.texture,
        projection: camera.projectionMatrix,
        reprojection: this.reprojectionOf(camera),
        ssil,
        project,
      });
    });
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers.release(renderer);
  }

  /**
   * `last_projection * last_view^-1 * view * projection^-1`, with the camera's origin dropped from
   * each view as Godot drops it (`render_forward_clustered.cpp:1441-1454`).
   */
  private reprojectionOf(camera: THREE.Camera): THREE.Matrix4 {
    projection.multiplyMatrices(DEPTH_CORRECTION, camera.projectionMatrix);
    inverseProjection.copy(projection).invert();
    view.copy(camera.matrixWorld).setPosition(0, 0, 0);
    reprojection
      .multiplyMatrices(this.lastProjection, this.lastView)
      .multiply(view)
      .multiply(inverseProjection);
    this.lastProjection.copy(projection);
    this.lastView.copy(view).invert();
    return reprojection;
  }
}
