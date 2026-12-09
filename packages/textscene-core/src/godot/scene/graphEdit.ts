import type { Vector2 } from '../math/vector.js';

/** `Rect2(x - 1, y - 1, 3, 3)` (`graph_edit.cpp:1945,1957`). */
export const GRAPH_EDIT_GRID_DOT_SIZE_PX = 3;

/** `draw_polyline_colors(points, colors, 0.5, lines_antialiased)` (`graph_edit.cpp:1611`). */
export const GRAPH_EDIT_MINIMAP_LINE_WIDTH = 0.5;

/** `MAX_CONNECTION_LINE_CURVE_TESSELATION_STAGES` (`graph_edit.cpp:54`). */
export const GRAPH_EDIT_CONNECTION_CURVE_MAX_STAGES = 5;

/** The curved branch's explicit tolerance, not `tessellate`'s default of 4 (`curve.h:253`). */
export const GRAPH_EDIT_CONNECTION_CURVE_TOLERANCE_DEG = 2;

/** The numerator of `fake_aa_width` and `rim_width` (`graph_edit.cpp:232-233`). */
export const GRAPH_EDIT_CONNECTION_FADE_BAND_PX = 1.5;

/** `_get_shader_line_width` adds this to every stroke (`graph_edit.cpp:2633`). */
export const GRAPH_EDIT_SHADER_LINE_PADDING_PX = 4;

/** `zoom`'s member default (`graph_edit.h:226`). */
export const GRAPH_EDIT_DEFAULT_ZOOM = 1;

/** `MINIMAP_OFFSET` (`graph_edit.cpp:51`), unscaled. */
export const GRAPH_EDIT_MINIMAP_OFFSET = 12;

/** `MINIMAP_PADDING` (`graph_edit.cpp:52`). */
export const GRAPH_EDIT_MINIMAP_PADDING = 5;

/** The minimap's `custom_minimum_size` (`graph_edit.cpp:3332`). */
export const GRAPH_EDIT_MINIMAP_MIN_SIZE = 50;

/** `minimap_opacity` (`graph_edit.cpp:3327`). */
export const GRAPH_EDIT_MINIMAP_DEFAULT_OPACITY = 0.65;

/** The constructor's `set_min(-10000)` on both bars (`graph_edit.cpp:3218,3221`). */
export const GRAPH_EDIT_SCROLL_BAR_MIN = -10000;

/** The constructor's `set_max(10000)` on both bars (`graph_edit.cpp:3219,3222`). */
export const GRAPH_EDIT_SCROLL_BAR_MAX = 10000;

/** `GRID_MIN_SNAPPING_DISTANCE` and `GRID_MAX_SNAPPING_DISTANCE` (`graph_edit.cpp:57-58`). */
export const GRAPH_EDIT_SNAPPING_RANGE = { minValue: 2, maxValue: 100, step: 1 };

/** `const Vector2 minimap_size = Vector2(240, 160)` (`graph_edit.cpp:3326`). */
export const GRAPH_EDIT_MINIMAP_DEFAULT_SIZE: Vector2 = { x: 240, y: 160 };
