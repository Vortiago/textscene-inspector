import { describe, expect, it } from 'vitest';
import { memberIndexOf } from './memberIndex.js';

/** Members that count each read of one of them. */
function countedMembers(count: number) {
  const reads = { count: 0 };
  const members = Array.from({ length: count }, (_, index) => ({
    get name() {
      reads.count++;
      return `m${index}`;
    },
  }));
  return { members, reads };
}

describe('the index of a struct member', () => {
  it('finds the member by its name', () => {
    expect(memberIndexOf([{ name: 'a' }, { name: 'b' }], 'b')).toBe(1);
  });

  it('reads each member once however many lookups the stage makes', () => {
    const { members, reads } = countedMembers(1000);
    for (let lookup = 0; lookup < 1000; lookup++) memberIndexOf(members, 'm999');
    expect(reads.count).toBe(1000);
  });
});
