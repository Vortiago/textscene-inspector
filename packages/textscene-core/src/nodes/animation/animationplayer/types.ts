/**
 * AnimationPlayer type definitions. The property surface mirrors the linterParser.ts validators.
 * Clip data (`anims/*` and `libraries`) is a parsed structure for the details panel, since the
 * `.tscn` stores clips as sub-resources.
 */

import type { NodeProperties } from '../../node/types';
import { AnimationCallbackModeProcess, AnimationCallbackModeMethod } from '../../../godot/scene/animation';
import type { EnumValue } from '../../../godot/classdb/enumNames.js';

/**
 * An AnimationLibrary SubResource the node references with `libraries/<name> = SubResource("id")`.
 * The parser captures only the reference. animationResolver.ts resolves the clips render-side.
 */
export interface AnimationLibraryRef {
  /** Library name; `''` for the default `libraries/` library. */
  name: string;
  /** SubResource id of the referenced AnimationLibrary. */
  subResourceId: string;
}

export interface AnimationPlayerProperties extends NodeProperties {
  /** Playback speed multiplier (default: 1.0). */
  speed_scale: number;

  /** Default blend time between animations in seconds (default: 0.0). */
  playback_default_blend_time: number;

  /** Process callback mode (default: IDLE); deprecated key `playback_process_mode`. */
  callback_mode_process: EnumValue<typeof AnimationCallbackModeProcess>;

  /** Method call mode (default: DEFERRED); deprecated key `method_call_mode`. */
  callback_mode_method: EnumValue<typeof AnimationCallbackModeMethod>;

  /** Whether the mixer applies anything (default: true); deprecated key `playback_active`. */
  active: boolean;

  /** Name of the animation to play automatically on ready (empty = none). */
  autoplay: string;

  /** Currently playing animation name (empty = none). */
  current_animation: string;

  /** Length of the current animation in seconds (runtime; default: 0.0). */
  current_animation_length: number;

  /** Position in the current animation in seconds (runtime; default: 0.0). */
  current_animation_position: number;

  /** Node path to the root node whose descendants are animatable. */
  root_node: string;

  /** The path of the transform tracks that move nothing (empty = none). */
  root_motion_track: string;

  /** AnimationLibrary references captured from `libraries/<name>` keys. */
  libraries: AnimationLibraryRef[];
}
