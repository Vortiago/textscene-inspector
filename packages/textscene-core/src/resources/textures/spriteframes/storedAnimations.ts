import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation.js';
import {
  SPRITE_FRAMES_ANIMATION_DEFAULTS,
  SPRITE_FRAMES_ANIMATION_KEYS,
  SPRITE_FRAMES_FRAME_KEYS,
} from '../../../godot/scene/spriteFramesResource.js';
import { stringLiteral } from '../../../godot/string/string.js';
import { dictionaryField, missingKey, type RequiredKey } from '../../../godot/variant/dictionaryKeys.js';
import { readVariant, type VariantReading } from '../../../godot/variant/strToVar.js';
import { arrayElements, castVariant, toFloat } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import { NIL_VALUE, type VariantValue } from '../../../godot/variant/variantValue.js';
import { literalPathOf } from '../../SubResourceResolver.js';

/** What `_set_animations` keeps of an animation. The path of a resource in `frames` is its reference text. */
export interface StoredAnimation {
  readonly frames: readonly VariantValue[];
  readonly fps: number;
  readonly loop: boolean;
}

const REFERENCE_TEXTS: VariantReading = {
  resourceOf: (kind, id) => ({ path: `${kind}(${stringLiteral(id)})` }),
  resourceAt: (path) => ({ path: literalPathOf(path) }),
};

// sprite_frames.cpp:212-216
/** @canonical The key that a frame of a SpriteFrames animation lacks, for which Godot drops the frame */
export function missingFrameKey(frame: VariantValue): RequiredKey | undefined {
  return frame.type === VARIANT_TYPE.OBJECT ? undefined : missingKey(frame, SPRITE_FRAMES_FRAME_KEYS);
}

function nameOf(animation: VariantValue): string {
  const name = castVariant(dictionaryField(animation, 'name') ?? NIL_VALUE, VARIANT_TYPE.STRING_NAME);
  return name.type === VARIANT_TYPE.STRING_NAME ? name.value : '';
}

function loopOf(animation: VariantValue): boolean {
  const loop = castVariant(dictionaryField(animation, 'loop') ?? NIL_VALUE, VARIANT_TYPE.BOOL);
  return loop.type === VARIANT_TYPE.BOOL && loop.value;
}

function framesOf(animation: VariantValue): VariantValue[] {
  const frames = arrayElements(dictionaryField(animation, 'frames') ?? NIL_VALUE);
  return frames.filter((frame) => missingFrameKey(frame) === undefined);
}

function storedAnimation(animation: VariantValue): StoredAnimation {
  return {
    frames: framesOf(animation),
    fps: toFloat(dictionaryField(animation, 'speed') ?? NIL_VALUE),
    loop: loopOf(animation),
  };
}

// sprite_frames.cpp:195-231
/** @canonical The animations that the `animations` text of a SpriteFrames stores, null where Godot cannot read it */
export function storedAnimations(text: string | undefined): ReadonlyMap<string, StoredAnimation> | null {
  // sprite_frames.cpp:286-288
  if (text === undefined)
    return new Map([[DEFAULT_ANIMATION_NAME, { frames: [], ...SPRITE_FRAMES_ANIMATION_DEFAULTS }]]);
  const read = readVariant(text, REFERENCE_TEXTS);
  if ('error' in read) return null;
  const whole = arrayElements(read.value).filter(
    (animation) => missingKey(animation, SPRITE_FRAMES_ANIMATION_KEYS) === undefined
  );
  return new Map(whole.map((animation) => [nameOf(animation), storedAnimation(animation)]));
}
