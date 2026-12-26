import { describe, expect, it } from 'vitest';
import { contextRestoreProblem } from './contextRestoreScenario.mjs';

describe('contextRestoreProblem', () => {
  it('accepts one draw to the canvas after a complete restoration', () => {
    expect(contextRestoreProblem({ lost: 1, restored: 1, drawsAfterRestore: 1 })).toBeNull();
  });

  it.each([0, -1])('rejects a retained picture with a draw count change of %i', (drawsAfterRestore) => {
    expect(contextRestoreProblem({ lost: 1, restored: 1, drawsAfterRestore })).toMatch(/no draw/i);
  });

  it.each([
    [0, 0],
    [2, 1],
  ])('refuses a new draw with %i contexts lost and %i restored', (lost, restored) => {
    expect(contextRestoreProblem({ lost, restored, drawsAfterRestore: 2 })).toMatch(/contexts/i);
  });
});
