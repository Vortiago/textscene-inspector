import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL_SHADER } from '../../godot/rendering/materials/defaultMaterial';
import {
  COMPATIBILITY_OVERDRAW_SHADER,
  OVERDRAW_SHADER,
  SHADOW_SPLITS_SHADER,
} from '../../godot/rendering/materials/debugDrawMaterials';
import { replacementShaderOf } from './replacementShaders';

describe('replacementShaderOf', () => {
  it.each([
    ['lighting', DEFAULT_MATERIAL_SHADER],
    ['overdraw', OVERDRAW_SHADER],
    ['shadow-splits', SHADOW_SPLITS_SHADER],
  ] as const)('draws %s with its own shader in Forward+', (replacement, code) => {
    expect(replacementShaderOf(replacement).code).toBe(code);
  });

  it('draws a stronger Overdraw in Compatibility', () => {
    expect(replacementShaderOf('overdraw', 'gl_compatibility').code).toBe(COMPATIBILITY_OVERDRAW_SHADER);
  });

  it('names its debug mode in a fault', () => {
    expect(replacementShaderOf('shadow-splits').generatedFor).toBe('Directional Shadow Splits debug mode');
  });

  it('draws Mobile as Forward+ (edge case)', () => {
    expect(replacementShaderOf('overdraw', 'mobile')).toBe(replacementShaderOf('overdraw'));
  });
});
