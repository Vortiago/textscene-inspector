import { headingFile, headingLine } from '../../../../parser/overridePropertyWrites.js';
import { compareLoadOrder, fileInstanceAt, loadOrderOf } from '../../../../r3f/loadOrder.js';
import { headedLinkOf, type LiveLink, type LiveTree } from '../../../../r3f/liveSceneTree.js';
import { relativeTo } from '../../../../utils/nodePath.js';
import type { OverridePhase } from '../../../../core/NodeRegistry.js';

/** The properties of the heading that adds `link`: for a node of a GLB, the heading of its instance. */
function birthPropertiesOf(link: LiveLink, tree: LiveTree): Record<string, string> {
  return link.raw.importedAs ? headedLinkOf(tree, link).step.node.rawProperties : link.raw.rawProperties;
}

export function attachmentLoad(link: LiveLink, tree: LiveTree, layer: OverridePhase) {
  const order = loadOrderOf(link, tree, layer);
  const root = layer.beforeParenting ? link.path : fileInstanceAt(link, tree, layer.file)?.root;
  return {
    order,
    depth: root?.split('/').length ?? 1,
    exists(path: string) {
      const target = tree.at(path);
      return !!target && this.canReach(target);
    },
    canReach(target: LiveLink) {
      if (root && relativeTo(root, target.path) === undefined) return false;
      if (relativeTo(target.path, link.path) !== undefined)
        return !layer.beforeParenting || target.path === link.path;
      const raw = birthPropertiesOf(target, tree);
      const birth = loadOrderOf(target, tree, { file: headingFile(raw), line: headingLine(raw) });
      return compareLoadOrder(birth, order) <= 0;
    },
  };
}
