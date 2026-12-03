import '../../resource/linterValidators.js';
import { validatorRegistry } from '../../../linter/ValidatorRegistry.js';
import { v } from '../../../linter/validators/index.js';
import { CURVE_TEXTURE_WIDTH_RANGE } from './decode.js';

const TEXTURE_MODE_NAMES: Readonly<Record<number, string>> = { 0: 'TEXTURE_MODE_RGB', 1: 'TEXTURE_MODE_RED' };

// The setter refuses a width under 32, above the hint's floor of 1.
const width = (enforced: string) => v.int('width', { ...CURVE_TEXTURE_WIDTH_RANGE, enforced });

validatorRegistry.registerAll('CurveTexture', {
  width: width('curve_texture.cpp:53'),
  texture_mode: v.enumInt('texture_mode', TEXTURE_MODE_NAMES, { enforced: 'curve_texture.cpp:150' }),
  curve: v.resourceReference('curve'),
});

validatorRegistry.registerAll('CurveXYZTexture', {
  width: width('curve_texture.cpp:196'),
  curve_x: v.resourceReference('curve_x'),
  curve_y: v.resourceReference('curve_y'),
  curve_z: v.resourceReference('curve_z'),
});
