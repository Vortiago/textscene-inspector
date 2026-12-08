export const UNORM16_MAX = 65535;

/**
 * `(uint16_t)CLAMP(value * 65535, 0, 65535)`: the cast truncates.
 * @perFrame
 */
export function unorm16(value: number): number {
  return Math.trunc(Math.min(Math.max(Math.fround(value * UNORM16_MAX), 0), UNORM16_MAX));
}

/** A stored unorm16 as the GPU reads it. */
export function fromUnorm16(stored: number): number {
  return Math.fround(stored / UNORM16_MAX);
}

// rendering_server.cpp:846, renderer_canvas_render_rd.cpp:276
/** A bone weight as the vertex stage reads it, stored as a unorm16. */
export function storedBoneWeight(weight: number): number {
  return fromUnorm16(unorm16(weight));
}
