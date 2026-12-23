import type { TscnNode } from '../../parser/types.js';
import { joinPath } from '../../utils/nodePath.js';
import { isViewportBoundary } from './viewportBoundary.js';

/** Walks the raw parsed tree, so the viewport of an unloaded sub-scene joins on a later render. */
export function collectNestedViewportPaths(node: TscnNode, path: string): string[] {
  const found: string[] = [];

  const walk = (children: readonly TscnNode[], parentPath: string): void => {
    for (const child of children) {
      const childPath = joinPath(parentPath, child.name);
      if (isViewportBoundary(child.type)) {
        found.push(childPath);
        // A viewport nested in that one is its own pass's dependency, and the
        // driver resolves transitive chains.
        continue;
      }
      walk(child.children, childPath);
    }
  };

  walk(node.children, path);
  return found;
}
