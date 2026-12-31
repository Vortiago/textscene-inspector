/**
 * One world buffer's screen-space ambient occlusion, which lives as long as the buffer: its buffers,
 * shaped by the frame and the project's settings (`ss_effects.cpp:1098-1128`).
 */

import * as THREE from 'three';
import { uprightProjection } from '../../shaders/pipeline/godotRows.js';
import type { ScreenSpaceAmbientOcclusion } from '../../resources/environment/types.js';
import type { SsaoProjectSettings } from '../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { leaveSlot } from '../sharedTexture.js';
import type { PrepassBuffers } from '../../shaders/pipeline/prepassBuffers.js';
import { FittedBuffers } from '../screenSpaceEffects/fittedBuffers.js';
import type { OcclusionBuffers, OcclusionShape } from '../../shaders/effects/occlusion/occlusionBuffers.js';
import type { ScreenSpaceDepthBuffers } from '../../shaders/effects/screenSpaceDepth/screenSpaceDepthBuffers.js';
import type { OcclusionDraw } from './occlusionDraw.js';
import { occlusionSlot } from './ssaoUniforms.js';

/** Written only by the draw, which hands it on at once. */
const projection = new THREE.Matrix4();

/** What a generation reads at each render. */
export interface OcclusionSettings {
  ssao: ScreenSpaceAmbientOcclusion;
  project: SsaoProjectSettings;
  draw: OcclusionDraw;
}

export class WorldOcclusion {
  /** Written by `generate` before it fits the buffers, which only a draw's module can build. */
  private draw: OcclusionDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (_renderer, shape: OcclusionShape): OcclusionBuffers => new this.draw!.OcclusionBuffers(shape),
    (renderer, buffers) => leaveSlot(renderer, occlusionSlot, buffers.occlusion.texture)
  );

  /** The occlusion of the last generation, as the colour pass reads it. Null before the first. */
  get occlusion(): THREE.Texture | null {
    return this.buffers.current?.occlusion.texture ?? null;
  }

  /** Draws the occlusion of the frame `prepass` and `depth` hold, seen through `camera`, at `settings`. */
  generate(
    renderer: THREE.WebGLRenderer,
    prepass: PrepassBuffers,
    depth: ScreenSpaceDepthBuffers,
    camera: THREE.Camera,
    { ssao, project, draw }: OcclusionSettings
  ): void {
    this.draw = draw;
    const { width, height } = prepass.shape;
    const { quality, isHalfSize } = project;
    const buffers = this.buffers.fit(renderer, { width, height, project: { quality, isHalfSize } });
    withFrameStep(renderer, 'Screen-space ambient occlusion', () => {
      draw.generateOcclusion(renderer, buffers, {
        depth,
        normalRoughness: prepass.frameNormalRoughness,
        projection: uprightProjection(camera, projection),
        ssao,
        project,
      });
    });
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers.release(renderer);
  }
}
