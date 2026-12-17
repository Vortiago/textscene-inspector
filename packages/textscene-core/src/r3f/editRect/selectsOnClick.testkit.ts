import type { Rect2 } from '../../godot/math/rect2';
import { staticSnapshot } from '../../resources/reading/staticSnapshot.testkit';
import { liveTreeOfText } from '../liveSceneTree.testkit';
import { NO_PATCHES } from '../nodePatch';
import { clickedItemOf } from './clickedItem';
import type { ClickedItem } from './selectsOnClick';

/** What a test item reads beside its own text. */
interface ClickedItemSetting {
  subResources?: string;
  files?: Readonly<Record<string, string>>;
  loaded?: Readonly<Record<string, object>>;
  editRect?: Rect2;
  /** The properties of a Node2D between the root and the item. */
  parent?: string;
}

/**
 * The clicked item of one `type` with `properties` under a Node2D root, as a pick builds it.
 *
 * @canonical In tests, a clicked canvas item over scene text
 */
export function clickedItemOfText(
  type: string,
  properties: string,
  { subResources = '', files = {}, loaded = {}, editRect, parent }: ClickedItemSetting = {}
): ClickedItem {
  const between = parent === undefined ? '' : `[node name="P" type="Node2D" parent="."]\n${parent}\n\n`;
  const at = parent === undefined ? '.' : 'P';
  const text =
    `[gd_scene format=3]\n\n${subResources}\n\n[node name="Main" type="Node2D"]\n\n${between}` +
    `[node name="X" type="${type}" parent="${at}"]\n${properties}\n`;
  const tree = liveTreeOfText(text);
  const path = parent === undefined ? 'Main/X' : 'Main/P/X';
  const { step } = tree.at(path)!;
  const context = { tree, placed: NO_PATCHES, resources: staticSnapshot(files, loaded) };
  return clickedItemOf(context, path, step.node, step.scope, editRect);
}
