import type { ComputeTraceTarget } from './cpu/frame.js';
import type { SamplerSettings } from './cpu/images.js';

/** An image's texels, row by row, each layer or slice after the last; a texel's samples run one by one. */
export interface ComputeImage {
  readonly width: number;
  readonly height: number;
  /** Layers or depth; 1 where the caller gives none. */
  readonly depth?: number;
  /** Godot's `DataFormat` name, `DATA_FORMAT_R32_UINT`. */
  readonly format: string;
  readonly bytes: ArrayBuffer;
  readonly sampler?: SamplerSettings;
  /** The values each texel holds, 1 where the caller gives none; more only for a multisample texture. */
  readonly samples?: number;
}

/** What a caller binds at one set and binding: a buffer's bytes or an image. */
export interface ComputeBinding {
  readonly set: number;
  readonly binding: number;
  readonly buffer?: ArrayBuffer;
  readonly image?: ComputeImage;
  /** One image per element of an array of images or textures. */
  readonly images?: readonly ComputeImage[];
  /** A `sampler` resource's settings, which a texture read through `sampler2D(texture, sampler)` takes. */
  readonly sampler?: SamplerSettings;
}

export interface SpecializationValue {
  readonly id: number;
  readonly value: number | boolean;
}

/** One dispatch: the workgroup counts, what it binds, and what may change from one dispatch to the next. */
export interface ComputeDispatch {
  readonly groups: readonly [number, number, number];
  readonly bindings: readonly ComputeBinding[];
  readonly pushConstant?: ArrayBuffer;
  readonly specialization?: readonly SpecializationValue[];
  /** Loop passes and calls the dispatch may run before it stops; a runaway loop ends there. */
  readonly stepLimit?: number;
  /** One invocation whose statements the result lists; a traced dispatch runs on the CPU. */
  readonly trace?: ComputeTraceTarget;
}
