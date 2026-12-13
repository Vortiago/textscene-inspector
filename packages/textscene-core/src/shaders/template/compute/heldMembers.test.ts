import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { withHeldMembers } from './heldMembers.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

const HELD = new Map([['params.held', false]]);

/** The printed `main` of a stage with the push constant `params.held`, after the fold. */
function heldMain(main: string): string {
  const text = [
    'layout(local_size_x = 1, local_size_y = 1, local_size_z = 1) in;',
    'layout(push_constant, std430) uniform Params {\n\tbool held;\n\tbool other;\n} params;',
    'layout(set = 0, binding = 0, std430) restrict buffer Counter {\n\tuint count;\n} counter;',
    `void main() {\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  const stage = parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
  return printTemplateStage(withHeldMembers(stage, HELD)).split('void main()')[1]!.replace(/\s+/g, ' ');
}

describe('withHeldMembers', () => {
  it('drops the branch a held member rules out', () => {
    const main = heldMain('if (params.held && params.other) {\ncounter.count = 1u;\n}');
    expect(main).not.toContain('counter.count');
  });

  it('keeps a left operand that has an effect, which GLSL always runs (edge case)', () => {
    const main = heldMain('if (atomicAdd(counter.count, 1u) > 0u && params.held) {\ncounter.count = 2u;\n}');
    expect(main).toContain('atomicAdd(counter.count, 1u)');
  });

  it('keeps a nested write before a false held operand even when there is no call', () => {
    const main = heldMain('if ((counter.count++ + 1u) > 0u && params.held) { counter.count = 2u; }');
    expect(main).toContain('counter.count++');
  });

  it('drops a read without a write before a false held operand', () => {
    const main = heldMain('if (counter.count > 0u && params.held) { counter.count = 2u; }');
    expect(main).not.toContain('counter.count');
  });
});
