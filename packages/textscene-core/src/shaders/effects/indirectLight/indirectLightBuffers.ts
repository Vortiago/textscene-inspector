import * as THREE from 'three';
import {
  ssaoBufferSizes,
  ssaoGatheredSlices,
  SSAO_QUALITY,
  type BufferSize,
} from '../../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import type { SsilProjectSettings } from '../../../godot/rendering/environment/screenSpaceIndirectLighting.js';
import {
  AdaptiveBuffers,
  blurSamplerOf,
  DEFAULT_SAMPLER,
  R8_UNORM,
  sliceArray,
  sliceTargets,
  STORED,
} from '../deinterleavedBuffers.js';

const R16G16B16A16_SFLOAT = { type: THREE.HalfFloatType, format: THREE.RGBAFormat } as const;

/** Edges are read with `imageLoad`, at the texel. */
const EDGES = { ...R8_UNORM, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;

/** The world buffer an indirect light serves, and the project's settings that shape its buffers. */
export interface IndirectLightShape {
  readonly width: number;
  readonly height: number;
  readonly project: Pick<SsilProjectSettings, 'quality' | 'isHalfSize'>;
}

/** One world buffer's SSIL buffers, top row first (`ss_effects.cpp:684-722`). */
export class IndirectLightBuffers {
  readonly shape: IndirectLightShape;
  readonly sliceSize: BufferSize;
  /** The slices the quality gathers, blurs and interleaves (`ss_effects.cpp:651`). */
  readonly slices: readonly number[];
  /** `RB_DEINTERLEAVED` and `RB_DEINTERLEAVED_PONG` by slice. */
  readonly deinterleaved: readonly THREE.WebGLRenderTarget[];
  readonly pong: readonly THREE.WebGLRenderTarget[];
  /** Each slice as its last pass writes it, for the interleave, which samples the slices as one array. */
  readonly sliceArray: THREE.WebGLArrayRenderTarget;
  /** `RB_EDGES` by slice, as the gather writes them and the blur reads them. */
  readonly edges: readonly THREE.WebGLRenderTarget[];
  /** `RB_EDGES` as one array, which the smart interleave reads. */
  readonly edgesArray: THREE.WebGLArrayRenderTarget;
  /** What Ultra's adaptive gather reads, null below Ultra. */
  readonly adaptive: AdaptiveBuffers | null;
  /** The base gather's weights by slice, which the adaptive gather loads as it writes `edges`. */
  readonly baseWeights: readonly THREE.WebGLRenderTarget[] | null;
  /** `RB_FINAL`, the indirect light at the world buffer's size. */
  readonly light: THREE.WebGLRenderTarget;

  constructor(shape: IndirectLightShape) {
    const { width, height, project } = shape;
    this.shape = { ...shape, project: { ...project } };
    const { buffer, half } = ssaoBufferSizes({ width, height }, project.isHalfSize);
    this.sliceSize = buffer;
    this.slices = ssaoGatheredSlices(project.quality);
    const blurSampler = { ...blurSamplerOf(project.quality), ...R16G16B16A16_SFLOAT };
    this.deinterleaved = sliceTargets(buffer, blurSampler);
    this.pong = sliceTargets(buffer, blurSampler);
    this.sliceArray = sliceArray(buffer, R16G16B16A16_SFLOAT);
    this.edges = sliceTargets(buffer, EDGES);
    this.edgesArray = sliceArray(buffer, EDGES);
    const isUltra = project.quality === SSAO_QUALITY.ULTRA;
    this.adaptive = isUltra ? new AdaptiveBuffers(buffer, half, R16G16B16A16_SFLOAT) : null;
    this.baseWeights = isUltra ? sliceTargets(buffer, EDGES) : null;
    this.light = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
      ...DEFAULT_SAMPLER,
      ...R16G16B16A16_SFLOAT,
    });
  }

  dispose(): void {
    const targets = [
      ...this.deinterleaved,
      ...this.pong,
      this.sliceArray,
      ...this.edges,
      this.edgesArray,
      ...(this.baseWeights ?? []),
      this.light,
    ];
    for (const target of targets) target.dispose();
    this.adaptive?.dispose();
  }
}
