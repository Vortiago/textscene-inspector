import { describe, expect, it } from 'vitest';
import { isSharedGlobal, sharedNamesOf } from './sharedArrays.js';
import { computeStageOf } from './computeStage.testkit.js';

describe('sharedNamesOf', () => {
  it('names each variable of every shared declaration', () => {
    const stage = computeStageOf('shared float a[4], b[2];\nshared vec4 c[8];\nvoid main() {}');
    expect([...sharedNamesOf(stage)]).toEqual(['a', 'b', 'c']);
  });

  it('names no private global', () => {
    const stage = computeStageOf('float scratch[4];\nvoid main() {}');
    expect(sharedNamesOf(stage).size).toBe(0);
  });

  it('names a shared scalar as well as a shared array', () => {
    const stage = computeStageOf('shared uint count;\nvoid main() {}');
    expect([...sharedNamesOf(stage)]).toEqual(['count']);
  });
});

describe('isSharedGlobal', () => {
  it('holds for a shared global and not for a function', () => {
    const stage = computeStageOf('shared float a[4];\nvoid main() {}');
    expect(stage.declarations.map(isSharedGlobal)).toEqual([true, false]);
  });

  it('does not hold for a private global', () => {
    const stage = computeStageOf('float scratch[4];\nvoid main() {}');
    expect(isSharedGlobal(stage.declarations[0]!)).toBe(false);
  });
});
