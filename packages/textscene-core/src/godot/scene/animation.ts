import { enumNamesByValue, labelEnumNames } from '../classdb/enumNames.js';
import { round } from '../math/math.js';

/**
 * The `animation` an AnimatedSprite holds before a scene assigns one: `SceneStringName(default_)`,
 * `"default"` (`scene/scene_string_names.h:131`). Both setters return on an unchanged value
 * (`animated_sprite_2d.cpp:554-556`, `sprite_3d.cpp:1432-1434`), so `animation = "default"` never
 * reaches the `frames.is_null()` `ERR_FAIL_MSG`: Godot loads it in silence, and no rule reports it.
 */
export const DEFAULT_ANIMATION_NAME = 'default';

/** The least length `Animation::set_length` keeps (animation.h:36, animation.cpp:3856). */
export const ANIM_MIN_LENGTH = 0.001;

// animation_mixer.cpp:55-90
export const LIBRARY_KEY_PREFIX = 'libraries/';
export const BUILT_CLIP_KEY_PREFIX = 'anims/';

/** @canonical Whether an AnimationMixer keeps libraries under a raw property key */
export function isLibraryKey(key: string): boolean {
  return key === 'libraries' || key.startsWith(LIBRARY_KEY_PREFIX);
}

/** @canonical Whether a raw property key adds a 3.x clip to the library an AnimationMixer builds */
export function isBuiltClipKey(key: string): boolean {
  return key.startsWith(BUILT_CLIP_KEY_PREFIX);
}

/** `AnimationMixer::AnimationCallbackModeProcess` (`scene/animation/animation_mixer.h:54-58`). */
export const AnimationCallbackModeProcess = {
  PHYSICS: 0,
  IDLE: 1,
  MANUAL: 2,
} as const;

/**
 * Each process mode by its integer. The 3.x `process_callback` and `playback_process_mode` aliases
 * of AnimationTree and AnimationPlayer redirect to `callback_mode_process`, so they share it.
 */
export const ANIMATION_CALLBACK_MODE_PROCESS_NAMES = enumNamesByValue(AnimationCallbackModeProcess);

/** Each process mode by its integer, in the labels the inspector hint prints (`animation_mixer.cpp:2471`). */
export const ANIMATION_CALLBACK_MODE_PROCESS_HINT_NAMES = labelEnumNames(AnimationCallbackModeProcess, {
  PHYSICS: 'Physics',
  IDLE: 'Idle',
  MANUAL: 'Manual',
});

/** `AnimationMixer::AnimationCallbackModeMethod` (`animation_mixer.h:60-63`). */
export const AnimationCallbackModeMethod = {
  DEFERRED: 0,
  IMMEDIATE: 1,
} as const;

/** Each method mode by its integer. AnimationPlayer's `method_call_mode` alias shares it. */
export const ANIMATION_CALLBACK_MODE_METHOD_NAMES = enumNamesByValue(AnimationCallbackModeMethod);

/** Each method mode by its integer, in the labels the inspector hint prints (`animation_mixer.cpp:2472`). */
export const ANIMATION_CALLBACK_MODE_METHOD_HINT_NAMES = labelEnumNames(AnimationCallbackModeMethod, {
  DEFERRED: 'Deferred',
  IMMEDIATE: 'Immediate',
});

/** `AnimationMixer::AnimationCallbackModeDiscrete` (`animation_mixer.h:65-69`). */
export const AnimationCallbackModeDiscrete = {
  DOMINANT: 0,
  RECESSIVE: 1,
  FORCE_CONTINUOUS: 2,
} as const;

/** Each discrete mode by its integer. */
export const ANIMATION_CALLBACK_MODE_DISCRETE_NAMES = enumNamesByValue(AnimationCallbackModeDiscrete);

/** Each discrete mode by its integer, in the labels the inspector hint prints (`animation_mixer.cpp:2473`). */
export const ANIMATION_CALLBACK_MODE_DISCRETE_HINT_NAMES = labelEnumNames(AnimationCallbackModeDiscrete, {
  DOMINANT: 'Dominant',
  RECESSIVE: 'Recessive',
  FORCE_CONTINUOUS: 'Force Continuous',
});

/** `Animation::LoopMode` (`scene/resources/animation.h:74-78`). */
export const AnimationLoopMode = {
  NONE: 0,
  LINEAR: 1,
  PINGPONG: 2,
} as const;

/** `Animation::UpdateMode` (`scene/resources/animation.h:68-72`). DISCRETE holds each key until the next one. */
export const AnimationUpdateMode = {
  CONTINUOUS: 0,
  DISCRETE: 1,
  CAPTURE: 2,
} as const;

/**
 * The highest `update` the keys of a value track store: `Animation::_set` clamps to 3, one past
 * CAPTURE (`scene/resources/animation.cpp:258-259`).
 */
export const ANIMATION_UPDATE_MODE_CEILING = 3;

/** A value blended between two keys, in the type of the property. */
// animation.cpp:5763-5770
export function castFromBlendwise(blended: number, type: 'BOOL' | 'INT'): number {
  if (type === 'BOOL') return blended >= 0.5 ? 1 : 0;
  return round(blended);
}

/** `Animation::InterpolationType` (`scene/resources/animation.h:58-64`). */
export const AnimationInterpolation = {
  NEAREST: 0,
  LINEAR: 1,
  CUBIC: 2,
  LINEAR_ANGLE: 3,
  CUBIC_ANGLE: 4,
} as const;
