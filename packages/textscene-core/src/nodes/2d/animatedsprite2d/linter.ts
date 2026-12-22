import type { LintRule } from '../../../linter/types.js';
import { ruleRegistry } from '../../../linter/RuleRegistry.js';
import { armEmits, groundedArm, type RuleArms } from '../../../linter/ruleArms.js';
import {
  clearedAnimationReport,
  droppedFrameReport,
  missingFramesReport,
} from '../../../resources/textures/spriteframes/linter/emptySlot.js';
import { framePastEndReport } from '../../../resources/textures/spriteframes/linter/framePastEnd.js';
import { resetFrameReport } from '../../../resources/textures/spriteframes/linter/frameReset.js';

const arms = {
  missingSpriteFrames: groundedArm('animatedsprite2d-requires-spriteframes', {
    kind: 'configuration-warning',
  }),
  animationWithoutSpriteFrames: {
    severity: 'error',
    ruleName: 'animatedsprite2d-animation-no-spriteframes',
    grounding: { kind: 'engine', at: 'animated_sprite_2d.cpp:563' },
  },
  frameWithoutSpriteFrames: {
    severity: 'error',
    ruleName: 'animatedsprite2d-frame-no-spriteframes',
    grounding: { kind: 'engine', at: 'animated_sprite_2d.cpp:360' },
  },
  frameAboveReset: {
    severity: 'error',
    ruleName: 'animatedsprite2d-frame-reset',
    grounding: { kind: 'engine', at: 'animated_sprite_2d.cpp:580' },
  },
  framePastEnd: {
    severity: 'error',
    ruleName: 'animatedsprite2d-frame-past-end',
    grounding: { kind: 'engine', at: 'animated_sprite_2d.cpp:370' },
  },
} as const satisfies RuleArms<string>;

const animatedSprite2DValidationRule: LintRule = {
  meta: {
    name: 'valid-animatedsprite2d-resources',
    description:
      'Reports a missing SpriteFrames, and the animation and frame an AnimatedSprite2D loses to the file order',
    category: 'validation',
    applicableNodeTypes: ['AnimatedSprite2D'],
    emits: armEmits(arms),
  },
  check: ({ node, scene }) => [
    ...missingFramesReport(node, arms.missingSpriteFrames),
    ...clearedAnimationReport(node, arms.animationWithoutSpriteFrames),
    ...droppedFrameReport(node, arms.frameWithoutSpriteFrames),
    ...resetFrameReport(node, scene.internalResources, arms.frameAboveReset),
    ...framePastEndReport(node, scene.internalResources, arms.framePastEnd),
  ],
};

ruleRegistry.register(animatedSprite2DValidationRule);
