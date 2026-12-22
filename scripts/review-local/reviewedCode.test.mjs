import { describe, expect, it } from 'vitest';
import { reviewedCode } from './reviewedCode.mjs';

/** A git that answers `diff` with `numstat` and names the tree it is asked for. */
const gitWith =
  (numstat) =>
  (command, ...args) =>
    command === 'rev-parse' ? `hash of ${args.join(' ')}` : numstat;

describe('reviewedCode', () => {
  it('names the code by its tree, which a new commit message leaves alone', () => {
    expect(reviewedCode('b1', 'c1', gitWith('')).code).toEqual({
      tree: 'hash of c1^{tree}',
      base: 'b1',
      commit: 'c1',
    });
  });

  it('leaves out a binary file, which no review reads', () => {
    const { files } = reviewedCode('b1', 'c1', gitWith('3\t1\tsrc/a.ts\n-\t-\tdocs/image.png'));
    expect(files.map(({ path }) => path)).toEqual(['src/a.ts']);
  });

  it('leaves out a file that REVIEW.md tells a review to skip', () => {
    const { files } = reviewedCode('b1', 'c1', gitWith('900\t100\tpnpm-lock.yaml\n3\t1\tsrc/a.ts'));
    expect(files.map(({ path }) => path)).toEqual(['src/a.ts']);
  });

  it('has no file for a change with no lines', () => {
    expect(reviewedCode('b1', 'c1', gitWith('')).files).toEqual([]);
  });

  it('throws on a commit this clone does not hold', () => {
    expect(() => reviewedCode('0'.repeat(40), 'HEAD')).toThrow();
  });
});
