import { ruleInt } from '../../../../godot/variant/intSlots.js';
import { armDiagnostic } from '../../../../linter/ruleArms.js';
import type { Diagnostic, RuleArm } from '../../../../linter/types.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';
import type { RawNode, TscnInternalResource } from '../../../../parser/types.js';
import { spriteFramesWhenApplied } from '../spriteFramesWhenApplied.js';
import { spriteInFile } from './spriteInFile.js';

/** @canonical The error of a `frame` line past the last frame of the animation that an animated sprite loads */
export function framePastEndReport(
  node: RawNode,
  resources: readonly TscnInternalResource[],
  arm: RuleArm
): Diagnostic[] {
  const { rawProperties } = node;
  const frame = ruleInt(rawProperties.frame);
  if (frame === null || frame <= 0) return [];
  if (spriteFramesWhenApplied(rawProperties, 'frame') === undefined) return [];

  const sprite = spriteInFile(propertyWrites(rawProperties), resources);
  const clip = sprite?.clip();
  if (!sprite || !clip) return [];
  const lastFrame = Math.max(0, clip.frames.length - 1);
  // A later line that resets the frame has its own report.
  if (frame <= lastFrame || sprite.frame !== lastFrame) return [];
  return [
    armDiagnostic(
      arm,
      node,
      `Property 'frame' is set to ${frame}, but the animation "${sprite.animation}" has ${clip.frames.length} frame(s), so the node loads with frame ${lastFrame}.`
    ),
  ];
}
