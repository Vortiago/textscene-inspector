import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation.js';
import {
  SPRITE_FRAMES_ANIMATION_KEYS,
  SPRITE_FRAMES_FRAME_KEYS,
} from '../../../godot/scene/spriteFramesResource.js';
import { dictionaryField, missingKey, type RequiredKey } from '../../../godot/variant/dictionaryKeys.js';
import { readVariant } from '../../../godot/variant/strToVar.js';
import { arrayElements, castVariant } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import { NIL_VALUE, type VariantValue } from '../../../godot/variant/variantValue.js';

/** What `_set_animations` keeps of an animation that a sprite reads before it plays. */
export interface StoredAnimation {
  readonly frames: readonly VariantValue[];
}

// A resource is a whole frame (sprite_frames.cpp:212-216).
/** @canonical The key that a frame of a SpriteFrames animation lacks, for which Godot drops the frame */
export function missingFrameKey(frame: VariantValue): RequiredKey | undefined {
  return frame.type === VARIANT_TYPE.OBJECT ? undefined : missingKey(frame, SPRITE_FRAMES_FRAME_KEYS);
}

function nameOf(animation: VariantValue): string {
  const name = castVariant(dictionaryField(animation, 'name') ?? NIL_VALUE, VARIANT_TYPE.STRING_NAME);
  return name.type === VARIANT_TYPE.STRING_NAME ? name.value : '';
}

function framesOf(animation: VariantValue): VariantValue[] {
  const frames = arrayElements(dictionaryField(animation, 'frames') ?? NIL_VALUE);
  return frames.filter((frame) => missingFrameKey(frame) === undefined);
}

// sprite_frames.cpp:195-231
/** @canonical The animations that the `animations` text of a SpriteFrames stores, null where Godot cannot read it */
export function storedAnimations(text: string | undefined): ReadonlyMap<string, StoredAnimation> | null {
  // sprite_frames.cpp:286-288
  if (text === undefined) return new Map([[DEFAULT_ANIMATION_NAME, { frames: [] }]]);
  const read = readVariant(text);
  if ('error' in read) return null;
  const whole = arrayElements(read.value).filter(
    (animation) => missingKey(animation, SPRITE_FRAMES_ANIMATION_KEYS) === undefined
  );
  return new Map(whole.map((animation) => [nameOf(animation), { frames: framesOf(animation) }]));
}
