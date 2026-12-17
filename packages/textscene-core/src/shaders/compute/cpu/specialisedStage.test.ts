import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { specialisedStage, type SpecialisableProgram } from './specialisedStage.js';

const STAGE = `#version 450
layout(local_size_x = 2, local_size_x_id = 0) in;
layout(constant_id = 1) const int N = 2;
shared uint items[N];
shared uint lanes[gl_WorkGroupSize.x];
void main() { }
`;

function programOf(text = STAGE): SpecialisableProgram {
  const { program, refusal } = compileComputeStage({ path: 'specialised.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

/** The size of the array declared as `name` in `stage`. */
function arraySizeOf(stage: SpecialisableProgram['stage'], name: string): number | undefined {
  for (const declaration of stage.declarations)
    if (declaration.kind === 'global')
      for (const declarator of declaration.declarators)
        if (declarator.name === name) return declarator.arraySize;
  throw new Error(`expected a global named ${name}`);
}

describe('specialisedStage', () => {
  it('gives the stage itself when the dispatch gives no value', () => {
    const program = programOf();
    expect(specialisedStage(program, new Map())).toBe(program.stage);
  });

  it('gives the stage itself when a value is the default', () => {
    const program = programOf();
    expect(specialisedStage(program, new Map([[1, 2]]))).toBe(program.stage);
  });

  it('gives the stage itself for a value of an id the program does not declare', () => {
    const program = programOf();
    expect(specialisedStage(program, new Map([[7, 5]]))).toBe(program.stage);
  });

  it('reads an array size at the value the dispatch gives its constant', () => {
    const program = programOf();
    expect(arraySizeOf(program.stage, 'items')).toBe(2);
    expect(arraySizeOf(specialisedStage(program, new Map([[1, 6]])), 'items')).toBe(6);
  });

  it('reads gl_WorkGroupSize in an array size at the size the dispatch gives its axis', () => {
    const program = programOf();
    expect(arraySizeOf(program.stage, 'lanes')).toBe(2);
    expect(arraySizeOf(specialisedStage(program, new Map([[0, 8]])), 'lanes')).toBe(8);
  });

  it('gives the stage itself when the program keeps no tokens to parse again', () => {
    const program: SpecialisableProgram = { ...programOf(), preprocessed: undefined };
    expect(specialisedStage(program, new Map([[1, 6]]))).toBe(program.stage);
  });
});
