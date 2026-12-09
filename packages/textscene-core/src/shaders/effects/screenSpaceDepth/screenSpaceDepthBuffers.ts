import * as THREE from 'three';
import {
  ssaoDepthDownsample,
  ssaoDepthLevelSize,
  SSAO_SLICE_COUNT,
  type SsaoBufferSettings,
  type SsaoDepthDownsample,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import { withMipLevels } from '../../pipeline/mipLevels.js';

/** The world buffer the depth serves, and the project's settings of both effects that read it. */
export interface ScreenSpaceDepthShape {
  readonly width: number;
  readonly height: number;
  readonly project: SsaoBufferSettings;
}

/** `mirror_sampler`, nearest at every level (`ss_effects.cpp:183-190`). */
const MIRROR_SAMPLER = {
  minFilter: THREE.NearestMipmapNearestFilter,
  magFilter: THREE.NearestFilter,
  wrapS: THREE.MirroredRepeatWrapping,
  wrapT: THREE.MirroredRepeatWrapping,
} as const;

/** Godot fills each buffer before a read, so none keeps a depth or builds its own mips. */
const STORED = { depthBuffer: false, generateMipmaps: false } as const;

/** The linear depth SSAO and SSIL gather from, deinterleaved into four slices (`ss_effects.cpp:502-626`). */
export class ScreenSpaceDepthBuffers {
  readonly shape: ScreenSpaceDepthShape;
  readonly downsample: SsaoDepthDownsample;
  /** The frame's depth as Godot's, one minus three's, which the downsample linearises as Godot does. */
  readonly frameDepth: THREE.WebGLRenderTarget;
  /** `RB_LINEAR_DEPTH` from the level the downsample writes first: a half-size frame reads no level 0. */
  readonly linearDepth: THREE.WebGLArrayRenderTarget;

  constructor(shape: ScreenSpaceDepthShape) {
    const { width, height, project } = shape;
    this.shape = { ...shape, project: { ...project } };
    this.downsample = ssaoDepthDownsample(project);
    this.frameDepth = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.FloatType,
      format: THREE.RedFormat,
    });
    const { baseLevel, mipLevels } = this.downsample;
    const base = ssaoDepthLevelSize({ width, height }, baseLevel);
    this.linearDepth = withMipLevels(
      new THREE.WebGLArrayRenderTarget(base.width, base.height, SSAO_SLICE_COUNT, {
        ...STORED,
        ...MIRROR_SAMPLER,
        type: THREE.HalfFloatType,
        format: THREE.RedFormat,
      }),
      1 + mipLevels
    );
  }

  dispose(): void {
    this.frameDepth.dispose();
    this.linearDepth.dispose();
  }
}
