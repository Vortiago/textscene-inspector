/**
 * What the semantic linters can know about the types of a node's direct children. A collision
 * shape and a vehicle wheel each attach through `cast_to<…>(get_parent())`, one level only, so a
 * child-presence rule asks about direct children and never walks the subtree.
 */

import { isTypeOpaque } from './parentType.js';
import { descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import type { RawNode } from '../parser/types.js';

/**
 * Whether a direct child is one of `types`, a subclass included, since a subclass inherits the
 * attaching `_notification`. A child whose class this file cannot state counts too: an `instance=`
 * or override heading, or an uncatalogued GDExtension class, has its class elsewhere, and a missed
 * warning beats a false one, the call `resolveNodePath` makes.
 */
export function hasChildOfType(node: RawNode, types: readonly string[]): boolean {
  return node.children.some(
    (child) =>
      isTypeOpaque(child) ||
      // eslint-disable-next-line work/no-nested-scan -- every caller passes a literal list of at most two class names
      types.some((type) => descendsFromClass(child.type, type))
  );
}
