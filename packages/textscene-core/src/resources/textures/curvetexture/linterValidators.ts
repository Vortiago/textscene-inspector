/**
 * CurveTexture and CurveXYZTexture property validation (`scene/resources/curve_texture.cpp:44-46,189-192`).
 * Each `set_width` refuses a width outside 32 to 4096 (`:53`, `:196`), under the hint's floor of 1.
 */

// Registers Resource, so the inherited keys resolve when this module loads alone.
import '../../resource/linterValidators.js';
import { validatorRegistry } from '../../../linter/ValidatorRegistry.js';
import { v } from '../../../linter/validators/index.js';

const TEXTURE_MODE_NAMES: Readonly<Record<number, string>> = { 0: 'TEXTURE_MODE_RGB', 1: 'TEXTURE_MODE_RED' };

const width = (enforced: string) => v.int('width', { min: 32, max: 4096, enforced });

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
