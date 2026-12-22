import { SPRITE_FRAMES_ANIMATION_KEYS } from '../../../godot/scene/spriteFramesResource.js';
import { missingKey } from '../../../godot/variant/dictionaryKeys.js';
import { readVariant } from '../../../godot/variant/strToVar.js';
import { arrayElements } from '../../../godot/variant/variantCast.js';
import { armDiagnostic } from '../../../linter/ruleArms.js';
import type { Diagnostic, RuleArm } from '../../../linter/types.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';
import type { RawNode, TscnInternalResource } from '../../../parser/types.js';
import { resolveSubResourceRef } from '../../SubResourceResolver.js';
import { decodeSpriteFrames } from './decode.js';
import { loadedSprite, type Animations } from './loadingSprite.js';
import { spriteFramesWhenApplied } from './spriteFramesWhenApplied.js';

type Writes = ReturnType<typeof propertyWrites>;

/** Each playhead property, the field that holds it, and the properties whose setters reset it. */
const PLAYHEAD = [
  { key: 'frame', field: 'frame', resetBy: ['sprite_frames', 'animation'] },
  { key: 'frame_progress', field: 'progress', resetBy: ['sprite_frames', 'animation', 'frame'] },
] as const;

function isAboveReset(writes: Writes, key: string, resetBy: readonly string[]): boolean {
  const written = writes.map(([property]) => property);
  const at = written.lastIndexOf(key);
  return at >= 0 && resetBy.some((name) => written.lastIndexOf(name) > at);
}

// sprite_frames.cpp:195-203
function storesNoAnimation(text: string): boolean {
  const read = readVariant(text);
  if (!('value' in read)) return false;
  return arrayElements(read.value).every((animation) => missingKey(animation, SPRITE_FRAMES_ANIMATION_KEYS));
}

/** Null where the file does not hold the animations, or holds one that the decoder cannot read. */
function animationsOf(ref: string, resources: readonly TscnInternalResource[]): Animations | null {
  const frames = resolveSubResourceRef(ref, resources);
  if (frames?.type !== 'SpriteFrames') return null;
  const decoded = decodeSpriteFrames(frames.data, () => null);
  if (decoded) return decoded.animations;
  return storesNoAnimation(frames.data.animations!) ? new Map() : null;
}

/** @canonical The errors of a `frame` or `frame_progress` line that a later line of an animated sprite resets */
export function resetFrameReport(
  node: RawNode,
  resources: readonly TscnInternalResource[],
  arm: RuleArm
): Diagnostic[] {
  const { rawProperties } = node;
  const writes = propertyWrites(rawProperties);
  const early = PLAYHEAD.filter(({ key, resetBy }) => isAboveReset(writes, key, resetBy)).filter(
    // Godot drops a frame above the first SpriteFrames, and `droppedFrameReport` reports that.
    ({ key }) => key !== 'frame' || spriteFramesWhenApplied(rawProperties, key) !== undefined
  );
  if (early.length === 0) return [];

  const animations = new Map<string, Animations | null>();
  const framesAt = (ref: string) => {
    if (!animations.has(ref)) animations.set(ref, animationsOf(ref, resources));
    return animations.get(ref)!;
  };
  const loaded = loadedSprite(writes, framesAt);
  if ([...animations.values()].includes(null)) return [];

  return early.flatMap(({ key, field, resetBy }) => {
    const text = rawProperties[key]!;
    const writtenLast = loadedSprite([...writes, [key, text]], framesAt);
    if (Object.is(writtenLast[field], loaded[field])) return [];
    const setters = resetBy.map((name) => `'${name}'`).join(' and ');
    return [
      armDiagnostic(
        arm,
        node,
        `Property '${key}' is set to ${text} above a line that resets it, so the node loads with ${key} ${loaded[field]}. Write it below ${setters}.`
      ),
    ];
  });
}
