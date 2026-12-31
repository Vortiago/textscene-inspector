/**
 * What `GraphEdit`'s setters store when a scene's properties apply in file order, before the node
 * is parented (`scene/resources/packed_scene.cpp:492`, `:541`). Three setters read state an earlier
 * key wrote, so an order-free property bag cannot recover the stored value. `graphEdit.md` walks
 * each setter through the engine lines that decide it.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { parseOptionalFloat, parseOptionalVector2 } from '../../../../parser/valueParsers';
// The min branch is tested first, so the inverted range this replay builds returns the MAX.
import { clamp } from '../../../../godot/math/math';
import { storedReal, storedVector2 } from '../../../../godot/math/real';
import { ZERO_RECT } from '../../../../godot/math/rect2';
import { vector2Max, type Vector2 } from '../../../../godot/math/vector';
import { CONTROL_DEFAULT_ANCHORS } from '../../../../godot/scene/control';
import { GRAPH_EDIT_DEFAULT_ZOOM } from '../../../../godot/scene/graphEdit';
import { anchoredRect } from '../../../../r3f/controls/controlAnchors';

/**
 * `zoom_step`'s own member default (`graph_edit.h:227`), the only input to the
 * two bounds below. A `float`, so `Math::pow`'s float overload is the one the
 * constructor picks and the exponentiation starts from 1.2f, not from 1.2.
 */
const DEFAULT_ZOOM_STEP = Math.fround(1.2);

/** `zoom_min = 1 / Math::pow(zoom_step, 8)` (`graph_edit.cpp:3175`), stored in a `float`. */
const GRAPH_EDIT_DEFAULT_ZOOM_MIN = Math.fround(1 / Math.fround(Math.pow(DEFAULT_ZOOM_STEP, 8)));
/** `zoom_max = 1 * Math::pow(zoom_step, 4)` (`graph_edit.cpp:3177`), stored in a `float`. */
const GRAPH_EDIT_DEFAULT_ZOOM_MAX = Math.fround(Math.pow(DEFAULT_ZOOM_STEP, 4));

/** `min_scroll_offset` and `max_scroll_offset` as GraphEdit's constructor leaves them. */
const ZERO_SCROLL_BOUNDS = { x: 0, y: 0 };

interface GraphEditLoadState {
  /** `scroll_offset` as stored, or undefined where the file never ran the setter. */
  scrollOffset: Vector2 | undefined;
  /** `zoom` as stored, or undefined where neither it nor a bound was written. */
  zoom: number | undefined;
  /** `zoom_minus_button->is_disabled()`. */
  zoomMinusDisabled: boolean;
  /** `zoom_plus_button->is_disabled()`. */
  zoomPlusDisabled: boolean;
  /** Whether a setter queued `_update_scroll_offset` while the file applied (`:409`, `:524`). */
  queuedScrollOffsetUpdate: boolean;
  /** `get_size()` as the file's last size-applying key left it, before the node is parented. */
  outOfTreeSize: Vector2;
}

interface ReplayState {
  offsets: [number, number, number, number];
  customMinimum: Vector2;
  /** `get_size()`: written only by a key that runs `_size_changed`, see `applySizeChanged`. */
  size: Vector2;
  zoom: number;
  zoomMin: number;
  zoomMax: number;
  zoomTouched: boolean;
  minusDisabled: boolean;
  plusDisabled: boolean;
  scrollMin: Vector2;
  scrollMax: Vector2;
  scrollOffset: Vector2 | undefined;
  queuedScrollOffsetUpdate: boolean;
}

/**
 * `_size_changed` (`control.cpp:1765-1797`) out of tree: the parent rect is empty there
 * (`:687-689`), so each `anchor_*` adds zero and the offsets span the size, floored by
 * `custom_minimum_size` (`:1744-1750`). Only a key that runs it applies the floor: a later
 * `custom_minimum_size` key leaves `size` as it was (`:1676-1679`).
 */
function applySizeChanged(state: ReplayState): void {
  const { w, h } = anchoredRect(CONTROL_DEFAULT_ANCHORS, state.offsets, ZERO_RECT);
  state.size = vector2Max({ x: w, y: h }, state.customMinimum);
}

/**
 * `GraphEdit::_update_scrollbars` (`graph_edit.cpp:488-493`) over the empty
 * child list a load presents it with: the merged rect is a point at the origin,
 * grown by one size in every direction. It queues `_update_scroll_offset` (`:524`).
 */
function installScrollBounds(state: ReplayState): void {
  state.queuedScrollOffsetUpdate = true;
  const size = state.size;
  state.scrollMin = { x: -size.x, y: -size.y };
  state.scrollMax = { x: size.x, y: size.y };
}

/** `GraphEdit::set_zoom_custom` (`graph_edit.cpp:2431-2448`), the parts a load reaches: `is_visible_in_tree()` is false, so the scroll-anchor rewrite at `:2452-2453` never runs. */
function applySetZoom(state: ReplayState, requested: number): void {
  const zoom = clamp(requested, state.zoomMin, state.zoomMax);
  state.zoomTouched = true;
  // An unchanged zoom returns before the buttons' disabled flags (`:2435-2437`), so a bound
  // written after `zoom` moves neither.
  if (state.zoom === zoom) return;
  state.zoom = zoom;
  state.minusDisabled = zoom === state.zoomMin;
  state.plusDisabled = zoom === state.zoomMax;
  installScrollBounds(state);
}

const OFFSET_KEYS: Record<string, 0 | 1 | 2 | 3> = {
  offset_left: 0,
  offset_top: 1,
  offset_right: 2,
  offset_bottom: 3,
};

/**
 * Replays the keys in file order, as `resolveLabelVisibleChars` does (`../shared/visibleChars.ts`):
 * the raw property bag's insertion order is file order (`TscnParserCore.ts`). `anchors_preset` and
 * `layout_mode` are not modelled (`graphEdit.md`).
 */
export function resolveGraphEditLoadState(properties: Record<string, string>): GraphEditLoadState {
  const state: ReplayState = {
    offsets: [0, 0, 0, 0],
    customMinimum: { x: 0, y: 0 },
    size: { x: 0, y: 0 },
    zoom: GRAPH_EDIT_DEFAULT_ZOOM,
    zoomMin: GRAPH_EDIT_DEFAULT_ZOOM_MIN,
    zoomMax: GRAPH_EDIT_DEFAULT_ZOOM_MAX,
    zoomTouched: false,
    minusDisabled: false,
    plusDisabled: false,
    scrollMin: ZERO_SCROLL_BOUNDS,
    scrollMax: ZERO_SCROLL_BOUNDS,
    scrollOffset: undefined,
    queuedScrollOffsetUpdate: false,
  };

  for (const key of Object.keys(properties)) {
    const side = OFFSET_KEYS[key];
    if (side !== undefined) {
      const value = parseOptionalFloat(properties[key]!);
      if (value !== undefined) {
        state.offsets[side] = value;
        applySizeChanged(state);
      }
      continue;
    }
    switch (key) {
      case 'layout_mode': {
        // Mode 0 (`LAYOUT_MODE_POSITION`) re-applies the offsets, which runs `_size_changed`.
        if (parseOptionalFloat(properties.layout_mode) === 0) applySizeChanged(state);
        break;
      }
      case 'custom_minimum_size': {
        const value = parseOptionalVector2(properties.custom_minimum_size);
        if (value) state.customMinimum = storedVector2(value);
        break;
      }
      case 'scroll_offset': {
        const parsed = parseOptionalVector2(properties.scroll_offset);
        if (!parsed) break;
        const value = storedVector2(parsed);
        // `p_offset.clamp(min_scroll_offset, max_scroll_offset - get_size())` (`:407`),
        // per component (`core/math/vector2.cpp:132-136`).
        const size = state.size;
        state.scrollOffset = {
          x: clamp(value.x, state.scrollMin.x, storedReal(state.scrollMax.x - size.x)),
          y: clamp(value.y, state.scrollMin.y, storedReal(state.scrollMax.y - size.y)),
        };
        // `set_scroll_offset` queues `_update_scroll_offset` (`:409`). Its rerun of
        // `_update_scrollbars` after the clamp (`:414`) writes bounds that no later key reads.
        state.queuedScrollOffsetUpdate = true;
        break;
      }
      case 'zoom': {
        const value = parseOptionalFloat(properties.zoom);
        if (value !== undefined) applySetZoom(state, value);
        break;
      }
      case 'zoom_min': {
        const value = parseOptionalFloat(properties.zoom_min);
        // `ERR_FAIL_COND_MSG(p_zoom_min > zoom_max)` (`:2480`): the property is refused outright.
        if (value === undefined || value > state.zoomMax || value === state.zoomMin) break;
        state.zoomMin = value;
        applySetZoom(state, state.zoom);
        break;
      }
      case 'zoom_max': {
        const value = parseOptionalFloat(properties.zoom_max);
        // `ERR_FAIL_COND_MSG(p_zoom_max < zoom_min)` (`:2495`).
        if (value === undefined || value < state.zoomMin || value === state.zoomMax) break;
        state.zoomMax = value;
        applySetZoom(state, state.zoom);
        break;
      }
      default:
        break;
    }
  }

  return {
    scrollOffset: state.scrollOffset,
    zoom: state.zoomTouched ? state.zoom : undefined,
    zoomMinusDisabled: state.minusDisabled,
    zoomPlusDisabled: state.plusDisabled,
    queuedScrollOffsetUpdate: state.queuedScrollOffsetUpdate,
    outOfTreeSize: state.size,
  };
}
