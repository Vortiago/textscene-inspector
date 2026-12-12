import { describe, expect, it } from 'vitest';
import type { FunctionNode } from '../../language/shaderTree.js';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { withConstantTextureIndices } from './textureArrayIndex.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** The `main` of a stage over two arrays of two textures, after the indices turn constant. */
function constantMain(main: string): string {
  const text = [
    'layout(local_size_x = 1, local_size_y = 1, local_size_z = 1) in;',
    'layout(set = 0, binding = 0) uniform texture2D a[2];',
    'layout(set = 0, binding = 1) uniform texture2D b[2];',
    'layout(set = 0, binding = 2) uniform sampler s;',
    'vec4 both(sampler2D x, sampler2D y) {\n\treturn texture(x, vec2(0.5)) + texture(y, vec2(0.5));\n}',
    `void main() {\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  const stage = parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
  const main_ = stage.declarations.find(
    (part): part is FunctionNode => part.kind === 'function' && part.name === 'main'
  )!;
  const declarations = stage.declarations.map((part) =>
    part === main_ ? withConstantTextureIndices(stage, main_) : part
  );
  return printTemplateStage({ ...stage, declarations }).split('void main()')[1]!;
}

describe('withConstantTextureIndices', () => {
  it('reads an array at a computed index as a choice among its constant elements', () => {
    const main = constantMain('int i = 1;\nvec4 c = texture(sampler2D(a[i], s), vec2(0.5));');
    expect(main).toContain('a[0]');
    expect(main).toContain('a[1]');
    expect(main).not.toContain('a[i]');
  });

  it('turns every computed index of one call constant, not only the first (edge case)', () => {
    const main = constantMain(
      'int i = 1;\nint j = 0;\nvec4 c = both(sampler2D(a[i], s), sampler2D(b[j], s));'
    );
    expect(main).not.toContain('a[i]');
    expect(main).not.toContain('b[j]');
  });
});
