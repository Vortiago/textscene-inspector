import * as THREE from 'three';
import { ssrMipCount, ssrTraceSize } from '../../../godot/rendering/environment/screenSpaceReflection.js';
import { withMipLevels } from '../../pipeline/mipLevels.js';
import { FILTER_RADIUS } from './separableFilter.js';

/** Godot fills each buffer before a read, so none keeps a depth or builds its own mips. */
const STORED = { depthBuffer: false, generateMipmaps: false } as const;

const NEAREST = {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  wrapS: THREE.ClampToEdgeWrapping,
  wrapT: THREE.ClampToEdgeWrapping,
} as const;

const LINEAR = { ...NEAREST, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;

const R32G32B32A32_SFLOAT = { type: THREE.FloatType, format: THREE.RGBAFormat } as const;
const R32_SFLOAT = { type: THREE.FloatType, format: THREE.RedFormat } as const;
const R16G16B16A16_SFLOAT = { type: THREE.HalfFloatType, format: THREE.RGBAFormat } as const;
const R8G8B8A8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat } as const;
const R8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RedFormat } as const;

/** The world buffer a reflection serves, and the project's setting the trace runs at. */
export interface ReflectionShape {
  readonly width: number;
  readonly height: number;
  readonly isHalfSize: boolean;
}

/** One world buffer's reflection buffers, top row first (`ss_effects.cpp:1432`). */
export class ReflectionBuffers {
  readonly shape: ReflectionShape;
  readonly traceSize: { readonly width: number; readonly height: number };
  readonly mipCount: number;
  /** The frame's depth as Godot stores it, which the half-size downsample and resolve read. */
  readonly frameDepth: THREE.WebGLRenderTarget | null;
  /** `RB_HIZ`, and each level as a target, as WebGL reads no level of a texture a draw writes. */
  readonly hiz: THREE.WebGLRenderTarget;
  readonly hizLevels: readonly THREE.WebGLRenderTarget[];
  /** `RB_NORMAL_ROUGHNESS` at half size, null at full size, where the trace reads the frame's. */
  readonly normalRoughness: THREE.WebGLRenderTarget | null;
  /** `RB_SSR` with its mips, and each of its levels as a target. */
  readonly color: THREE.WebGLRenderTarget;
  readonly colorLevels: readonly THREE.WebGLRenderTarget[];
  /** Each level from 1 blurred across, with the rows past each edge, at the 32 bits of Godot's cache. */
  readonly filterAcross: readonly THREE.WebGLRenderTarget[];
  readonly mipLevel: THREE.WebGLRenderTarget;
  /** `RB_FINAL` at half size, null at full size, where the colour pass reads `color` itself. */
  readonly final: THREE.WebGLRenderTarget | null;
  /** `RB_LAST_FRAME` at the trace's size (`ss_effects.cpp:366`): WebGL zeroes a new texture. */
  readonly lastFrame: THREE.WebGLRenderTarget;

  constructor(shape: ReflectionShape) {
    const { width, height, isHalfSize } = shape;
    this.shape = { ...shape };
    this.traceSize = ssrTraceSize({ width, height }, isHalfSize);
    this.mipCount = ssrMipCount(this.traceSize);
    const sized = (options: THREE.RenderTargetOptions, size = this.traceSize) =>
      new THREE.WebGLRenderTarget(size.width, size.height, { ...STORED, ...options });
    const levels = (options: THREE.RenderTargetOptions) =>
      Array.from({ length: this.mipCount }, (_, mip) =>
        sized(options, {
          width: Math.max(1, this.traceSize.width >> mip),
          height: Math.max(1, this.traceSize.height >> mip),
        })
      );
    const chain = (options: THREE.RenderTargetOptions) => withMipLevels(sized(options), this.mipCount);
    this.frameDepth = isHalfSize ? sized({ ...NEAREST, ...R32_SFLOAT }, { width, height }) : null;
    this.hiz = chain({ ...NEAREST, ...R32_SFLOAT, minFilter: THREE.NearestMipmapNearestFilter });
    this.hizLevels = levels({ ...NEAREST, ...R32_SFLOAT });
    this.normalRoughness = isHalfSize ? sized({ ...NEAREST, ...R8G8B8A8_UNORM }) : null;
    this.color = chain({ ...LINEAR, ...R16G16B16A16_SFLOAT, minFilter: THREE.LinearMipmapLinearFilter });
    this.colorLevels = levels({ ...LINEAR, ...R16G16B16A16_SFLOAT });
    this.filterAcross = this.colorLevels
      .slice(1)
      .map(({ width, height }) =>
        sized({ ...NEAREST, ...R32G32B32A32_SFLOAT }, { width, height: height + 2 * FILTER_RADIUS })
      );
    this.mipLevel = sized({ ...NEAREST, ...R8_UNORM });
    this.final = isHalfSize ? sized({ ...LINEAR, ...R16G16B16A16_SFLOAT }, { width, height }) : null;
    this.lastFrame = sized({ ...LINEAR, ...R16G16B16A16_SFLOAT });
  }

  dispose(): void {
    const targets = [
      this.frameDepth,
      this.hiz,
      ...this.hizLevels,
      this.normalRoughness,
      this.color,
      ...this.colorLevels,
      ...this.filterAcross,
      this.mipLevel,
      this.final,
      this.lastFrame,
    ];
    for (const target of targets) target?.dispose();
  }
}
