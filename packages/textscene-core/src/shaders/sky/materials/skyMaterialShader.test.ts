import { describe, expect, it } from 'vitest';
import { isSkyMaterialShader, skyMaterialShader } from './skyMaterialShader.js';

const NO_PROPERTIES = { properties: {}, textures: new Set<string>() };

describe('isSkyMaterialShader', () => {
  it("knows a text Godot's sky material wrote", () => {
    const { code } = skyMaterialShader('PhysicalSkyMaterial', NO_PROPERTIES)!;

    expect(isSkyMaterialShader(code)).toBe(true);
  });

  it("does not know a scene's own sky shader", () => {
    expect(isSkyMaterialShader('shader_type sky;\nvoid sky() { COLOR = vec3(1.0); }')).toBe(false);
  });
});
