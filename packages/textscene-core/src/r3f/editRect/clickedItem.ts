import type { Rect2 } from '../../godot/math/rect2';
import { CanvasItemTextureRepeat } from '../../godot/scene/canvasItem';
import type { SceneScope } from '../../parser/types';
import type { ResourceSnapshot } from '../../resources/reading';
import { nodeReference } from '../../resources/reading/scopedReference';
import { parentPathOf } from '../../utils/nodePath';
import { isCanvasItem } from '../canvasItemClass';
import type { LiveNode } from '../../resources/liveNode';
import type { LiveTree } from '../liveSceneTree';
import { patchedNode, type PatchLookup } from '../nodePatch';
import type { ClickedItem } from './selectsOnClick';

/** What every clicked item of one pick reads: the live tree, its placements and the resources. */
export interface ClickContext {
  tree: LiveTree;
  placed: PatchLookup;
  resources: ResourceSnapshot;
}

/**
 * The item at `path`, its `node` patched, its references resolving in `scope`.
 *
 * @canonical The canvas item a stage click tests
 */
export function clickedItemOf(
  { tree, placed, resources }: ClickContext,
  path: string,
  node: LiveNode,
  scope: SceneScope,
  editRect: Rect2 | undefined
): ClickedItem {
  return {
    node,
    editRect: editRect ?? null,
    textureRepeatInTree: () => textureRepeatInTree(tree, placed, path),
    resourceOf: (ref, kind) => resources.read(nodeReference(ref, scope), kind).value,
    loadedFile: (fileKind, address) => resources.loaded(fileKind, address).value,
  };
}

/** canvas_item.cpp:1681-1696: PARENT_NODE takes the parent item's, and the default above a top-level item. */
function textureRepeatInTree(tree: LiveTree, placed: PatchLookup, path: string): number {
  for (let at: string | null = path; at; at = parentPathOf(at)) {
    const step = tree.at(at)?.step;
    const node = step && patchedNode(step.node, placed.get(at));
    if (!node || !isCanvasItem(node)) break;
    const { texture_repeat: repeat, top_level: isTopLevel } = node.properties as CanvasItemSampling;
    if (repeat !== undefined && repeat !== CanvasItemTextureRepeat.PARENT_NODE) return repeat;
    if (isTopLevel) break;
  }
  return CanvasItemTextureRepeat.DISABLED;
}

interface CanvasItemSampling {
  texture_repeat?: number;
  top_level?: boolean;
}
