/** What the opaque sort of one draw reads from its material. */
export interface OpaqueDrawKey {
  /** The material's `render_priority`, -128 to 127. */
  priority: number;
  /** Where Godot first builds the material's shader, from 1. Zero for a material with no rank. */
  shaderRank: number;
  /** Where Godot first builds the material, from 1. Zero for a material with no rank. */
  materialRank: number;
}

const BYTE_MASK = 0xff;

// The priority fills 8 unsigned bits (render_forward_clustered.cpp:4161), so a negative one draws after 127.
/**
 * The material fields of the opaque sort key, most significant first (`render_forward_clustered.h:517`).
 * @perFrame
 */
export function compareOpaqueDraws(a: OpaqueDrawKey, b: OpaqueDrawKey): number {
  const byPriority = (a.priority & BYTE_MASK) - (b.priority & BYTE_MASK);
  if (byPriority !== 0) return byPriority;
  if (a.shaderRank !== b.shaderRank) return a.shaderRank - b.shaderRank;
  return a.materialRank - b.materialRank;
}
