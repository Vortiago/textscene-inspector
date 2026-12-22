import type { LintRule } from '../../../linter/types.js';
import { ruleRegistry } from '../../../linter/RuleRegistry.js';
import { armEmits, groundedArm, type RuleArms } from '../../../linter/ruleArms.js';
import {
  clearedAnimationReport,
  droppedFrameReport,
  missingFramesReport,
} from '../../../resources/textures/spriteframes/linterEmptySlot.js';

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
} as const satisfies RuleArms<string>;

const animatedSprite2DValidationRule: LintRule = {
  meta: {
    name: 'valid-animatedsprite2d-resources',
    description: 'Validates AnimatedSprite2D sprite_frames presence and animation references',
    category: 'validation',
    applicableNodeTypes: ['AnimatedSprite2D'],
    emits: armEmits(arms),
  },
  check: ({ node }) => [
    ...missingFramesReport(node, arms.missingSpriteFrames),
    ...clearedAnimationReport(node, arms.animationWithoutSpriteFrames),
    ...droppedFrameReport(node, arms.frameWithoutSpriteFrames),
  ],
};

ruleRegistry.register(animatedSprite2DValidationRule);
