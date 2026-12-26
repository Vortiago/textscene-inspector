import { describe, expect, it } from 'vitest';
import { drawingBufferProblem } from './drawingBufferScenario.mjs';

const COPY = { draws: 12, drawsWhileOpen: 6, withDepth: 0, tests: 0, writes: 0 };

describe('drawingBufferProblem', () => {
  it('accepts a colour copy', () => {
    expect(drawingBufferProblem(COPY)).toBeNull();
  });

  it('requires a draw on the requested thread after this view opened', () => {
    expect(drawingBufferProblem({ ...COPY, drawsWhileOpen: 0 })).toMatch(/no draw/i);
  });

  it('rejects a count that went backwards as a worker left', () => {
    expect(drawingBufferProblem({ ...COPY, drawsWhileOpen: -1 })).toMatch(/no draw/i);
  });

  it('rejects a context that kept its depth attachment', () => {
    expect(drawingBufferProblem({ ...COPY, withDepth: 1 })).toMatch(/depth attachment/i);
  });

  it.each(['tests', 'writes'])('catches depth %s even on a single draw', (field) => {
    expect(drawingBufferProblem({ ...COPY, [field]: 1 })).toMatch(/3D content draws into a target/i);
  });
});
