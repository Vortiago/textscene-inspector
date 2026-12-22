import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation.js';
import { heldResource } from '../../../godot/scene/resourceLiteral.js';
import { literalText } from '../../../godot/string/string.js';
import { ruleInt } from '../../../godot/variant/intSlots.js';
import { armDiagnostic } from '../../../linter/ruleArms.js';
import type { Diagnostic, RuleArm } from '../../../linter/types.js';
import type { RawNode } from '../../../parser/types.js';
import { spriteFramesWhenApplied } from './spriteFramesWhenApplied.js';

/** @canonical The warning of an AnimatedSprite2D or AnimatedSprite3D that holds no SpriteFrames */
export function missingFramesReport(node: RawNode, arm: RuleArm): Diagnostic[] {
  if (heldResource(node.rawProperties.sprite_frames) !== undefined) return [];
  return [
    armDiagnostic(
      arm,
      node,
      `${node.type} requires a 'sprite_frames' property. ${node.type} cannot play animations without a SpriteFrames resource.`
    ),
  ];
}

/** @canonical The error of an `animation` line that runs while an animated sprite holds no SpriteFrames */
export function clearedAnimationReport(node: RawNode, arm: RuleArm): Diagnostic[] {
  const { animation } = node.rawProperties;
  if (!animation || spriteFramesWhenApplied(node.rawProperties, 'animation') !== undefined) return [];
  const name = literalText(animation);
  // The setter returns first for the name it already holds (animated_sprite_2d.cpp:554, sprite_3d.cpp:1432).
  if (name === DEFAULT_ANIMATION_NAME) return [];
  return [
    armDiagnostic(
      arm,
      node,
      `Property 'animation' is set to "${name}" with no 'sprite_frames' in effect at that line. Godot clears 'animation', so the authored name never applies.`
    ),
  ];
}

/** @canonical The error of a `frame` line that runs while an animated sprite holds no SpriteFrames */
export function droppedFrameReport(node: RawNode, arm: RuleArm): Diagnostic[] {
  const frame = ruleInt(node.rawProperties.frame);
  // Frame 0 is the one the node holds anyway, and the validator reports a negative frame.
  if (frame === null || frame <= 0) return [];
  if (spriteFramesWhenApplied(node.rawProperties, 'frame') !== undefined) return [];
  return [
    armDiagnostic(
      arm,
      node,
      `Property 'frame' is set to ${frame} with no 'sprite_frames' in effect at that line. Godot drops the write, so the node loads on frame 0.`
    ),
  ];
}
