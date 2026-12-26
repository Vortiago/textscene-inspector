import { describe, expect, it } from 'vitest';
import { countsForView, drawingBufferProblem } from './drawingBufferScenario.mjs';

const COPY = { draws: 12, drawsWhileOpen: 6, withDepth: 0, tests: 0, writes: 0 };

describe('countsForView', () => {
  it('attributes faults during loading to just the view that drew them', () => {
    const opening = { draws: 2, withDepth: 2, tests: 1, writes: 1 };
    const first = { ...opening, draws: 8 };
    expect(countsForView(undefined, opening, first)).toEqual({ ...first, drawsWhileOpen: 6 });

    const next = { ...first, draws: 20 };
    expect(countsForView(first, { ...first, draws: 14 }, next)).toEqual(COPY);
    const loading = { ...next, draws: 21, tests: 2 };
    expect(countsForView(next, loading, { ...loading, draws: 24 })).toEqual({
      draws: 4,
      drawsWhileOpen: 3,
      withDepth: 0,
      tests: 1,
      writes: 0,
    });
  });
});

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
