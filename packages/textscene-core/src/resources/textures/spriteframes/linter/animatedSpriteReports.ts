import { groundedArm, type RuleArms } from '../../../../linter/ruleArms.js';
import type { Diagnostic, RuleContext } from '../../../../linter/types.js';
import { clearedAnimationReport, droppedFrameReport, missingFramesReport } from './emptySlot.js';
import { framePastEndReport } from './framePastEnd.js';
import { resetFrameReport } from './frameReset.js';

/** The line of each class's own setter behind an arm. */
interface AnimatedSpriteCites {
  readonly animationWithoutSpriteFrames: string;
  readonly frameWithoutSpriteFrames: string;
  readonly frameAboveReset: string;
  readonly framePastEnd: string;
}

/** @canonical The arms of an AnimatedSprite2D or AnimatedSprite3D, under `prefix`, its type in lower case */
export function animatedSpriteArms(prefix: string, at: AnimatedSpriteCites) {
  const arms = {
    missingSpriteFrames: groundedArm(`${prefix}-requires-spriteframes`, { kind: 'configuration-warning' }),
    animationWithoutSpriteFrames: {
      severity: 'error',
      ruleName: `${prefix}-animation-no-spriteframes`,
      grounding: { kind: 'engine', at: at.animationWithoutSpriteFrames },
    },
    frameWithoutSpriteFrames: {
      severity: 'error',
      ruleName: `${prefix}-frame-no-spriteframes`,
      grounding: { kind: 'engine', at: at.frameWithoutSpriteFrames },
    },
    frameAboveReset: {
      severity: 'error',
      ruleName: `${prefix}-frame-reset`,
      grounding: { kind: 'engine', at: at.frameAboveReset },
    },
    framePastEnd: {
      severity: 'error',
      ruleName: `${prefix}-frame-past-end`,
      grounding: { kind: 'engine', at: at.framePastEnd },
    },
  } as const satisfies RuleArms<string>;
  return arms;
}

/** @canonical The diagnostics of an AnimatedSprite2D or AnimatedSprite3D: its SpriteFrames, animation and playhead */
export function animatedSpriteReports(
  { node, scene }: RuleContext,
  arms: ReturnType<typeof animatedSpriteArms>
): Diagnostic[] {
  return [
    ...missingFramesReport(node, arms.missingSpriteFrames),
    ...clearedAnimationReport(node, arms.animationWithoutSpriteFrames),
    ...droppedFrameReport(node, arms.frameWithoutSpriteFrames),
    ...resetFrameReport(node, scene.internalResources, arms.frameAboveReset),
    ...framePastEndReport(node, scene.internalResources, arms.framePastEnd),
  ];
}
