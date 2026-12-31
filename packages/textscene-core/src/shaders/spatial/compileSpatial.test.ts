import { describe, expect, it } from 'vitest';
import { compileSpatial } from './compileSpatial.js';

describe('compileSpatial', () => {
  it('compiles an unshaded shader', () => {
    const compile = compileSpatial('shader_type spatial;\nrender_mode unshaded;\n', {});
    expect('spatial' in compile).toBe(true);
  });

  it('compiles an unshaded shader that writes an output only the light reads', () => {
    const code = 'shader_type spatial;\nrender_mode unshaded;\nvoid fragment() { EMISSION = vec3(1.0); }\n';
    expect('spatial' in compileSpatial(code, {})).toBe(true);
  });

  it.each(['NORMAL_MAP = vec3(0.5);', 'BENT_NORMAL_MAP = vec3(0.5);', 'ANISOTROPY = 1.0;'])(
    'compiles an unshaded shader whose %s runs the normal and tangent code after fragment()',
    (write) => {
      const code = `shader_type spatial;\nrender_mode unshaded;\nvoid fragment() { ${write} }\n`;
      expect('spatial' in compileSpatial(code, {})).toBe(true);
    }
  );

  it.each([
    ['decoded', 'forward_plus', true],
    ['decoded', 'mobile', true],
    ['as it is stored', 'gl_compatibility', false],
  ])('reads a source_color texture %s under %s', (_view, renderingMethod, decodesSrgb) => {
    const compile = compileSpatial(
      'shader_type spatial;\nuniform sampler2D paint : source_color;\nvoid fragment() { ALBEDO = texture(paint, UV).rgb; }\n',
      { renderingMethod }
    );
    expect('spatial' in compile && compile.samplers.paint?.decodesSrgb).toBe(decodesSrgb);
  });

  it("gives Godot's refusal of a lit text before its own", () => {
    const compile = compileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = missing; }\n', {});
    expect(compile).toMatchObject({ refusal: { owner: undefined } });
  });
});
