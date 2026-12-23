import type { LintRule } from '../../../linter/types.js';
import { ruleRegistry } from '../../../linter/RuleRegistry.js';
import { armEmits } from '../../../linter/ruleArms.js';
import {
  animatedSpriteArms,
  animatedSpriteReports,
} from '../../../resources/textures/spriteframes/linter/animatedSpriteReports.js';

const arms = animatedSpriteArms('animatedsprite3d', {
  animationWithoutSpriteFrames: 'sprite_3d.cpp:1441',
  frameWithoutSpriteFrames: 'sprite_3d.cpp:1263',
  frameAboveReset: 'sprite_3d.cpp:1458',
  framePastEnd: 'sprite_3d.cpp:1273',
});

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
