import { describe, expect, it } from 'vitest';
import { standardMaterialBags } from './materialBag';
import { parseStandardMaterial3DScalars } from './scalars.testkit';

const NO_SPECULAR_OCCLUSION = { isVertexShadingForced: false, hasSpecularOcclusion: false };
const OCCLUSION_DISABLED = 'godot_specular_occlusion_disabled';

describe('standardMaterialBags in a project without specular occlusion', () => {
  it('disables the specular occlusion of a material', () => {
    const { unfaded } = standardMaterialBags(parseStandardMaterial3DScalars({}), {}, NO_SPECULAR_OCCLUSION);
    expect(unfaded.injection?.cacheKey).toContain(OCCLUSION_DISABLED);
  });

  it('disables the specular occlusion of a surface with no material', () => {
    const { unfaded } = standardMaterialBags(null, {}, NO_SPECULAR_OCCLUSION);
    expect(unfaded.injection?.cacheKey).toContain(OCCLUSION_DISABLED);
  });

  it('defines it once for a material that disables it too', () => {
    const scalars = parseStandardMaterial3DScalars({ disable_specular_occlusion: 'true' });
    const key = standardMaterialBags(scalars, {}, NO_SPECULAR_OCCLUSION).unfaded.injection?.cacheKey ?? '';
    expect(key.split(OCCLUSION_DISABLED)).toHaveLength(2);
  });

  it('keeps the occlusion at Godot default project settings', () => {
    expect(standardMaterialBags(null).unfaded.injection?.cacheKey ?? '').not.toContain(OCCLUSION_DISABLED);
  });
});
