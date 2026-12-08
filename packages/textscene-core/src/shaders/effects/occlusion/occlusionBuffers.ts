import * as THREE from 'three';
import {
  ssaoBufferSizes,
  ssaoDepthDownsample,
  ssaoDepthLevelSize,
  ssaoGatheredSlices,
  SSAO_QUALITY,
  type BufferSize,
  type SsaoBufferSettings,
  type SsaoDepthDownsample,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import { withMipLevels } from '../../pipeline/mipLevels.js';

/** The four deinterleaved slices of each buffer (`ss_effects.cpp:1145-1149`). */
export const SLICE_COUNT = 4;

/** Godot fills each buffer before a read, so none keeps a depth or builds its own mips. */
const STORED = { depthBuffer: false, generateMipmaps: false } as const;

/** `CANVAS_ITEM_TEXTURE_FILTER_LINEAR` with `REPEAT_DISABLED`, Godot's default sampler. */
const DEFAULT_SAMPLER = {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  wrapS: THREE.ClampToEdgeWrapping,
  wrapT: THREE.ClampToEdgeWrapping,
} as const;

/** `mirror_sampler`, linear with the nearest mip (`ss_effects.cpp:61-67`). */
const MIRROR_SAMPLER = {
  minFilter: THREE.LinearMipmapNearestFilter,
  magFilter: THREE.LinearFilter,
  wrapS: THREE.MirroredRepeatWrapping,
  wrapT: THREE.MirroredRepeatWrapping,
} as const;

const R16_SFLOAT = { type: THREE.HalfFloatType, format: THREE.RedFormat } as const;
const R8G8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RGFormat } as const;
const R8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RedFormat } as const;

/** The world buffer an occlusion serves, and the project's settings that shape its buffers. */
export interface OcclusionShape {
  readonly width: number;
  readonly height: number;
  readonly project: SsaoBufferSettings;
}

/**
 * One world buffer's SSAO buffers, as `downsample_depth` and `ssao_allocate_buffers` size them
 * (`ss_effects.cpp:510-515`, `:1098-1128`). Each holds Godot's rows, top row first.
 */
export class OcclusionBuffers {
  readonly shape: OcclusionShape;
  readonly downsample: SsaoDepthDownsample;
  readonly sliceSize: BufferSize;
  readonly importanceSize: BufferSize;
  /** The slices the quality gathers, blurs and interleaves (`ss_effects.cpp:1069`). */
  readonly slices: readonly number[];
  /** `RB_LINEAR_DEPTH` from the level the downsample writes first: a half-size frame reads no level 0. */
  readonly linearDepth: THREE.WebGLArrayRenderTarget;
  /** `RB_DEINTERLEAVED` and `RB_DEINTERLEAVED_PONG` by slice, as WebGL samples no layer as a 2D texture. */
  readonly deinterleaved: readonly THREE.WebGLRenderTarget[];
  readonly pong: readonly THREE.WebGLRenderTarget[];
  /** A copy of the slices, for the passes that sample them as one array through the default sampler. */
  readonly sliceArray: THREE.WebGLArrayRenderTarget;
  /** Ultra's `RB_IMPORTANCE_MAP` and `RB_IMPORTANCE_PONG`, null below Ultra. */
  readonly importance: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null;
  /** `RB_FINAL`, the occlusion at the world buffer's size. */
  readonly occlusion: THREE.WebGLRenderTarget;

  constructor(shape: OcclusionShape) {
    const { width, height, project } = shape;
    this.shape = { ...shape, project: { ...project } };
    this.downsample = ssaoDepthDownsample(project);
    const { baseLevel, mipLevels } = this.downsample;
    const base = ssaoDepthLevelSize({ width, height }, baseLevel);
    this.linearDepth = withMipLevels(
      new THREE.WebGLArrayRenderTarget(base.width, base.height, SLICE_COUNT, {
        ...STORED,
        ...MIRROR_SAMPLER,
        ...R16_SFLOAT,
      }),
      1 + mipLevels
    );
    const { buffer, half } = ssaoBufferSizes({ width, height }, project.isHalfSize);
    this.sliceSize = buffer;
    this.importanceSize = half;
    this.slices = ssaoGatheredSlices(project.quality);
    // Very Low blurs through the default sampler, every other quality through the mirror sampler (`:1347-1363`).
    const blurSampler =
      project.quality === SSAO_QUALITY.VERY_LOW
        ? DEFAULT_SAMPLER
        : { ...MIRROR_SAMPLER, minFilter: THREE.LinearFilter };
    this.deinterleaved = slices(buffer, blurSampler);
    this.pong = slices(buffer, blurSampler);
    this.sliceArray = new THREE.WebGLArrayRenderTarget(buffer.width, buffer.height, SLICE_COUNT, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R8G8_UNORM,
    });
    const importance = () =>
      new THREE.WebGLRenderTarget(half.width, half.height, { ...STORED, ...DEFAULT_SAMPLER, ...R8_UNORM });
    this.importance = project.quality === SSAO_QUALITY.ULTRA ? [importance(), importance()] : null;
    this.occlusion = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R8_UNORM,
    });
  }

  dispose(): void {
    const targets = [
      this.linearDepth,
      ...this.deinterleaved,
      ...this.pong,
      this.sliceArray,
      ...(this.importance ?? []),
      this.occlusion,
    ];
    for (const target of targets) target.dispose();
  }
}

function slices(
  { width, height }: BufferSize,
  sampler: THREE.RenderTargetOptions
): THREE.WebGLRenderTarget[] {
  return Array.from(
    { length: SLICE_COUNT },
    () => new THREE.WebGLRenderTarget(width, height, { ...STORED, ...sampler, ...R8G8_UNORM })
  );
}
