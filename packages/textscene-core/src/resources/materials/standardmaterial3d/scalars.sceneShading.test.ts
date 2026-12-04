import { describe, expect, it } from 'vitest';
import { decodeStandardMaterial3D } from './decode';
import { standardMaterial3DScalars } from './scalars';

const NO_SPECULAR_OCCLUSION = { isVertexShadingForced: false, hasSpecularOcclusion: false };

describe('standardMaterial3DScalars in a project', () => {
  it('disables the specular occlusion of every material in a project that turns it off', () => {
    const scalars = standardMaterial3DScalars(decodeStandardMaterial3D({}), NO_SPECULAR_OCCLUSION);
    expect(scalars.disablesSpecularOcclusion).toBe(true);
  });

  it("keeps the material's own setting at Godot's default project settings", () => {
    expect(standardMaterial3DScalars(decodeStandardMaterial3D({})).disablesSpecularOcclusion).toBe(false);
  });
});
