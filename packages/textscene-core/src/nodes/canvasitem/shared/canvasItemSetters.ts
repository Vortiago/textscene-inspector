import { enumOr, settableIntOr } from '../../../parser/valueParsers';
import {
  CanvasItemClipChildrenMode,
  CanvasItemTextureFilter,
  CanvasItemTextureRepeat,
} from '../../../godot/scene/canvasItem.js';
import { CANVAS_ITEM_Z_MAX, CANVAS_ITEM_Z_MIN } from '../../../godot/rendering/rendering.js';

const CLIP_CHILDREN_MODES = Object.values(CanvasItemClipChildrenMode);
const TEXTURE_FILTERS = Object.values(CanvasItemTextureFilter);
const TEXTURE_REPEATS = Object.values(CanvasItemTextureRepeat);

/** @canonical The mode `set_clip_children_mode` holds after `value` (`canvas_item.cpp:1733`). */
export function parseClipChildrenMode(value: string | undefined, context: string): number {
  return enumOr(value, CanvasItemClipChildrenMode.DISABLED, CLIP_CHILDREN_MODES, context);
}

/** @canonical The filter `set_texture_filter` holds after `value` (`canvas_item.cpp:1667`). */
export function parseTextureFilter(value: string | undefined, context: string): number {
  return enumOr(value, CanvasItemTextureFilter.PARENT_NODE, TEXTURE_FILTERS, context);
}

/** @canonical The repeat `set_texture_repeat` holds after `value` (`canvas_item.cpp:1722`). */
export function parseTextureRepeat(value: string | undefined, context: string): number {
  return enumOr(value, CanvasItemTextureRepeat.PARENT_NODE, TEXTURE_REPEATS, context);
}

/** @canonical The index `set_z_index` holds after `value` (`canvas_item.cpp:668-669`). */
export function parseZIndex(value: string | undefined, context: string): number {
  return settableIntOr(value, 0, { min: CANVAS_ITEM_Z_MIN, max: CANVAS_ITEM_Z_MAX }, context);
}
