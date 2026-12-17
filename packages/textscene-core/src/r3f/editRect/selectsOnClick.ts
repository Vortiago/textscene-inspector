import type { Rect2 } from '../../godot/math/rect2';
import type { Vector2 } from '../../godot/math/vector';
import type { TscnNode } from '../../parser/types';
import type { FileKind } from '../../resources/fileKinds';
import type { ResourceKind } from '../../resources/reading';

/** The canvas item a stage click tests: its live node, its edit rect and the resources it names. */
export interface ClickedItem {
  node: TscnNode;
  /** The item's published edit rect, local to it, or null when it has none yet. */
  editRect: Rect2 | null;
  /** `get_texture_repeat_in_tree` (canvas_item.cpp:1681-1696), as a `CanvasItemTextureRepeat`. */
  textureRepeatInTree(): number;
  /** The resource `ref` names in the item's scene, as `kind` decodes it, or null when there is none yet. */
  resourceOf<T>(ref: string | undefined, kind: ResourceKind<T>): T | null;
  /** What the loader built for the file at `address`, or null while it has none. */
  loadedFile<U extends object>(fileKind: FileKind<U>, address: string): U | null;
}

/** `_edit_is_selected_on_click` of a type that overrides CanvasItem's (canvas_item.cpp:47), local to it. */
export type SelectsOnClick = (item: ClickedItem, local: Vector2, tolerance: number) => boolean;
