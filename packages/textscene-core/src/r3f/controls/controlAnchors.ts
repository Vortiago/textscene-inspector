/**
 * Godot's Control anchor model: the anchors, offsets and grow direction a node's
 * `anchors_preset`, `anchor_*`, `offset_*` and `grow_*` mean, which
 * `native/controlRectSolver.ts` turns into a `Rect2`. A type import only, so
 * `.ts`-only consumers read it without React.
 */

import type { ControlProperties } from '../../nodes/2d/ui/control/types.js';
import { storedReal } from '../../godot/math/real.js';
import { ZERO_RECT, type Rect2 } from '../../godot/math/rect2.js';
import { type Vector2, VECTOR2_ZERO, vector2Max } from '../../godot/math/vector.js';
import {
  GrowDirection,
  LAYOUT_MODE_POSITION,
  CONTROL_DEFAULT_ANCHORS,
  CONTROL_DEFAULT_OFFSETS,
} from '../../godot/scene/control.js';
import { CONTROL_PRESET_ANCHORS, PRESET_TOP_LEFT } from '../../godot/scene/controlPreset.js';

/**
 * Whether `Control::_set_anchors_layout_preset`, the setter bound to `anchors_preset`,
 * gets past its early returns (`scene/gui/control.cpp:983-993`). Only
 * `LAYOUT_MODE_ANCHORS` (1) and `LAYOUT_MODE_UNCONTROLLED` (3) open it: "in other
 * modes the anchor preset is non-operational". Anchors and grow direction share it.
 */
function presetApplies(p: ControlProperties): boolean {
  // `data.stored_layout_mode` defaults to POSITION (0) (`control.h:201`), and
  // `SceneState::instantiate` sets properties before parenting
  // (`scene/resources/packed_scene.cpp:492` versus `:541`), so the serialised
  // `layout_mode` is the gate. None, or CONTAINER (2), keeps it closed.
  return p.layoutMode === 1 || p.layoutMode === 3;
}

/** The `anchors_preset` that `p` applies, or `undefined` for none, as for `-1` and for one out of 0..15. */
export function appliedPreset(p: ControlProperties): number | undefined {
  if (!presetApplies(p) || p.anchorsPreset === undefined) return undefined;
  return CONTROL_PRESET_ANCHORS[p.anchorsPreset] ? p.anchorsPreset : undefined;
}

/**
 * Explicit `anchor_*` wins over `anchors_preset`: `Control::_size_changed` reads the
 * floats, and `set_anchor` has no `layout_mode` check. Absent both, anchors are
 * `(0, 0, 0, 0)`. The setter's third effect, on `offset_*`, is `resolveOffsets`.
 */
function resolveAnchors(p: ControlProperties): [number, number, number, number] {
  const hasExplicit =
    p.anchorLeft !== undefined ||
    p.anchorTop !== undefined ||
    p.anchorRight !== undefined ||
    p.anchorBottom !== undefined;
  if (hasExplicit) {
    return [p.anchorLeft ?? 0, p.anchorTop ?? 0, p.anchorRight ?? 0, p.anchorBottom ?? 0];
  }
  const preset = appliedPreset(p);
  return preset === undefined ? [0, 0, 0, 0] : CONTROL_PRESET_ANCHORS[preset]!;
}

/**
 * LEFT_WIDE through FULL_RECT, which `_set_anchors_layout_preset` passes as
 * `PRESET_MODE_MINSIZE`, not `PRESET_MODE_KEEP_SIZE` (`control.cpp:1007-1029`): their
 * `new_size` is the minimum size, the other nine's is `get_size()`.
 */
const MINSIZE_PRESETS = new Set([9, 10, 11, 12, 13, 14, 15]);

/**
 * The `offset_*` a preset writes through `set_offsets_preset` (`control.cpp:1231-1345`),
 * each authored side winning. That assumes editor-save order, which
 * `Control::_get_anchors_layout_preset` (`control.cpp:1039-1112`) guarantees and a
 * hand-edited file does not (ADR-0035): `resolveControlLayout` replays file order.
 * @param presetTimeMinimumSize `get_minimum_size()`, the type's own virtual minimum
 *   without `custom_minimum_size`, of the orphan before its own type's properties
 *   apply (a subclass's follow `Control`'s in scene order). A thunk: only the seven
 *   wide presets read it, and it re-runs the registered `MinimumSizeFn`.
 */
function resolveOffsets(
  p: ControlProperties,
  presetTimeMinimumSize: () => Vector2
): [number, number, number, number] {
  const authored: [number, number, number, number] = [
    p.offsetLeft ?? 0,
    p.offsetTop ?? 0,
    p.offsetRight ?? 0,
    p.offsetBottom ?? 0,
  ];
  const preset = appliedPreset(p);
  // These place a rect of the virtual minimum where the size floor places the
  // combined one, so they move a pixel only when an authored `grow_*`
  // contradicts the preset.
  if (preset === undefined) return authored;

  // The `ADD_PROPERTY` order in control.cpp is the editor's save order, which
  // Godot's parser never enforces on a hand-edited file.
  const derived = presetDerivedOffsets(
    preset,
    MINSIZE_PRESETS.has(preset) ? presetTimeMinimumSize() : VECTOR2_ZERO
  );
  return [
    p.offsetLeft ?? derived[0],
    p.offsetTop ?? derived[1],
    p.offsetRight ?? derived[2],
    p.offsetBottom ?? derived[3],
  ];
}

/** The offsets `set_offsets_preset` gives a node of `size`, whose parent rect is empty out of the tree. */
function presetDerivedOffsets(preset: number, size: Vector2): [number, number, number, number] {
  const [al, at, ar, ab] = CONTROL_PRESET_ANCHORS[preset]!;
  // `0 - x`, not a unary minus: a zero-size begin edge stays +0, and -0 fails a
  // deep-equality assertion.
  return [0 - size.x * al, 0 - size.y * at, size.x * (1 - ar), size.y * (1 - ab)];
}

// control.cpp:1760-1771
/**
 * The rect in a parent of `parentRect`'s size, before the floor at the minimum size.
 *
 * @canonical The rect of anchors and offsets
 */
export function anchoredRect(
  anchors: [number, number, number, number],
  offsets: [number, number, number, number],
  parentRect: Rect2
): Rect2 {
  // `edge_pos` is `real_t`: a double puts 280.4 - 200.4 below the 80 that a control truncates.
  const edgeAt = (side: number, area: number) =>
    storedReal(storedReal(offsets[side]!) + storedReal(storedReal(anchors[side]!) * storedReal(area)));
  const left = edgeAt(0, parentRect.w);
  const top = edgeAt(1, parentRect.h);

  return {
    x: left,
    y: top,
    w: storedReal(edgeAt(2, parentRect.w) - left),
    h: storedReal(edgeAt(3, parentRect.h) - top),
  };
}

/** `get_size()` out of the tree: the extent of the offsets once a setter has sized the node, else zero. */
function sizeOutOfTree(state: ControlLayoutState, presetTimeMinimumSize: () => Vector2): Vector2 {
  if (!state.isSized) return VECTOR2_ZERO;
  const { w, h } = anchoredRect(CONTROL_DEFAULT_ANCHORS, state.offsets, ZERO_RECT);
  return vector2Max({ x: w, y: h }, presetTimeMinimumSize());
}

const { GROW_DIRECTION_BEGIN, GROW_DIRECTION_END, GROW_DIRECTION_BOTH } = GrowDirection;

/**
 * `Control::LayoutPreset` (0..15) → implied `grow_horizontal`, from the first `switch`
 * in `scene/gui/control.cpp::Control::set_grow_direction_preset` (:1375-1399): left-edge
 * presets grow END, right-edge ones BEGIN, and centred or spanning ones BOTH.
 */
const PRESET_GROW_HORIZONTAL: Record<number, number> = {
  0: GROW_DIRECTION_END, // TOP_LEFT
  1: GROW_DIRECTION_BEGIN, // TOP_RIGHT
  2: GROW_DIRECTION_END, // BOTTOM_LEFT
  3: GROW_DIRECTION_BEGIN, // BOTTOM_RIGHT
  4: GROW_DIRECTION_END, // CENTER_LEFT
  5: GROW_DIRECTION_BOTH, // CENTER_TOP
  6: GROW_DIRECTION_BEGIN, // CENTER_RIGHT
  7: GROW_DIRECTION_BOTH, // CENTER_BOTTOM
  8: GROW_DIRECTION_BOTH, // CENTER
  9: GROW_DIRECTION_END, // LEFT_WIDE
  10: GROW_DIRECTION_BOTH, // TOP_WIDE
  11: GROW_DIRECTION_BEGIN, // RIGHT_WIDE
  12: GROW_DIRECTION_BOTH, // BOTTOM_WIDE
  13: GROW_DIRECTION_BOTH, // VCENTER_WIDE
  14: GROW_DIRECTION_BOTH, // HCENTER_WIDE
  15: GROW_DIRECTION_BOTH, // FULL_RECT
};

/**
 * `Control::LayoutPreset` (0..15) → the `grow_vertical` it implies. The
 * second `switch` in the same function (`control.cpp:1401-1427`), by the
 * mirrored rule: TOP-edge presets grow END, BOTTOM-edge ones BEGIN, and every
 * vertically-centred or vertically-spanning one BOTH.
 */
const PRESET_GROW_VERTICAL: Record<number, number> = {
  0: GROW_DIRECTION_END, // TOP_LEFT
  1: GROW_DIRECTION_END, // TOP_RIGHT
  2: GROW_DIRECTION_BEGIN, // BOTTOM_LEFT
  3: GROW_DIRECTION_BEGIN, // BOTTOM_RIGHT
  4: GROW_DIRECTION_BOTH, // CENTER_LEFT
  5: GROW_DIRECTION_END, // CENTER_TOP
  6: GROW_DIRECTION_BOTH, // CENTER_RIGHT
  7: GROW_DIRECTION_BEGIN, // CENTER_BOTTOM
  8: GROW_DIRECTION_BOTH, // CENTER
  9: GROW_DIRECTION_BOTH, // LEFT_WIDE
  10: GROW_DIRECTION_END, // TOP_WIDE
  11: GROW_DIRECTION_BOTH, // RIGHT_WIDE
  12: GROW_DIRECTION_BEGIN, // BOTTOM_WIDE
  13: GROW_DIRECTION_BOTH, // VCENTER_WIDE
  14: GROW_DIRECTION_BOTH, // HCENTER_WIDE
  15: GROW_DIRECTION_BOTH, // FULL_RECT
};

/**
 * `[grow_horizontal, grow_vertical]`: which way `Control::_size_changed`'s floor
 * (`control.cpp:1773-1797`) moves a rect it clamps up to the combined minimum. The
 * editor writes one only when it contradicts the preset, so an authored value wins.
 */
function resolveGrowDirection(p: ControlProperties): [number, number] {
  // `_set_anchors_layout_preset` ends with `set_grow_direction_preset`
  // (`control.cpp:1032`), behind the `presetApplies` gate. A preset outside 0..15,
  // `-1` included (`:983-989`), matches no `case` and keeps the struct default.
  const preset = appliedPreset(p);
  const h = preset !== undefined ? PRESET_GROW_HORIZONTAL[preset] : undefined;
  const v = preset !== undefined ? PRESET_GROW_VERTICAL[preset] : undefined;
  return [p.growHorizontal ?? h ?? GROW_DIRECTION_END, p.growVertical ?? v ?? GROW_DIRECTION_END];
}

// --- File-order-aware resolution (ADR-0035, Option B) -----------------------

/**
 * A node's raw `.tscn` property keys in file order, or `undefined` when that order
 * is unknown or unreliable. `controlLayoutOrder(n)` in `native/solveTree.ts` reads
 * `TscnNode.rawPropertiesOrderReliable` (ADR-0035).
 */
export type ControlLayoutOrder = readonly string[] | undefined;

interface ControlLayoutResolution {
  anchors: [number, number, number, number];
  offsets: [number, number, number, number];
  growHorizontal: number;
  growVertical: number;
}

interface ControlLayoutState {
  storedLayoutMode: number;
  anchors: [number, number, number, number];
  offsets: [number, number, number, number];
  growHorizontal: number;
  growVertical: number;
  /** Whether a setter has run `_size_changed`, which sizes a node out of the tree too. */
  isSized: boolean;
}

function initialControlLayoutState(): ControlLayoutState {
  return {
    storedLayoutMode: LAYOUT_MODE_POSITION,
    anchors: [...CONTROL_DEFAULT_ANCHORS],
    offsets: [...CONTROL_DEFAULT_OFFSETS],
    growHorizontal: GROW_DIRECTION_END,
    growVertical: GROW_DIRECTION_END,
    isSized: false,
  };
}

/**
 * `Control::_set_anchors_layout_preset`'s three side effects (`control.cpp:1004,1007-1029,1032`).
 * The caller checks `-1` and the `stored_layout_mode` gate. This guards
 * `ERR_FAIL_INDEX((int)p_preset, 16)` in `set_anchors_preset`: out of range, no
 * switch has a `case`, and Godot changes nothing.
 */
function applyAnchorsPreset(
  state: ControlLayoutState,
  preset: number,
  presetTimeMinimumSize: () => Vector2
): void {
  const anchors = CONTROL_PRESET_ANCHORS[preset];
  if (!anchors) return;
  const size = MINSIZE_PRESETS.has(preset)
    ? presetTimeMinimumSize()
    : sizeOutOfTree(state, presetTimeMinimumSize);
  state.anchors = [...anchors];
  state.offsets = presetDerivedOffsets(preset, size);
  state.growHorizontal = PRESET_GROW_HORIZONTAL[preset]!;
  state.growVertical = PRESET_GROW_VERTICAL[preset]!;
  state.isSized = true;
}

const ANCHOR_KEY_SIDE: Record<string, number> = {
  anchor_left: 0,
  anchor_top: 1,
  anchor_right: 2,
  anchor_bottom: 3,
};
const OFFSET_KEY_SIDE: Record<string, number> = {
  offset_left: 0,
  offset_top: 1,
  offset_right: 2,
  offset_bottom: 3,
};

/** This property bag's per-side anchor/offset floats, indexed the same way `CONTROL_PRESET_ANCHORS` is. */
function anchorValue(p: ControlProperties, side: number): number | undefined {
  return [p.anchorLeft, p.anchorTop, p.anchorRight, p.anchorBottom][side];
}
function offsetValue(p: ControlProperties, side: number): number | undefined {
  return [p.offsetLeft, p.offsetTop, p.offsetRight, p.offsetBottom][side];
}

/**
 * Replays a Control's raw `.tscn` keys in file order through the setters (ADR-0035,
 * Option B), so each new interaction is one more event, not a pairwise rule. With
 * `orderedKeys` undefined (a node with an override layered on, or a hand-built node) it
 * falls back to the editor-save-order resolvers.
 */
export function resolveControlLayout(
  p: ControlProperties,
  orderedKeys: ControlLayoutOrder,
  presetTimeMinimumSize: () => Vector2
): ControlLayoutResolution {
  if (!orderedKeys) {
    const [growHorizontal, growVertical] = resolveGrowDirection(p);
    return {
      anchors: resolveAnchors(p),
      offsets: resolveOffsets(p, presetTimeMinimumSize),
      growHorizontal,
      growVertical,
    };
  }

  const state = initialControlLayoutState();

  for (const key of orderedKeys) {
    if (key === 'layout_mode') {
      if (p.layoutMode === undefined) continue; // unparseable: no event
      state.storedLayoutMode = p.layoutMode;
      // `control.cpp:927`
      if (state.storedLayoutMode === LAYOUT_MODE_POSITION) {
        applyAnchorsPreset(state, PRESET_TOP_LEFT, presetTimeMinimumSize);
      }
      continue;
    }
    if (key === 'anchors_preset') {
      if (p.anchorsPreset === undefined) continue;
      if (p.anchorsPreset === -1) continue; // custom-anchors sentinel, control.cpp:983-989: no effect
      // The gate: only ANCHORS (1) or UNCONTROLLED (3), control.cpp:991-993.
      if (state.storedLayoutMode !== 1 && state.storedLayoutMode !== 3) continue;
      applyAnchorsPreset(state, p.anchorsPreset, presetTimeMinimumSize);
      continue;
    }
    // Not modelled (no ADR-0035 pair): `_set_anchor` (`control.cpp:754-757`) pushes the
    // opposite anchor on a cross (`control.cpp:758-786`, `p_push_opposite_anchor` defaults
    // `true`, `control.h:495`). `p_keep_offset` keeps offsets. `Range::_calc_value`'s
    // step snap (`range.cpp:184-186`) has no Control analogue.
    if (Object.hasOwn(ANCHOR_KEY_SIDE, key)) {
      const side = ANCHOR_KEY_SIDE[key]!;
      const v = anchorValue(p, side);
      if (v !== undefined) state.anchors[side] = v;
      continue;
    }
    if (Object.hasOwn(OFFSET_KEY_SIDE, key)) {
      const side = OFFSET_KEY_SIDE[key]!;
      const v = offsetValue(p, side);
      if (v === undefined || v === state.offsets[side]) continue;
      state.offsets[side] = v;
      state.isSized = true;
      continue;
    }
    if (key === 'grow_horizontal') {
      if (p.growHorizontal === undefined || p.growHorizontal === state.growHorizontal) continue;
      state.growHorizontal = p.growHorizontal;
      state.isSized = true;
      continue;
    }
    if (key === 'grow_vertical') {
      if (p.growVertical === undefined || p.growVertical === state.growVertical) continue;
      state.growVertical = p.growVertical;
      state.isSized = true;
    }
  }

  return {
    anchors: state.anchors,
    offsets: state.offsets,
    growHorizontal: state.growHorizontal,
    growVertical: state.growVertical,
  };
}
