/** What the opaque sort of one draw reads from its material. */
export interface OpaqueDrawKey {
  /** The material's `render_priority`, -128 to 127. */
  priority: number;
  /** Where Godot first builds the material's shader, from 1. Zero for a material with no rank. */
  shaderRank: number;
  /** Where Godot first builds the material, from 1. Zero for a material with no rank. */
  materialRank: number;
}

// render_forward_clustered.h:517, scene_shader_forward_clustered.cpp:582-584
/**
 * The key stores the priority plus 128, so a signed comparison keeps its order.
 * @perFrame
 */
export function compareOpaqueDraws(a: OpaqueDrawKey, b: OpaqueDrawKey): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.shaderRank !== b.shaderRank) return a.shaderRank - b.shaderRank;
  return a.materialRank - b.materialRank;
}

/** What the alpha sort of one draw reads: its material, its instance and its place in the instance. */
export interface TransparentDrawKey {
  /** The `render_priority` of the draw's material, which a Sprite3D or a Label3D sets from its own. */
  priority: number;
  /** The instance's depth, `instanceSortDepth`. */
  depth: number;
  /** The instance's place in the list, which keeps the draws of one instance together at a tie of depth. */
  instanceOrder: number;
  /** Godot's index of the surface in its mesh. */
  surfaceIndex: number;
  /** 0 for the surface's own material, then each `next_pass`, the overlay and the overlay's links. */
  pass: number;
}

// render_forward_clustered.h:713-717, render_forward_clustered.cpp:942, :4147-4148, sort_array.h:51, :298-302
/**
 * The list holds each instance's draws in turn, newest first, and a sort of 16 or fewer keeps a tie's order.
 * @perFrame
 */
export function compareTransparentDraws(a: TransparentDrawKey, b: TransparentDrawKey): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.depth !== b.depth) return b.depth - a.depth;
  // Godot's introsort can reorder a tie past 16 draws, which the previewer does not copy.
  if (a.instanceOrder !== b.instanceOrder) return a.instanceOrder - b.instanceOrder;
  if (a.surfaceIndex !== b.surfaceIndex) return b.surfaceIndex - a.surfaceIndex;
  return b.pass - a.pass;
}
