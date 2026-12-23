import type { LintRule } from '../../../linter/types.js';
import { ruleRegistry } from '../../../linter/RuleRegistry.js';
import { armEmits, groundedArm, type RuleArms } from '../../../linter/ruleArms.js';
import { animatedSpriteReports } from '../../../resources/textures/spriteframes/linter/animatedSpriteReports.js';

const arms = {
  missingSpriteFrames: groundedArm('animatedsprite3d-requires-spriteframes', {
    kind: 'configuration-warning',
  }),
  animationWithoutSpriteFrames: {
    severity: 'error',
    ruleName: 'animatedsprite3d-animation-no-spriteframes',
    grounding: { kind: 'engine', at: 'sprite_3d.cpp:1441' },
  },
  frameWithoutSpriteFrames: {
    severity: 'error',
    ruleName: 'animatedsprite3d-frame-no-spriteframes',
    grounding: { kind: 'engine', at: 'sprite_3d.cpp:1263' },
  },
  frameAboveReset: {
    severity: 'error',
    ruleName: 'animatedsprite3d-frame-reset',
    grounding: { kind: 'engine', at: 'sprite_3d.cpp:1458' },
  },
  framePastEnd: {
    severity: 'error',
    ruleName: 'animatedsprite3d-frame-past-end',
    grounding: { kind: 'engine', at: 'sprite_3d.cpp:1273' },
  },
} as const satisfies RuleArms<string>;

const animatedSprite3DValidationRule: LintRule = {
  meta: {
    name: 'valid-animatedsprite3d-properties',
    description:
      'Reports a missing SpriteFrames, and the animation and frame an AnimatedSprite3D loses to the file order',
    category: 'validation',
    applicableNodeTypes: ['AnimatedSprite3D'],
    emits: armEmits(arms),
  },
  check: (context) => animatedSpriteReports(context, arms),
};

ruleRegistry.register(animatedSprite3DValidationRule);
