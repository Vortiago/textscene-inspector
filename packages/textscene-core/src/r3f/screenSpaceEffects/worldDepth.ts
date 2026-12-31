import * as THREE from 'three';
import { uprightProjection } from '../../shaders/pipeline/godotRows.js';
import type { SsaoBufferSettings } from '../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import type {
  ScreenSpaceDepthBuffers,
  ScreenSpaceDepthShape,
} from '../../shaders/effects/screenSpaceDepth/screenSpaceDepthBuffers.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import type { DepthDraw } from './depthDraw.js';
import { FittedBuffers } from './fittedBuffers.js';
import type { PrepassBuffers } from '../../shaders/pipeline/prepassBuffers.js';

/** Written only by the draw, which hands it on at once. */
const projection = new THREE.Matrix4();

/** What a downsample reads at each render. */
export interface DepthSettings {
  /** The project's settings of both effects, which pick the downsample's mode and levels. */
  project: SsaoBufferSettings;
  draw: DepthDraw;
}

/** The linear depth SSAO and SSIL share, made once a frame (`render_forward_clustered.cpp:1593-1597`). */
export class WorldDepth {
  /** Written by `downsample` before it fits the buffers, which only a draw's module can build. */
  private draw: DepthDraw | null = null;
  private readonly buffers = new FittedBuffers(
    (_renderer, shape: ScreenSpaceDepthShape): ScreenSpaceDepthBuffers =>
      new this.draw!.ScreenSpaceDepthBuffers(shape)
  );

  /** Downsamples the depth `prepass` holds, seen through `camera`, and gives the buffers it fills. */
  downsample(
    renderer: THREE.WebGLRenderer,
    prepass: PrepassBuffers,
    camera: THREE.Camera,
    { project, draw }: DepthSettings
  ): ScreenSpaceDepthBuffers {
    this.draw = draw;
    const { width, height } = prepass.shape;
    const { quality, isHalfSize, ssilQuality, isSsilHalfSize } = project;
    const shaping = { quality, isHalfSize, ssilQuality, isSsilHalfSize };
    const buffers = this.buffers.fit(renderer, { width, height, project: shaping });
    withFrameStep(renderer, 'Depth for SSAO and SSIL', () => {
      draw.downsampleDepth(renderer, buffers, prepass.frameDepth, uprightProjection(camera, projection));
    });
    return buffers;
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers.release(renderer);
  }
}
