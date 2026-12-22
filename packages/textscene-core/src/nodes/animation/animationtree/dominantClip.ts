/**
 * The dominant clip of a blend program: the single read-only transport entry an AnimationTree
 * shows, since Godot's Animation panel has no clip picker for one, and its live playhead.
 */

import type { AnimationAction } from 'three';
import { clipTimeOf } from '../../../r3f/animation/actionHelpers';

/** The heaviest clip of `program`, the first of equals, or null for an empty program. */
export function dominantClip<C extends { readonly weight: number }>(program: readonly C[]): C | null {
  return program.reduce<C | null>((best, c) => (best === null || c.weight > best.weight ? c : best), null);
}

/**
 * The clip time of the dominant clip, or null, never 0, where the driver carries no such clip.
 * @perFrame
 */
export function dominantActionTime(
  dominant: { clip: string } | null,
  actions: ReadonlyMap<string, AnimationAction>
): number | null {
  if (!dominant) return null;
  const action = actions.get(dominant.clip);
  return action ? clipTimeOf(action) : null;
}
