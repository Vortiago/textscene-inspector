/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { boolSetting } from '../../../parser/projectSetting.js';
import type { ProjectSettings } from '../../../parser/projectSettingsParser.js';
import type { Vector2 } from '../../../godot/math/vector.js';
import {
  transform2DBasisXform,
  transform2DFromParts,
  type Transform2DColumns,
} from '../../../godot/math/transform2d.js';
import { storedReal as f } from '../../../godot/math/real.js';
import { snappedItemOrigin } from '../../../godot/rendering/pixelSnap.js';

/** `gui/common/snap_controls_to_pixels`, addressed the way Godot addresses it. */
const SNAP_CONTROLS_TO_PIXELS_SETTING = 'gui/common/snap_controls_to_pixels';

/**
 * `Control::_update_canvas_item_transform`'s rotation tolerance, verbatim:
 * `Math::abs(Math::sin(data.rotation * 4.0f)) < 0.00001f`. `sin(rotation * 4)` vanishes only at
 * multiples of 45°, so any other angle draws unsnapped.
 */
const SNAP_ROTATION_EPSILON = 0.00001;

/**
 * Whether the project enables the snap. It defaults on
 * (`core/config/project_settings.cpp:1808`), and only the `GLOBAL_GET` read in
 * `main/main.cpp:4577-4578` turns it off.
 */
export function snapControlsToPixelsEnabled(settings: ProjectSettings | null): boolean {
  return boolSetting(settings, SNAP_CONTROLS_TO_PIXELS_SETTING, true);
}

/**
 * A Control's pivot, rotation and scale after a Container's reset:
 * `Container::fit_child_in_rect` ends with `set_rotation(0)` and
 * `set_scale(Vector2(1, 1))`, and the gate and the origin see the effective values.
 */
export interface ControlDrawTransform {
  /** Radians, Godot's `data.rotation`. */
  rotation: number;
  scale: Vector2;
  /** `Control::get_combined_pivot_offset()`: `pivot_offset + pivot_offset_ratio * size`. */
  pivot: Vector2;
}

/** `Control::_get_internal_transform()` in float (`control.cpp:720-725`). */
export function controlInternalTransform({
  rotation,
  scale,
  pivot,
}: ControlDrawTransform): Transform2DColumns {
  const turned = transform2DFromParts(rotation, scale, 0, pivot);
  const shift = transform2DBasisXform(turned, { x: 0 - f(pivot.x), y: 0 - f(pivot.y) });
  return { ...turned, tx: f(turned.tx + shift.x), ty: f(turned.ty + shift.y) };
}

function internalTransformTranslation(transform: ControlDrawTransform): Vector2 {
  const { tx, ty } = controlInternalTransform(transform);
  return { x: tx, y: ty };
}

/**
 * The outer placement's origin for a solved, parent-relative rect position. The
 * snap applies to the sum with the internal translation, so this returns that
 * snapped sum less the internal part: `floor(position + 0.5)` for an identity basis.
 */
export function snappedControlOrigin(
  position: Vector2,
  transform: ControlDrawTransform,
  snapEnabled: boolean
): Vector2 {
  // `is_inside_tree()` holds for all that renders. A non-finite rotation fails the
  // `<` and does not snap, as in Godot.
  if (!snapEnabled || !(Math.abs(Math.sin(transform.rotation * 4)) < SNAP_ROTATION_EPSILON)) {
    return { x: position.x, y: position.y };
  }

  const internal = internalTransformTranslation(transform);
  return {
    x: snappedItemOrigin(position.x + internal.x) - internal.x,
    y: snappedItemOrigin(position.y + internal.y) - internal.y,
  };
}

/**
 * Where the canvas item of a Control sits in its parent: `_update_canvas_item_transform`'s origin
 * (`control.cpp:727-737`), the position plus the internal translation, whole pixels when it snaps.
 * A y-sorted parent sorts the Control on this origin's y.
 */
export function controlItemOrigin(
  position: Vector2,
  transform: ControlDrawTransform,
  snapEnabled: boolean
): Vector2 {
  const outer = snappedControlOrigin(position, transform, snapEnabled);
  const internal = internalTransformTranslation(transform);
  return { x: outer.x + internal.x, y: outer.y + internal.y };
}

const UNTURNED: ControlDrawTransform = { rotation: 0, scale: { x: 1, y: 1 }, pivot: { x: 0, y: 0 } };

/**
 * {@link controlItemOrigin} of a Control with no rotation, scale or pivot.
 *
 * @canonical The canvas item origin of a Control that its parent builds
 */
export function builtControlOrigin(position: Vector2, snapEnabled: boolean): Vector2 {
  return snappedControlOrigin(position, UNTURNED, snapEnabled);
}

/** The scale of a node with none authored, and of a container child `fit_child_in_rect` reset. */
const UNIT_SCALE: Readonly<Vector2> = Object.freeze({ x: 1, y: 1 });
/** A Control that no container fitted. */
const NO_FIT = Object.freeze({ resets: false });

/**
 * The rotation, scale and pivot a Control draws with. `Container::fit_child_in_rect` resets a
 * container child to rotation 0 and scale 1, and the solve may hold a scale of its own for it,
 * which wins over both the authored scale and the reset.
 */
export function controlDrawTransformOf(
  control: { rotation?: number; scale?: Vector2; pivotOffset?: Vector2; pivotOffsetRatio?: Vector2 },
  rect: { w: number; h: number },
  fit: { resets: boolean; solvedScale?: Vector2 } = NO_FIT
): ControlDrawTransform {
  const { resets, solvedScale } = fit;
  return {
    rotation: resets ? 0 : (control.rotation ?? 0),
    scale: solvedScale ?? (resets ? UNIT_SCALE : (control.scale ?? UNIT_SCALE)),
    pivot: combinedPivotOffset(control, rect),
  };
}

/** `Control::get_combined_pivot_offset()` in float (`control.cpp:1655`). */
function combinedPivotOffset(
  control: { pivotOffset?: Vector2; pivotOffsetRatio?: Vector2 },
  size: { w: number; h: number }
): Vector2 {
  return {
    x: f(f(control.pivotOffset?.x ?? 0) + f(f(control.pivotOffsetRatio?.x ?? 0) * f(size.w))),
    y: f(f(control.pivotOffset?.y ?? 0) + f(f(control.pivotOffsetRatio?.y ?? 0) * f(size.h))),
  };
}
