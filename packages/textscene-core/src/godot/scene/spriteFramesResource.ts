/** Godot 4.6.3's `SpriteFrames` resource facts, apart from the Sprite sheet frames in `spriteFrames.ts`. */

/**
 * `SPRITE_FRAME_MINIMUM_DURATION` (`scene/resources/sprite_frames.h:35`): `_set_animations` floors
 * each frame's `duration` at it (`sprite_frames.cpp:225`).
 */
export const SPRITE_FRAME_MINIMUM_DURATION = 0.01;

/** The SpriteFrames animation defaults, sprite_frames.h:45-48. */
export const SPRITE_FRAMES_ANIMATION_DEFAULTS = { fps: 5, loop: true } as const;
