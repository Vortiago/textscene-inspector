import type { Diagnostic, RuleArm, RuleContext } from '../../../../linter/types.js';
import { clearedAnimationReport, droppedFrameReport, missingFramesReport } from './emptySlot.js';
import { framePastEndReport } from './framePastEnd.js';
import { resetFrameReport } from './frameReset.js';

/** One set for each class, whose setters stand in a file of their own. */
export interface AnimatedSpriteArms {
  readonly missingSpriteFrames: RuleArm;
  readonly animationWithoutSpriteFrames: RuleArm;
  readonly frameWithoutSpriteFrames: RuleArm;
  readonly frameAboveReset: RuleArm;
  readonly framePastEnd: RuleArm;
}

/** @canonical The diagnostics of an AnimatedSprite2D or AnimatedSprite3D: its SpriteFrames, animation and playhead */
export function animatedSpriteReports({ node, scene }: RuleContext, arms: AnimatedSpriteArms): Diagnostic[] {
  return [
    ...missingFramesReport(node, arms.missingSpriteFrames),
    ...clearedAnimationReport(node, arms.animationWithoutSpriteFrames),
    ...droppedFrameReport(node, arms.frameWithoutSpriteFrames),
    ...resetFrameReport(node, scene.internalResources, arms.frameAboveReset),
    ...framePastEndReport(node, scene.internalResources, arms.framePastEnd),
  ];
}
