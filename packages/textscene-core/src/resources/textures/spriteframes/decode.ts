import {
  SPRITE_FRAME_MINIMUM_DURATION,
  SPRITE_FRAMES_ANIMATION_DEFAULTS,
} from '../../../godot/scene/spriteFramesResource.js';
import { dictionaryField } from '../../../godot/variant/dictionaryKeys.js';
import { toFloat } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import { NIL_VALUE, type VariantValue } from '../../../godot/variant/variantValue.js';
import { storedAnimations } from './storedAnimations.js';
import type { SpriteFramesAnimation, SpriteFramesData } from './types';

/** Null where Godot cannot read the animation list. `frameOf` builds a frame from its texture ref. */
export function decodeSpriteFrames<Frame>(
  properties: Readonly<Record<string, string>>,
  frameOf: (textureRef: string) => Frame
): SpriteFramesData<Frame> | null {
  const stored = storedAnimations(properties.animations);
  if (!stored) return null;
  const animations = new Map<string, SpriteFramesAnimation<Frame>>();
  for (const [name, { frames, fps, loop }] of stored) {
    animations.set(name, {
      name,
      frames: frames.map((frame) => {
        const ref = textureRefOf(frame);
        return ref === undefined ? null : frameOf(ref);
      }),
      durations: frames.map(durationOf),
      // Not Godot's rate: a speed that is not finite would make the frame index NaN.
      fps: Number.isFinite(fps) ? fps : SPRITE_FRAMES_ANIMATION_DEFAULTS.fps,
      loop,
    });
  }
  return { animations, hasAuthoredAnimations: properties.animations !== undefined && animations.size > 0 };
}

/** Undefined for a blank frame, which keeps its slot. */
function textureRefOf(frame: VariantValue): string | undefined {
  const texture = frame.type === VARIANT_TYPE.OBJECT ? frame : dictionaryField(frame, 'texture');
  return texture?.type === VARIANT_TYPE.OBJECT ? texture.resource?.path : undefined;
}

// sprite_frames.cpp:213, :225
function durationOf(frame: VariantValue): number {
  if (frame.type === VARIANT_TYPE.OBJECT) return 1;
  const duration = toFloat(dictionaryField(frame, 'duration') ?? NIL_VALUE);
  // Not Godot's duration: one that is not finite would stop the playback on its frame.
  return Number.isFinite(duration) ? Math.max(duration, SPRITE_FRAME_MINIMUM_DURATION) : 1;
}
