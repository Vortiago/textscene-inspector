import '../../resource/linterValidators.js';
import {
  SPRITE_FRAMES_ANIMATION_KEYS,
  SPRITE_FRAMES_FRAME_KEYS,
} from '../../../godot/scene/spriteFramesResource.js';
import { dictionaryField, missingKey, type RequiredKey } from '../../../godot/variant/dictionaryKeys.js';
import { strToVar } from '../../../godot/variant/strToVar.js';
import { castVariant } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import { NIL_VALUE, type VariantValue } from '../../../godot/variant/variantValue.js';
import { validatorRegistry, type PropertyValidator } from '../../../linter/ValidatorRegistry.js';
import { accepts, propertyError, v } from '../../../linter/validators/index.js';
import { valueCode } from '../../../linter/validators/v/codes.js';

interface DroppedElement {
  readonly element: string;
  readonly missing: RequiredKey;
}

function arrayElements(value: VariantValue = NIL_VALUE): readonly VariantValue[] {
  const array = castVariant(value, VARIANT_TYPE.ARRAY);
  return array.type === VARIANT_TYPE.ARRAY ? array.elements : [];
}

// A resource is a whole frame (sprite_frames.cpp:212-216).
function missingFrameKey(frame: VariantValue): RequiredKey | undefined {
  return frame.type === VARIANT_TYPE.OBJECT ? undefined : missingKey(frame, SPRITE_FRAMES_FRAME_KEYS);
}

function droppedFrom(animation: VariantValue, index: number): DroppedElement | undefined {
  const missing = missingKey(animation, SPRITE_FRAMES_ANIMATION_KEYS);
  if (missing) return { element: `animation ${index}`, missing };
  for (const [frameIndex, frame] of arrayElements(dictionaryField(animation, 'frames')).entries()) {
    const missingInFrame = missingFrameKey(frame);
    if (missingInFrame)
      return { element: `frame ${frameIndex} of animation ${index}`, missing: missingInFrame };
  }
  return undefined;
}

function firstDropped(animations: readonly VariantValue[]): DroppedElement | undefined {
  for (const [index, animation] of animations.entries()) {
    const dropped = droppedFrom(animation, index);
    if (dropped) return dropped;
  }
  return undefined;
}

const arrayLiteral = v.arrayLiteral('animations');

const animationsValidator: PropertyValidator = accepts((key, value, line) => {
  const malformed = arrayLiteral(key, value, line);
  if (malformed) return malformed;
  const dropped = firstDropped(arrayElements(strToVar(value)));
  if (!dropped) return null;
  const { element, missing } = dropped;
  return propertyError(
    key,
    line,
    `Property 'animations' has no "${missing.key}" key in ${element}, so Godot drops it (${missing.guard})`,
    valueCode('animations')
  );
}, 'Array literal of animation Dictionaries, each with name, speed, loop and frames');
animationsValidator.grounding = {
  kind: 'enforced',
  cite: 'sprite_frames.cpp:200-203, sprite_frames.cpp:222-223',
};

validatorRegistry.registerAll('SpriteFrames', { animations: animationsValidator });
