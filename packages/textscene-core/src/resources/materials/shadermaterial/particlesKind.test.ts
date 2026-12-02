import { describe, expect, it } from 'vitest';
import { nodeReference } from '../../reading';
import { loadedValue, sceneTables } from '../../reading/reading.testkit';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { PARTICLES_SHADER_MATERIAL } from './particlesKind';

const sceneOf = (shaderType: string) =>
  [
    `[sub_resource type="Shader" id="code"]\ncode = "shader_type ${shaderType};\nuniform float speed;\n"`,
    '[sub_resource type="ShaderMaterial" id="m"]\nshader = SubResource("code")\nshader_parameter/speed = 2.0',
  ].join('\n\n');

describe('PARTICLES_SHADER_MATERIAL', () => {
  it("hands on a particles shader's text and the material's parameters", () => {
    expect(loadedValue(PARTICLES_SHADER_MATERIAL, 'SubResource("m")', sceneOf('particles'))).toEqual({
      code: 'shader_type particles;\nuniform float speed;\n',
      file: 'SubResource("code")',
      parameters: { speed: '2.0' },
      textures: {},
    });
  });

  it('declines a spatial shader, which steps no particle', () => {
    const read = staticSnapshot({}).read(
      nodeReference('SubResource("m")', sceneTables(sceneOf('spatial'))),
      PARTICLES_SHADER_MATERIAL
    );

    expect(read).toMatchObject({ status: 'unavailable', reason: 'undecodable' });
  });
});
