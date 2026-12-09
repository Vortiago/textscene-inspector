import { ssrTraceSize } from './screenSpaceReflection.js';

interface BufferSize {
  width: number;
  height: number;
}

/** The last frame's size and its levels, which SSR and SSIL read. */
export interface LastFrameShape {
  readonly width: number;
  readonly height: number;
  readonly levels: number;
}

/** The level SSIL's gather samples (`ssil.glsl:211`), the last of the six it keeps (`ss_effects.cpp:375-377`). */
export const SSIL_LAST_FRAME_LEVEL = 5;

/** `allocate_last_frame_buffer`: the internal size, halved for a half-size SSR alone (`ss_effects.cpp:366-377`). */
export function lastFrameShape(
  internal: BufferSize,
  readsSsil: boolean,
  isSsrHalfSize: boolean
): LastFrameShape {
  const isHalved = !readsSsil && isSsrHalfSize;
  const { width, height } = ssrTraceSize(internal, isHalved);
  return { width, height, levels: readsSsil ? SSIL_LAST_FRAME_LEVEL + 1 : 1 };
}

/** `width >> level` and `height >> level`, at least 1, as a level of a texture is. */
export function lastFrameLevelSize(shape: LastFrameShape, level: number): BufferSize {
  return { width: Math.max(1, shape.width >> level), height: Math.max(1, shape.height >> level) };
}

/** The level SSR reads: level 1 where SSIL keeps the frame at full size for a half-size trace (`ss_effects.cpp:1635-1639`). */
export function ssrLastFrameLevel(shape: LastFrameShape, traceSize: BufferSize): number {
  const isTraceSize = shape.width === traceSize.width && shape.height === traceSize.height;
  return isTraceSize ? 0 : 1;
}
