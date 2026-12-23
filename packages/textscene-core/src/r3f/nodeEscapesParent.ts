/**
 * Whether a parsed node starts clear of its parent's transform and visibility, by the rule in
 * `godot/scene/parentSpace.ts`. The mounted scene and the passes that run before anything mounts ask it
 * alike, so both break the chain at the same node.
 */

import type { LiveNode } from '../resources/liveNode.js';
import { isTypeUnknowable } from '../parser/typeUnknowable.js';
import { escapesParentSpace, type SpaceFamily } from '../godot/scene/parentSpace.js';

/** A node whose class no loaded file states stays with its parent. */
export function nodeEscapesParent(node: LiveNode, parentFamily: SpaceFamily | null): boolean {
  return !isTypeUnknowable(node) && escapesParentSpace(parentFamily, node.type);
}
