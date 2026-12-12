import '../../resource/linterValidators.js';
import { validatorRegistry } from '../../../linter/ValidatorRegistry.js';
import { GRADIENT_TEXTURE_MAX_SIZE } from '../../../godot/scene/gradientTexture.js';
import { v } from '../../../linter/validators/index.js';

validatorRegistry.registerAll('GradientTexture1D', {
  gradient: v.resourceReference('gradient'),
  width: v.int('width', { min: 1, max: GRADIENT_TEXTURE_MAX_SIZE, enforced: 'gradient_texture.cpp:144' }),
  use_hdr: v.boolean('use_hdr'),
});
