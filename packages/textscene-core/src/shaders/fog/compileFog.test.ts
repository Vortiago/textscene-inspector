import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit';
import { compileFog } from './compileFog';
import { disposeFog, type TranspiledFog } from './transpileFog';
import { DEFAULT_FOG_SHADER } from '../../godot/rendering/environment/defaultFogShader';

const compiled = (code: string) => compileFog(code, { file: 'res://f.gdshader' });

function fogOf(code: string): TranspiledFog {
  const compile = compiled(code);
  if (!('fog' in compile)) throw new Error(`expected a density pass, got ${JSON.stringify(compile)}`);
  return compile.fog;
}

describe('compileFog', () => {
  it("runs each dispatch in Godot's groups of 4 by 4 by 4 (volumetric_fog.glsl:13)", () => {
    const fog = fogOf(DEFAULT_FOG_SHADER);
    expect(fog.groupSize).toEqual([4, 4, 4]);
    disposeFog(fog);
  });

  it('redraws each frame for a shader that reads TIME, and not for one that does not', () => {
    const timed = fogOf('shader_type fog;\nvoid fog() { DENSITY = sin(TIME); }');
    const still = fogOf(DEFAULT_FOG_SHADER);
    expect([timed.usesTime, still.usesTime]).toEqual([true, false]);
    disposeFog(timed);
    disposeFog(still);
  });

  it("places its quads from the geometry, which holds a volume's tiles alone", () => {
    const fog = fogOf(DEFAULT_FOG_SHADER);
    expect(generatedMaterialProgram(fog.draw.mesh.material).vertex).toMatch(/\bin vec3 position;/);
    disposeFog(fog);
  });

  it('names the sampler of each texture parameter', () => {
    const compile = compiled(
      'shader_type fog;\nuniform sampler3D wisps;\nvoid fog() { DENSITY = texture(wisps, UVW).r; }'
    );
    if (!('fog' in compile)) throw new Error(`expected a density pass, got ${JSON.stringify(compile)}`);
    expect(Object.keys(compile.samplers)).toEqual(['wisps']);
    disposeFog(compile.fog);
  });

  it('refuses a shader of another type as Godot does', () => {
    expect(compiled('shader_type spatial;\nvoid fragment() {}')).toHaveProperty('refusal');
  });
});
