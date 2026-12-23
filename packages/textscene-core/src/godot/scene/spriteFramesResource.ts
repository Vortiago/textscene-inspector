/** Godot 4.6.3's `SpriteFrames` resource facts, apart from the Sprite sheet frames in `spriteFrames.ts`. */

import type { RequiredKey } from '../variant/dictionaryKeys.js';

/**
 * `SPRITE_FRAME_MINIMUM_DURATION` (`scene/resources/sprite_frames.h:35`): `_set_animations` floors
 * each frame's `duration` at it (`sprite_frames.cpp:225`).
 */
export const SPRITE_FRAME_MINIMUM_DURATION = 0.01;

/** The SpriteFrames animation defaults, sprite_frames.h:45-48. */
export const SPRITE_FRAMES_ANIMATION_DEFAULTS = { fps: 5, loop: true } as const;

/** `_set_animations` drops an animation that lacks one. */
export const SPRITE_FRAMES_ANIMATION_KEYS: readonly RequiredKey[] = [
  { key: 'name', guard: 'sprite_frames.cpp:200' },
  { key: 'speed', guard: 'sprite_frames.cpp:201' },
  { key: 'loop', guard: 'sprite_frames.cpp:202' },
  { key: 'frames', guard: 'sprite_frames.cpp:203' },
];

/** `_set_animations` drops a frame that lacks one. */
export const SPRITE_FRAMES_FRAME_KEYS: readonly RequiredKey[] = [
  { key: 'texture', guard: 'sprite_frames.cpp:222' },
  { key: 'duration', guard: 'sprite_frames.cpp:223' },
];
