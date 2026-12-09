import * as THREE from 'three';
import { TexelSum } from '../template/compute/texelSum.js';
import {
  SSAO_QUALITY,
  SSAO_SLICE_COUNT,
  type BufferSize,
  type SsaoQuality,
} from '../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';

export const R8_UNORM = { type: THREE.UnsignedByteType, format: THREE.RedFormat } as const;

/** Godot fills each buffer before a read, so none keeps a depth or builds its own mips. */
export const STORED = { depthBuffer: false, generateMipmaps: false } as const;

export const R16G16B16A16_SFLOAT = { type: THREE.HalfFloatType, format: THREE.RGBAFormat } as const;

/** `CANVAS_ITEM_TEXTURE_FILTER_LINEAR` with `REPEAT_DISABLED`, Godot's default sampler. */
export const DEFAULT_SAMPLER = {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  wrapS: THREE.ClampToEdgeWrapping,
  wrapT: THREE.ClampToEdgeWrapping,
} as const;

/** `mirror_sampler` (`ss_effects.cpp:183-190`), at a level a blur reads alone. */
const MIRROR_SAMPLER = {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  wrapS: THREE.MirroredRepeatWrapping,
  wrapT: THREE.MirroredRepeatWrapping,
} as const;

/** Very Low blurs through the default sampler, the rest the mirror one (`ss_effects.cpp:1347-1363`). */
export const blurSamplerOf = (quality: SsaoQuality): THREE.RenderTargetOptions =>
  quality === SSAO_QUALITY.VERY_LOW ? DEFAULT_SAMPLER : MIRROR_SAMPLER;

/** One target per deinterleaved slice, as WebGL samples no layer of an array as a 2D texture. */
export function sliceTargets(
  { width, height }: BufferSize,
  options: THREE.RenderTargetOptions
): THREE.WebGLRenderTarget[] {
  return Array.from(
    { length: SSAO_SLICE_COUNT },
    () => new THREE.WebGLRenderTarget(width, height, { ...STORED, ...options })
  );
}

/** The four slices as one array, which the interleave and the importance map sample. */
export const sliceArray = ({ width, height }: BufferSize, options: THREE.RenderTargetOptions) =>
  new THREE.WebGLArrayRenderTarget(width, height, SSAO_SLICE_COUNT, {
    ...STORED,
    ...DEFAULT_SAMPLER,
    ...options,
  });

/** Ultra's base gather, importance map and importance total (`ss_effects.cpp:1255-1311`, `:868-926`). */
export class AdaptiveBuffers {
  /** `RB_DEINTERLEAVED_PONG` as the base gather writes it: the importance map gathers its layers. */
  readonly base: THREE.WebGLArrayRenderTarget;
  /** `RB_IMPORTANCE_MAP` and `RB_IMPORTANCE_PONG`. */
  readonly importance: THREE.WebGLRenderTarget;
  readonly importancePong: THREE.WebGLRenderTarget;
  /** Each invocation's adds into `counter.sum`, a texel each, and their total. */
  readonly counterAdds: THREE.WebGLRenderTarget;
  readonly counterTotal = new TexelSum();

  constructor(slice: BufferSize, half: BufferSize, baseFormat: THREE.RenderTargetOptions) {
    this.base = sliceArray(slice, baseFormat);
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
