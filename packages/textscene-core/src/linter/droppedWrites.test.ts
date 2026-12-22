import { describe, expect, it } from 'vitest';
import { droppedWriteMessages, droppedWriteRule, type DroppingFamily } from './droppedWrites.js';
import { SKIN_BINDS } from '../godot/classdb/handRolledFamilies.js';

const BINDS: DroppingFamily<typeof SKIN_BINDS> = {
  family: SKIN_BINDS,
  noun: 'bind',
  refusal: 'The setter refuses the index (x.cpp:1)',
};
const LOST = 'The setter refuses the index (x.cpp:1), so these bind/<i>/… values are dropped on load.';

describe('droppedWriteMessages', () => {
  const messages = (properties: Record<string, string>, length: number) =>
    droppedWriteMessages(BINDS, properties, { key: 'bind_count', length });

  it('names each index past the length', () => {
    expect(messages({ bind_count: '1', 'bind/1/bone': '0', 'bind/+2/bone': '0' }, 1)).toEqual([
      `Skin bind index(es) 1, +2 fall outside the length 1 that bind_count sets. ${LOST}`,
    ]);
  });

  it('names an in-range index above the length key', () => {
    expect(messages({ 'bind/0/bone': '0', bind_count: '1', 'bind/0/name': '&"a"' }, 1)).toEqual([
      `Skin bind index(es) 0 stand above bind_count in the file, where the array is empty. ${LOST}`,
    ]);
  });

  it('reports an index past the length once, wherever its key stands', () => {
    expect(messages({ 'bind/5/bone': '0', bind_count: '1' }, 1)).toEqual([
      expect.stringContaining('index(es) 5 fall outside the length 1'),
    ]);
  });

  it('is empty when the array holds each write', () => {
    expect(messages({ resource_name: '"a"', bind_count: '1', 'bind/0/bone': '0' }, 1)).toEqual([]);
  });
});

describe('droppedWriteRule', () => {
  const rule = droppedWriteRule(BINDS, 'test-index-out-of-range');

  it('checks the sections of the owner through one error arm, grounded where the engine refuses', () => {
    expect(rule.meta).toMatchObject({
      name: 'valid-skin',
      resourceType: 'Skin',
      emits: [
        {
          severity: 'error',
          ruleName: 'test-index-out-of-range',
          grounding: { kind: 'engine', at: SKIN_BINDS.outOfBounds.at },
        },
      ],
    });
  });

  it('reports on the count property, through its own arm', () => {
    expect(rule.check({ bind_count: '1', 'bind/1/bone': '0' })).toEqual([
      { arm: rule.meta.emits[0], property: 'bind_count', message: expect.stringContaining('index(es) 1') },
    ]);
  });

  it('reads a negative count as 0, the length its setter keeps', () => {
    expect(rule.check({ bind_count: '-1', 'bind/0/bone': '0' })).toHaveLength(1);
  });

  it('reports nothing for a count its validator refuses', () => {
    expect(rule.check({ bind_count: '"six"', 'bind/0/bone': '0' })).toEqual([]);
  });
});
