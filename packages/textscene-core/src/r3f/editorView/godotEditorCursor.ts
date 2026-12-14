/**
 * Godot's 3D editor navigation as pure `(cursor, deltas) -> cursor` functions. The
 * `Node3DEditorViewport` cursor is a focus point plus the eye's pitch, yaw and radius about it,
 * and `to_camera_transform` rebuilds the camera from it, so gestures compose without drift.
 * Constants are `editor_settings.cpp` defaults and `node_3d_editor_plugin.cpp` speeds.
 */
import * as THREE from 'three';
import { degToRad } from '../../godot/math/math.js';
import { clampWheelNotches, wheelNotches, type WheelEventLike } from './pointerGesture.js';

/** `editors/3d/navigation_feel/orbit_sensitivity`. */
const ORBIT_DEGREES_PER_PIXEL = 0.25;

/** `editors/3d/freelook/freelook_sensitivity`. */
const FREELOOK_DEGREES_PER_PIXEL = 0.25;

/**
 * `_nav_pan`: `translation_sensitivity / 150`, at the editor default sensitivity of 1.0. Scaled
 * by `distance / DISTANCE_DEFAULT` at use, so a pan moves at about one rate at any zoom.
 */
const PAN_PIXELS_TO_UNITS = 1 / 150;

/** `_nav_zoom`'s hard-coded `zoom_speed` for a drag-zoom. */
const DRAG_ZOOM_SPEED = 1 / 80;

/** `ZOOM_FREELOOK_MULTIPLIER`: one wheel notch's distance scale. */
const WHEEL_ZOOM_MULTIPLIER = 1.08;

/**
 * `_nav_orbit` clamps the pitch to just short of ±90 degrees, which keeps the derived basis
 * non-degenerate mid-orbit.
 */
const X_ROT_LIMIT = 1.57;

/** `editors/3d/freelook/freelook_base_speed`, in units per second: the speed every viewport opens at. */
export const FREELOOK_BASE_SPEED = 5.0;

/** `_update_freelook`'s `freelook_speed_modifier` multiplier (Shift). */
const FREELOOK_SPRINT_MULTIPLIER = 3.0;

/** `_update_freelook`'s `freelook_slow_modifier` multiplier (Alt), written as Godot writes it. */
const FREELOOK_SLOW_MULTIPLIER = 0.333333;

/** `ZOOM_FREELOOK_MIN` / `ZOOM_FREELOOK_MAX` (single-precision editor build). */
const ZOOM_DISTANCE_MIN = 0.01;
const ZOOM_DISTANCE_MAX = 10000;

/** `DISTANCE_DEFAULT`: the reference radius pan speed is scaled against. */
const DISTANCE_DEFAULT = 4;

/** Below this radius the eye sits on the focus point and has no direction. */
export const DEGENERATE_DISTANCE = 1e-6;

/** Godot's `Cursor`, immutable: every gesture returns a fresh one. */
export interface EditorCursor {
  readonly target: THREE.Vector3;
  readonly xRot: number;
  readonly yRot: number;
  readonly distance: number;
}

/** Near and far of the live camera, from which Godot derives its zoom range. */
export interface ZoomRange {
  near: number;
  far: number;
}

/** Which of the six axis-aligned faces a view snap looks at the scene from. */
export type GodotViewAngle = 'front' | 'rear' | 'left' | 'right' | 'top' | 'bottom';

/**
 * `_menu_option`'s VIEW_TOP/BOTTOM/LEFT/RIGHT/FRONT/REAR cursor angles. A snap sets the two
 * rotations and leaves the focus point and radius alone.
 */
const VIEW_ANGLES: Readonly<Record<GodotViewAngle, { xRot: number; yRot: number }>> = {
  front: { xRot: 0, yRot: 0 },
  rear: { xRot: 0, yRot: Math.PI },
  left: { xRot: 0, yRot: Math.PI / 2 },
  right: { xRot: 0, yRot: -Math.PI / 2 },
  top: { xRot: Math.PI / 2, yRot: 0 },
  bottom: { xRot: -Math.PI / 2, yRot: 0 },
};

/** The face opposite each view: Godot's Ctrl+Numpad variants. */
export const OPPOSITE_VIEW: Readonly<Record<GodotViewAngle, GodotViewAngle>> = {
  front: 'rear',
  rear: 'front',
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
};

export type NavMode = 'orbit' | 'pan' | 'zoom' | 'freelook';

export type Projection = 'perspective' | 'orthographic';

export interface NavModifiers {
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

/**
 * Godot's button and modifier map, plus its "Emulate 3 Button Mouse" alt+left bindings. Null
 * means navigation leaves the drag alone, as for a plain left-drag, which selects. Godot reads
 * the modifiers again on each motion event, so call it on every pointer move.
 * @perFrame
 */
export function resolveNavMode(button: number, mods: NavModifiers, projection: Projection): NavMode | null {
  if (button === 1) return mods.ctrlKey ? 'zoom' : mods.shiftKey ? 'pan' : 'orbit';
  // Orthographic view has no freelook (`node_3d_editor_plugin.cpp:2375-2383`).
  if (button === 2) return projection === 'orthographic' ? 'pan' : 'freelook';
  if (button === 0 && mods.altKey) return mods.shiftKey ? 'pan' : 'orbit';
  return null;
}

export interface FreelookKeys {
  forward?: boolean;
  back?: boolean;
  left?: boolean;
  right?: boolean;
  up?: boolean;
  down?: boolean;
  sprint?: boolean;
  slow?: boolean;
}

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

// Only synchronous intermediates. The camera owns its outputs and each saved cursor keeps its target.
const yaw = new THREE.Quaternion();
const pitch = new THREE.Quaternion();
const viewRotation = new THREE.Quaternion();
const eyeOffset = new THREE.Vector3();
const oldEye = new THREE.Vector3();
const newEye = new THREE.Vector3();
const flightAxis = new THREE.Vector3();
const flightDirection = new THREE.Vector3();

function clampPitch(xRot: number): number {
  return THREE.MathUtils.clamp(xRot, -X_ROT_LIMIT, X_ROT_LIMIT);
}

/**
 * `to_camera_transform` rotates about X by `-xRot`, then about Y by `-yRot`. A quaternion, not
 * `Object3D.lookAt`: lookAt is undefined when the view is parallel to up, as in the top and
 * bottom view snaps.
 * @perFrame
 */
export function cursorQuaternion(cursor: EditorCursor, result = new THREE.Quaternion()): THREE.Quaternion {
  yaw.setFromAxisAngle(AXIS_Y, -cursor.yRot);
  pitch.setFromAxisAngle(AXIS_X, -cursor.xRot);
  return result.multiplyQuaternions(yaw, pitch);
}

/** @perFrame Where `to_camera_transform` puts the eye for this cursor. */
export function cursorCameraPosition(cursor: EditorCursor, eye = new THREE.Vector3()): THREE.Vector3 {
  eyeOffset.set(0, 0, 1).applyAxisAngle(AXIS_X, -cursor.xRot).applyAxisAngle(AXIS_Y, -cursor.yRot);
  return eye.addVectors(eyeOffset.multiplyScalar(cursor.distance), cursor.target);
}

/**
 * The inverse of `cursorCameraPosition`. Every gesture starts here, not from cached rotations,
 * so a camera that `frameSceneBounds` moved is not snapped back to a stale pose on the next drag.
 * An eye on the focus point has no direction and yields zero rotations, which callers read as
 * "leave the orientation alone".
 * @perFrame
 */
export function cursorFromCamera(position: THREE.Vector3, target: THREE.Vector3): EditorCursor {
  const offset = eyeOffset.subVectors(position, target);
  const distance = offset.length();
  if (distance < DEGENERATE_DISTANCE) {
    return { target: target.clone(), xRot: 0, yRot: 0, distance: 0 };
  }
  const dir = offset.divideScalar(distance);
  return {
    target: target.clone(),
    xRot: Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)),
    yRot: Math.atan2(-dir.x, dir.z),
    distance,
  };
}

/**
 * `_nav_orbit`: the eye swings around the focus point. Pitch is clamped at the poles. Yaw
 * accumulates without a wrap or a clamp, as in Godot.
 * @perFrame
 */
export function orbitCursor(cursor: EditorCursor, dx: number, dy: number): EditorCursor {
  const radiansPerPixel = degToRad(ORBIT_DEGREES_PER_PIXEL);
  return {
    target: cursor.target,
    xRot: clampPitch(cursor.xRot + dy * radiansPerPixel),
    yRot: cursor.yRot + dx * radiansPerPixel,
    distance: cursor.distance,
  };
}

/**
 * `_nav_pan`: the focus point slides in the screen plane, at a speed that scales with the radius.
 * @perFrame
 */
export function panCursor(cursor: EditorCursor, dx: number, dy: number): EditorCursor {
  const speed = (PAN_PIXELS_TO_UNITS * cursor.distance) / DISTANCE_DEFAULT;
  return slideCursorInViewPlane(cursor, -dx * speed, dy * speed);
}

/**
 * Slides the focus point in the screen plane, in world units: `+right` moves it right on screen,
 * `+up` moves it up. Pan and zoom-to-pointer share it, so the two cannot disagree about which
 * way screen-y runs.
 */
export function slideCursorInViewPlane(cursor: EditorCursor, right: number, up: number): EditorCursor {
  const rotation = cursorQuaternion(cursor, viewRotation);
  return {
    target: cursor.target.clone().set(right, up, 0).applyQuaternion(rotation).add(cursor.target),
    xRot: cursor.xRot,
    yRot: cursor.yRot,
    distance: cursor.distance,
  };
}

/**
 * `scale_cursor_distance`: the radius is multiplied, never added to, so zoom slows near the focus
 * point and never crosses it. The range comes from the camera's clip planes, as in Godot.
 * @perFrame
 */
export function scaleCursorDistance(cursor: EditorCursor, scale: number, range: ZoomRange): EditorCursor {
  return {
    target: cursor.target,
    xRot: cursor.xRot,
    yRot: cursor.yRot,
    distance: clampToZoomRange(cursor.distance * scale, range),
  };
}

/**
 * `scale_freelook_speed`: the wheel multiplies the flight speed while freelook is on. Godot holds
 * the speed to the range it holds the orbit radius to.
 */
export function scaleFreelookSpeed(speed: number, scale: number, range: ZoomRange): number {
  return clampToZoomRange(speed * scale, range);
}

/** The one range Godot derives from the clip planes, for the orbit radius and the flight speed. */
export function zoomLimits(range: ZoomRange): { min: number; max: number } {
  return {
    min: Math.max(range.near * 4, ZOOM_DISTANCE_MIN),
    max: Math.min(range.far / 4, ZOOM_DISTANCE_MAX),
  };
}

/** An inverted range gives its middle. */
function clampToZoomRange(value: number, range: ZoomRange): number {
  const { min, max } = zoomLimits(range);
  return min > max ? (min + max) / 2 : THREE.MathUtils.clamp(value, min, max);
}

/**
 * `_nav_zoom`, vertical style: dragging down pushes the eye out, up pulls it in. The two are
 * exact inverses, so a drag back to its start restores the radius.
 * @perFrame
 */
export function dollyCursor(cursor: EditorCursor, dy: number, range: ZoomRange): EditorCursor {
  if (dy === 0) return cursor;
  const scale = dy > 0 ? 1 + dy * DRAG_ZOOM_SPEED : 1 / (1 - dy * DRAG_ZOOM_SPEED);
  return scaleCursorDistance(cursor, scale, range);
}

/**
 * Godot applies its multiplier per notch, so the scale is exponential in notches: sixteen small
 * trackpad events zoom exactly as far as one big event over the same distance. The browser
 * normalisation and the per-event cap live in `pointerGesture.ts`.
 */
export function wheelZoomScale(event: WheelEventLike): number {
  const notches = clampWheelNotches(wheelNotches(event));
  if (notches === 0) return 1;
  return WHEEL_ZOOM_MULTIPLIER ** notches;
}

/**
 * The browser merges two Godot bindings: `WHEEL_UP`/`WHEEL_DOWN` always zooms, and
 * `InputEventPanGesture` pans on Shift and zooms on Ctrl. The wheel takes the unmodified slot,
 * since the browser cannot tell the devices apart. Ctrl zooms both as Godot's zoom modifier and
 * as the browser's trackpad pinch.
 */
export function resolveWheelMode(mods: NavModifiers): 'pan' | 'zoom' {
  return mods.shiftKey && !mods.ctrlKey ? 'pan' : 'zoom';
}

/**
 * `_nav_look`: the eye stays put and the focus point swings around it. Godot rotates the cursor,
 * then moves the focus point by how far the eye would have moved.
 * @perFrame
 */
export function freelookCursor(cursor: EditorCursor, dx: number, dy: number): EditorCursor {
  const radiansPerPixel = degToRad(FREELOOK_DEGREES_PER_PIXEL);
  const rotated: EditorCursor = {
    target: cursor.target,
    xRot: clampPitch(cursor.xRot + dy * radiansPerPixel),
    yRot: cursor.yRot + dx * radiansPerPixel,
    distance: cursor.distance,
  };
  const eyeDrift = cursorCameraPosition(cursor, oldEye).sub(cursorCameraPosition(rotated, newEye));
  return {
    target: rotated.target.clone().add(eyeDrift),
    xRot: rotated.xRot,
    yRot: rotated.yRot,
    distance: rotated.distance,
  };
}

/** @perFrame Godot's camera-relative flight adds unit axes so diagonals are faster. */
export function freelookMoveCursor(
  cursor: EditorCursor,
  keys: FreelookKeys,
  unitsPerSecond: number,
  deltaSeconds: number
): EditorCursor {
  const basis = cursorQuaternion(cursor, viewRotation);
  const direction = flightDirection.set(0, 0, 0);
  if (keys.forward || keys.back) {
    const forward = flightAxis.set(0, 0, -1).applyQuaternion(basis);
    if (keys.forward) direction.add(forward);
    if (keys.back) direction.sub(forward);
  }
  if (keys.right || keys.left) {
    const right = flightAxis.set(1, 0, 0).applyQuaternion(basis);
    if (keys.right) direction.add(right);
    if (keys.left) direction.sub(right);
  }
  if (keys.up || keys.down) {
    const up = flightAxis.set(0, 1, 0).applyQuaternion(basis);
    if (keys.up) direction.add(up);
    if (keys.down) direction.sub(up);
  }
  if (direction.lengthSq() === 0) return cursor;

  const speed =
    unitsPerSecond *
    (keys.sprint ? FREELOOK_SPRINT_MULTIPLIER : 1) *
    (keys.slow ? FREELOOK_SLOW_MULTIPLIER : 1);
  const motion = direction.multiplyScalar(speed * deltaSeconds);
  return {
    target: cursor.target.clone().add(motion),
    xRot: cursor.xRot,
    yRot: cursor.yRot,
    distance: cursor.distance,
  };
}

/** Point the eye at one of the six axis-aligned faces, keeping focus and radius. */
export function viewSnapCursor(cursor: EditorCursor, view: GodotViewAngle): EditorCursor {
  return { ...cursor, ...VIEW_ANGLES[view] };
}

/**
 * `_update_camera`'s orthogonal frustum height: what the perspective camera sees at the focus
 * point. Zoom therefore works in orthographic mode, where moving the eye changes nothing.
 */
export function orthographicHeight(distance: number, fovDegrees: number): number {
  return 2 * distance * Math.tan(degToRad(fovDegrees) / 2);
}
