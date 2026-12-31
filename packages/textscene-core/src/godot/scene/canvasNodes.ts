/** Godot 4.6.3's BackBufferCopy and TouchScreenButton facts a scene's properties carry. */

import { enumNamesByValue, pascalCaseLabel, relabelEnumNames } from '../classdb/enumNames.js';
import type { Rect2 } from '../math/rect2.js';

/** `BackBufferCopy::CopyMode` (`scene/2d/back_buffer_copy.h:39-43`). */
export const BackBufferCopyMode = {
  DISABLED: 0,
  RECT: 1,
  VIEWPORT: 2,
} as const;

// back_buffer_copy.h:46
export const BACK_BUFFER_COPY_DEFAULT_RECT: Rect2 = Object.freeze({ x: -100, y: -100, w: 200, h: 200 });

/** Each copy mode by its integer, as `back_buffer_copy.cpp:98` hints it. */
export const BACK_BUFFER_COPY_MODE_NAMES = relabelEnumNames(
  enumNamesByValue(BackBufferCopyMode),
  pascalCaseLabel
);

/**
 * `TouchScreenButton::VisibilityMode` (`scene/2d/physics/touch_screen_button.h:42-45`), whose
 * members carry a `VISIBILITY_` prefix.
 */
export const TouchScreenButtonVisibilityMode = {
  ALWAYS: 0,
  TOUCHSCREEN_ONLY: 1,
} as const;

/** Each visibility mode by its integer, spelled as its constant (`touch_screen_button.cpp:442` is the hint site). */
export const TOUCH_SCREEN_BUTTON_VISIBILITY_MODE_NAMES = enumNamesByValue(TouchScreenButtonVisibilityMode);
