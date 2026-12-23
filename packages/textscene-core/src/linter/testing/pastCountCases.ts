import { expect, it } from 'vitest';
import type { IndexedFamily } from '../../godot/classdb/indexedFamily.js';
import { lint, node, scene } from './testkit';
import { errorsOf } from './tierLists.js';

/** The four cases of a past-count rule, on a `type` node writing `leaf` under `family`'s prefix. */
export function pastCountCases(type: string, family: IndexedFamily, ruleName: string, leaf: string): void {
  const countKey = family.countKey.key!;
  const key = (index: string) => `${family.prefix}${index}/${leaf}`;
  const lintWith = (properties: Record<string, string | number>) => lint(scene(node(type, properties)));
  const reported = (properties: Record<string, string | number>) =>
    lintWith(properties).filter((diagnostic) => diagnostic.ruleName === ruleName);

  it('reports an index equal to the count as an error', () => {
    const [diagnostic, ...rest] = reported({ [countKey]: 1, [key('1')]: '0' });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic?.message).toContain(`index(es) 1 fall outside the length 1 that ${countKey} sets.`);
  });

  it('reports nothing for an index below the count', () => {
    expect(reported({ [countKey]: 2, [key('1')]: '0' })).toEqual([]);
  });

  it('treats every index as past an absent count', () => {
    expect(reported({ [key('0')]: '0' })).toHaveLength(1);
  });

  it('leaves a negative index to the family validator', () => {
    const errors = errorsOf(lintWith({ [countKey]: 1, [key('-1')]: '0' }));
    expect(errors.map((error) => error.ruleName)).toEqual([expect.not.stringMatching(ruleName)]);
  });
}
