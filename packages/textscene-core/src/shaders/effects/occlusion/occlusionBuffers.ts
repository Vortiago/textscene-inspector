import * as THREE from 'three';
import {
  ssaoBufferSizes,
  ssaoGatheredSlices,
  SSAO_QUALITY,
  type BufferSize,
  type SsaoBufferSettings,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import {
  AdaptiveBuffers,
  blurSamplerOf,
  DEFAULT_SAMPLER,
  R8_UNORM,
  sliceArray,
  sliceTargets,
  STORED,
} from '../deinterleavedBuffers.js';

const R8G8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RGFormat } as const;

/** The world buffer an occlusion serves, and the project's settings that shape its buffers. */
export interface OcclusionShape {
  readonly width: number;
  readonly height: number;
  readonly project: Pick<SsaoBufferSettings, 'quality' | 'isHalfSize'>;
}

/** One world buffer's SSAO buffers, top row first (`ss_effects.cpp:510-515`, `:1098-1128`). */
export class OcclusionBuffers {
  readonly shape: OcclusionShape;
  readonly sliceSize: BufferSize;
  /** The slices the quality gathers, blurs and interleaves (`ss_effects.cpp:1069`). */
  readonly slices: readonly number[];
  /** `RB_DEINTERLEAVED` and `RB_DEINTERLEAVED_PONG` by slice, as WebGL samples no layer as a 2D texture. */
  readonly deinterleaved: readonly THREE.WebGLRenderTarget[];
  readonly pong: readonly THREE.WebGLRenderTarget[];
  /** Each slice as its last pass writes it, for the interleave, which samples the slices as one array. */
  readonly sliceArray: THREE.WebGLArrayRenderTarget;
  /** What Ultra's adaptive gather reads, null below Ultra. */
  readonly adaptive: AdaptiveBuffers | null;
  /** `RB_FINAL`, the occlusion at the world buffer's size. */
  readonly occlusion: THREE.WebGLRenderTarget;

  constructor(shape: OcclusionShape) {
    const { width, height, project } = shape;
    this.shape = { ...shape, project: { ...project } };
    const { buffer, half } = ssaoBufferSizes({ width, height }, project.isHalfSize);
    this.sliceSize = buffer;
    this.slices = ssaoGatheredSlices(project.quality);
    const blurSampler = { ...blurSamplerOf(project.quality), ...R8G8_UNORM };
    this.deinterleaved = sliceTargets(buffer, blurSampler);
    this.pong = sliceTargets(buffer, blurSampler);
    this.sliceArray = sliceArray(buffer, R8G8_UNORM);
    this.adaptive =
      project.quality === SSAO_QUALITY.ULTRA ? new AdaptiveBuffers(buffer, half, R8G8_UNORM) : null;
    this.occlusion = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R8_UNORM,
    });
  }

  dispose(): void {
    const targets = [...this.deinterleaved, ...this.pong, this.sliceArray, this.occlusion];
    for (const target of targets) target.dispose();
    this.adaptive?.dispose();
  }
}
