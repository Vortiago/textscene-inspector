import type { LintRule } from '../../../linter/types.js';
import { ruleRegistry } from '../../../linter/RuleRegistry.js';
import { armEmits } from '../../../linter/ruleArms.js';
import {
  animatedSpriteArms,
  animatedSpriteReports,
} from '../../../resources/textures/spriteframes/linter/animatedSpriteReports.js';

const arms = animatedSpriteArms('animatedsprite2d', {
  animationWithoutSpriteFrames: 'animated_sprite_2d.cpp:563',
  frameWithoutSpriteFrames: 'animated_sprite_2d.cpp:360',
  frameAboveReset: 'animated_sprite_2d.cpp:580',
  framePastEnd: 'animated_sprite_2d.cpp:370',
});

const animatedSprite2DValidationRule: LintRule = {
  meta: {
    name: 'valid-animatedsprite2d-resources',
    description:
      'Reports a missing SpriteFrames, and the animation and frame an AnimatedSprite2D loses to the file order',
    category: 'validation',
    applicableNodeTypes: ['AnimatedSprite2D'],
    emits: armEmits(arms),
  },
  check: (context) => animatedSpriteReports(context, arms),
};

ruleRegistry.register(animatedSprite2DValidationRule);
