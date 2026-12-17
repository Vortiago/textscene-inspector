/** Godot frames at 90 % of the tighter side (`canvas_item_editor_plugin.cpp:5216`). */
export const CANVAS_ITEM_EDITOR_FRAME_FILL = 0.9;

/** Pixels a press may travel and stay a click (`canvas_item_editor_plugin.cpp:2570`). */
export const CANVAS_ITEM_EDITOR_CLICK_TRAVEL_PX = 8;

/** The selected item's frame colour (`canvas_item_editor_plugin.cpp:3800`). */
export const CANVAS_ITEM_EDITOR_SELECTION_COLOR = { r: 1, g: 0.6, b: 0.4, a: 0.7 } as const;

/** A locked item's frame colour (`canvas_item_editor_plugin.cpp:3803`). */
export const CANVAS_ITEM_EDITOR_LOCKED_SELECTION_COLOR = { r: 0.7, g: 0.7, b: 0.7, a: 0.7 } as const;

/** The frame's width, `round(2 * EDSCALE)` at an editor scale of 1 (`canvas_item_editor_plugin.cpp:3807`). */
export const CANVAS_ITEM_EDITOR_SELECTION_WIDTH = 2;

/** The side of `EditorPosition.svg`, the mark of a selected item with no rect (`:3820`). */
export const EDITOR_POSITION_ICON_SIZE = 16;
