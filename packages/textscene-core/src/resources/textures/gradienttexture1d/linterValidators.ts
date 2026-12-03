/** GradientTexture1D property validation (`scene/resources/gradient_texture.cpp:57-59`). */

// Registers Resource, so the inherited keys resolve when this module loads alone.
import '../../resource/linterValidators.js';
import { validatorRegistry } from '../../../linter/ValidatorRegistry.js';
import { v } from '../../../linter/validators/index.js';

validatorRegistry.registerAll('GradientTexture1D', {
  gradient: v.resourceReference('gradient'),
  width: v.int('width', { min: 1, max: 16384, enforced: 'gradient_texture.cpp:144' }),
  use_hdr: v.boolean('use_hdr'),
});
