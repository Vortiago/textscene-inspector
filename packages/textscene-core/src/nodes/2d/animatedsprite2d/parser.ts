/**
 * AnimatedSprite2D parser: the Node2D transform and the SpriteFrames playback
 * properties. The SpriteFrames resource itself decodes at render time, from the
 * resolved sub- or ext-resource.
 */

import { unquoteLiteral, type ParsedHeading } from '../../../parser/utils';
import { parseNode2D } from '../../base/node2d/parser';
import { boolOr, floatOr, intOr, vec2Or } from '../../../parser/valueParsers';
import { holdsResource } from '../../../godot/scene/resourceLiteral.js';
import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation.js';
import type { AnimatedSprite2DProperties } from './types';
import { spriteFramesWhenApplied } from './spriteFramesWhenApplied';

export function parseAnimatedSprite2D(
  heading: ParsedHeading,
  properties: Record<string, string>
): AnimatedSprite2DProperties {
  const base = parseNode2D(heading, properties);
  const result: AnimatedSprite2DProperties = {
    ...base,
    frame: intOr(properties.frame, 0),
    speed_scale: floatOr(properties.speed_scale, 1),
    centered: boolOr(properties.centered, true),
    offset: vec2Or(properties.offset, { x: 0, y: 0 }, 'AnimatedSprite2D'),
    flip_h: boolOr(properties.flip_h, false),
    flip_v: boolOr(properties.flip_v, false),
  };
  if (holdsResource(properties.sprite_frames)) result.sprite_frames = properties.sprite_frames;
  if (properties.animation === undefined) return result;
  const animation = unquoteLiteral(properties.animation);
  if (spriteFramesWhenApplied(properties, 'animation') !== undefined) result.animation = animation;
  // `set_animation` keeps a name the sprite already holds (animated_sprite_2d.cpp:554-556).
  else if (animation !== DEFAULT_ANIMATION_NAME) result.isAnimationCleared = true;
  return result;
}
