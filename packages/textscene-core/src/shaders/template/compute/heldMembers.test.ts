import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { withHeldMembers } from './heldMembers.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

const HELD = new Map([['params.held', false]]);

/** The printed `main` of a stage with the push constant `params.held`, after the fold. */
function heldMain(main: string, held: ReadonlyMap<string, number | boolean> = HELD): string {
  const text = [
    'layout(local_size_x = 1, local_size_y = 1, local_size_z = 1) in;',
    'struct Local { \n\tuint flags;\n};',
    'layout(push_constant, std430) uniform Params {\n\tbool held;\n\tbool other;\n\tuint flags;\n\tint mode;\n} params;',
    'layout(set = 0, binding = 0, std430) restrict buffer Counter {\n\tuint count;\n} counter;',
    `void main() {\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  const stage = parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
  return printTemplateStage(withHeldMembers(stage, held)).split('void main()')[1]!.replace(/\s+/g, ' ');
}

describe('withHeldMembers', () => {
  it.each([
    [0, false],
    [16, false],
    [32, true],
    [0xffffffff, true],
  ] as const)('folds a literal bit mask on unsigned flags %i', (flags, taken) => {
    const main = heldMain(
      'if (bool(params.flags & (1u << 5))) { counter.count = 1u; }',
      new Map([['params.flags', flags]])
    );
    expect(main).not.toContain('if (');
    expect(main.includes('counter.count')).toBe(taken);
  });

  it('keeps a live mask and a side effect even if the other input is zero', () => {
    const main = heldMain(
      'if (bool(params.flags & atomicAdd(counter.count, 1u))) { counter.count = 2u; }',
      new Map([['params.flags', 0]])
    );
    expect(main).toContain('atomicAdd(');
    expect(main).toContain('counter.count = 2u');
  });

  it('keeps local reads with the same member name as a fixed input', () => {
    const main = heldMain(
      'Local params; params.flags = counter.count; if (bool(params.flags & 1u)) { counter.count = 2u; }',
      new Map([['params.flags', 0]])
    );
    expect(main).toContain('params.flags');
    expect(main).toContain('counter.count = 2u');
  });

  it('uses signed integer bits and refuses a preset that cannot fit', () => {
    const code = 'if (bool(params.mode & 2)) { counter.count = 1u; }';
    expect(heldMain(code, new Map([['params.mode', -2]]))).not.toContain('params.mode');
    expect(() => heldMain(code, new Map([['params.mode', 0x80000000]]))).toThrow('params.mode');
    expect(() => heldMain(code, new Map([['params.mode', true]]))).toThrow('params.mode');
  });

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
