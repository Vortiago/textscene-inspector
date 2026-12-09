import * as THREE from 'three';
import {
  ssaoBufferSizes,
  ssaoDepthDownsample,
  ssaoDepthLevelSize,
  ssaoGatheredSlices,
  SSAO_QUALITY,
  SSAO_SLICE_COUNT,
  type BufferSize,
  type SsaoBufferSettings,
  type SsaoDepthDownsample,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import { withMipLevels } from '../../pipeline/mipLevels.js';
import { TexelSum } from '../../template/compute/texelSum.js';

/** Godot fills each buffer before a read, so none keeps a depth or builds its own mips. */
const STORED = { depthBuffer: false, generateMipmaps: false } as const;

/** `CANVAS_ITEM_TEXTURE_FILTER_LINEAR` with `REPEAT_DISABLED`, Godot's default sampler. */
const DEFAULT_SAMPLER = {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  wrapS: THREE.ClampToEdgeWrapping,
  wrapT: THREE.ClampToEdgeWrapping,
} as const;

/** `mirror_sampler`, nearest at every level (`ss_effects.cpp:183-190`). */
const MIRROR_SAMPLER = {
  minFilter: THREE.NearestMipmapNearestFilter,
  magFilter: THREE.NearestFilter,
  wrapS: THREE.MirroredRepeatWrapping,
  wrapT: THREE.MirroredRepeatWrapping,
} as const;

const R16_SFLOAT = { type: THREE.HalfFloatType, format: THREE.RedFormat } as const;
const R32_SFLOAT = { type: THREE.FloatType, format: THREE.RedFormat } as const;
const R8G8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RGFormat } as const;
const R8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RedFormat } as const;

/** The world buffer an occlusion serves, and the project's settings that shape its buffers. */
export interface OcclusionShape {
  readonly width: number;
  readonly height: number;
  readonly project: SsaoBufferSettings;
}

/** One world buffer's SSAO buffers, top row first (`ss_effects.cpp:510-515`, `:1098-1128`). */
export class OcclusionBuffers {
  readonly shape: OcclusionShape;
  readonly downsample: SsaoDepthDownsample;
  readonly sliceSize: BufferSize;
  /** The slices the quality gathers, blurs and interleaves (`ss_effects.cpp:1069`). */
  readonly slices: readonly number[];
  /** The frame's depth as Godot's, one minus three's, which the downsample linearises as Godot does. */
  readonly frameDepth: THREE.WebGLRenderTarget;
  /** `RB_LINEAR_DEPTH` from the level the downsample writes first: a half-size frame reads no level 0. */
  readonly linearDepth: THREE.WebGLArrayRenderTarget;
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
    this.downsample = ssaoDepthDownsample(project);
    this.frameDepth = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      ...R32_SFLOAT,
    });
    const { baseLevel, mipLevels } = this.downsample;
    const base = ssaoDepthLevelSize({ width, height }, baseLevel);
    this.linearDepth = withMipLevels(
      new THREE.WebGLArrayRenderTarget(base.width, base.height, SSAO_SLICE_COUNT, {
        ...STORED,
        ...MIRROR_SAMPLER,
        ...R16_SFLOAT,
      }),
      1 + mipLevels
    );
    const { buffer, half } = ssaoBufferSizes({ width, height }, project.isHalfSize);
    this.sliceSize = buffer;
    this.slices = ssaoGatheredSlices(project.quality);
    // Very Low blurs through the default sampler, the rest through the mirror sampler (`:1347-1363`).
    const blurSampler =
      project.quality === SSAO_QUALITY.VERY_LOW
        ? DEFAULT_SAMPLER
        : { ...MIRROR_SAMPLER, minFilter: THREE.NearestFilter };
    this.deinterleaved = slices(buffer, blurSampler);
    this.pong = slices(buffer, blurSampler);
    this.sliceArray = new THREE.WebGLArrayRenderTarget(buffer.width, buffer.height, SSAO_SLICE_COUNT, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R8G8_UNORM,
    });
    this.adaptive = project.quality === SSAO_QUALITY.ULTRA ? new AdaptiveBuffers(buffer, half) : null;
    this.occlusion = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R8_UNORM,
    });
  }

  dispose(): void {
    const targets = [this.linearDepth, ...this.deinterleaved, ...this.pong, this.sliceArray, this.occlusion];
    for (const target of targets) target.dispose();
    this.adaptive?.dispose();
  }
}

/** Ultra's base gather, its importance map and the importance's total (`ss_effects.cpp:1255-1311`). */
export class AdaptiveBuffers {
  /** `RB_DEINTERLEAVED_PONG` as the base gather writes it: the importance map gathers its layers. */
  readonly base: THREE.WebGLArrayRenderTarget;
  /** `RB_IMPORTANCE_MAP` and `RB_IMPORTANCE_PONG`. */
  readonly importance: THREE.WebGLRenderTarget;
  readonly importancePong: THREE.WebGLRenderTarget;
  /** Each invocation's adds into `counter.sum`, a texel each, and their total. */
  readonly counterAdds: THREE.WebGLRenderTarget;
  readonly counterTotal = new TexelSum();

  constructor(slice: BufferSize, half: BufferSize) {
    this.base = new THREE.WebGLArrayRenderTarget(slice.width, slice.height, SSAO_SLICE_COUNT, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R8G8_UNORM,
    });
    const importance = () =>
      new THREE.WebGLRenderTarget(half.width, half.height, { ...STORED, ...DEFAULT_SAMPLER, ...R8_UNORM });
    this.importance = importance();
    this.importancePong = importance();
    // Godot dispatches whole groups of 8, and every invocation adds, inside the map or not.
    const [width, height] = [Math.ceil(half.width / 8) * 8, Math.ceil(half.height / 8) * 8];
    this.counterAdds = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      type: THREE.FloatType,
      format: THREE.RedFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.counterTotal.fit(width, height);
  }

  dispose(): void {
    for (const target of [this.base, this.importance, this.importancePong, this.counterAdds])
      target.dispose();
    this.counterTotal.dispose();
  }
}

function slices(
  { width, height }: BufferSize,
  sampler: THREE.RenderTargetOptions
): THREE.WebGLRenderTarget[] {
  return Array.from(
    { length: SSAO_SLICE_COUNT },
    () => new THREE.WebGLRenderTarget(width, height, { ...STORED, ...sampler, ...R8G8_UNORM })
  );
}
