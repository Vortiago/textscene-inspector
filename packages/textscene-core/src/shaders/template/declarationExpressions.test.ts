import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compute/compileCompute.js';
import { declarationExpressions } from './declarationExpressions.js';

function declarationsOf(body: string) {
  const text = `#version 450\nlayout(local_size_x = 1) in;\n${body}`;
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program.stage.declarations;
}

const namesIn = (body: string) =>
  declarationsOf(body).flatMap((declaration) =>
    [...declarationExpressions(declaration)].flatMap((part) => (part.kind === 'variable' ? [part.name] : []))
  );

describe('declarationExpressions', () => {
  it("walks a function's body", () => {
    expect(namesIn('uint a = 1u;\nvoid main() { a = a + 1u; }\n')).toEqual(expect.arrayContaining(['a']));
  });

  it("walks a global's initialiser", () => {
    expect(namesIn('uint a = 1u;\nuint b = a * 2u;\nvoid main() {}\n')).toEqual(['a']);
  });
});
