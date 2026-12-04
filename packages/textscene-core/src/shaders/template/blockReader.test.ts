import { uvec4 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import type { ArrayValue } from '../language/emitValue.js';
import { blockValue, type BlockMember } from './blockReader.js';
import type { Element } from '../uniforms/uniformBlock.js';

/** The block value of `members` in std140, with the slot index of each read the stage makes. */
function read(members: readonly BlockMember[]) {
  const slots: Element[] = [];
  const value = blockValue(
    members,
    'std140',
    () => undefined,
    (index) => {
      slots.push(index);
      return uvec4(0, 0, 0, 0);
    }
  );
  return { value, slots };
}

const member = (name: string, type: string): BlockMember => ({ name, type });

describe('blockValue', () => {
  it('reads a vec2 and the float after it from the first slot', () => {
    const { value, slots } = read([member('a', 'vec2'), member('b', 'float')]);
    value.members.get('a');
    value.members.get('b');
    expect(slots).toEqual([0, 0]);
  });

  it('reads the member past the first 16 bytes from the next slot', () => {
    const { slots } = read([member('a', 'vec4'), member('b', 'float')]);
    expect(slots).toEqual([0, 1]);
  });

  it('gives an array that ends a buffer block no count', () => {
    const runtime = { ...member('rows', 'vec4'), isRuntimeSized: true };
    const { value } = read([runtime]);
    expect((value.members.get('rows') as ArrayValue).count).toBe(Number.POSITIVE_INFINITY);
  });

  it('refuses a member of no value type', () => {
    expect(() => read([member('t', 'sampler2D')])).toThrow(/got sampler2D/);
  });
});
