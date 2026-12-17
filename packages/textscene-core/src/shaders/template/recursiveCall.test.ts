import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from './parseTemplate.js';
import { preprocess } from './preprocess.js';
import { recursiveCall } from './recursiveCall.js';
import { variantLines } from './variant.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

function declarationsOf(text: string) {
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES))).declarations;
}

describe('recursiveCall', () => {
  const chain = () => declarationsOf('uint f(uint n) { return n; }\nuint g(uint n) { return f(n) + f(n); }');

  it('finds no call in functions that call down a chain', () => {
    expect(recursiveCall(chain())).toBeUndefined();
  });

  it('names the call that reaches the function it is in', () => {
    const [, g] = chain();
    const calling = recursiveCall([{ ...g!, name: 'f' } as typeof g & object]);
    expect(calling).toMatchObject({ function: 'f', position: { line: 2 } });
  });
});
