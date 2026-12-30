import { scopeOf } from '../resources/liveNode.js';
import { headedLinkOf, type LiveLink, type LiveTree } from './liveSceneTree.js';

/** How many instances enclose the scene that declares `link`'s node. */
const declaringDepth = (link: LiveLink) =>
  scopeOf(link.raw, link.group.scope).instancedScenePaths?.length ?? 0;

/** How many instances enclose the deepest scene a merged instance root opens, or null for another node. */
const openedDepth = ({ step }: LiveLink) =>
  step.isMerged ? (step.scope.instancedScenePaths?.length ?? 0) : null;

/** Whether `root` opens the scene at `depth`: each scene of its chain of inherited roots, as one instance. */
function opensSceneAt(root: LiveLink, depth: number): boolean {
  const deepest = openedDepth(root);
  return deepest !== null && declaringDepth(root) < depth && depth <= deepest;
}

/**
 * The root of the scene that declares the node, as `add_child` under `instantiate` sets the owner.
 *
 * @canonical The owner of a live node, from the nodes above it
 */
export function ownerLinkOf(tree: LiveTree, link: LiveLink, ancestors: readonly LiveLink[]): LiveLink | null {
  if (ancestors.length === 0 || link.raw.isUnowned) return null;
  // A typed child attached under an imported frame still belongs to its declaring scene.
  if (link.raw.importedAs) return headedLinkOf(tree, link);
  const depth = declaringDepth(link);
  for (let index = ancestors.length - 1; index > 0; index--) {
    if (opensSceneAt(ancestors[index]!, depth)) return ancestors[index]!;
  }
  return ancestors[0]!;
}
