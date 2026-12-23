import { describe, expect, it } from 'vitest';
import {
  droppedByHelper,
  droppedByIndexGuard,
  droppedByPopup,
  droppedWriteMessages,
  droppedWriteReport,
  droppedWriteRule,
  type DroppingFamily,
} from './droppedWrites.js';
import { SKIN_BINDS } from '../godot/classdb/handRolledFamilies.js';
import { ITEM_LIST_ITEMS, OPTION_BUTTON_ITEMS } from '../godot/classdb/propertyListFamilies.js';
import { mapPropertyWrites } from '../parser/overridePropertyWrites.js';
import { pastCountArm } from './ruleArms.js';

const BINDS: DroppingFamily<typeof SKIN_BINDS> = {
  family: SKIN_BINDS,
  noun: 'bind',
  refusal: 'The setter refuses the index (x.cpp:1)',
};
const LOST = 'The setter refuses the index (x.cpp:1), so these bind/<i>/… values are dropped on load.';

/** The properties of a section that writes each pair in this order, a repeated key included. */
function written(...writes: readonly (readonly [key: string, value: string])[]): Record<string, string> {
  const numbered = Object.fromEntries(writes.map(([, value], at) => [String(at), value]));
  return mapPropertyWrites(numbered, (at, value) => ({ key: writes[Number(at)]![0], value }));
}

describe('droppedWriteMessages', () => {
  const messages = (properties: Record<string, string>) =>
    droppedWriteMessages(BINDS, properties, { key: 'bind_count', after: (count) => Number(count) });

  it('names each index past the length', () => {
    expect(messages({ bind_count: '1', 'bind/1/bone': '0', 'bind/+2/bone': '0' })).toEqual([
      `Skin bind index(es) 1, +2 fall outside the length 1 that bind_count sets. ${LOST}`,
    ]);
  });

  it('names an in-range index above the length key', () => {
    expect(messages({ 'bind/0/bone': '0', bind_count: '1', 'bind/0/name': '&"a"' })).toEqual([
      `Skin bind index(es) 0 stand above bind_count in the file, where the array is too short. ${LOST}`,
    ]);
  });

  it('reports an index past the length once, wherever its key stands', () => {
    expect(messages({ 'bind/5/bone': '0', bind_count: '1' })).toEqual([
      expect.stringContaining('index(es) 5 fall outside the length 1'),
    ]);
  });

  it('is empty when the array holds each write', () => {
    expect(messages({ resource_name: '"a"', bind_count: '1', 'bind/0/bone': '0' })).toEqual([]);
  });

  it('is empty where a later write of the key lands', () => {
    const properties = written(['bind/0/name', '&"a"'], ['bind_count', '1'], ['bind/0/name', '&"b"']);
    expect(messages(properties)).toEqual([]);
  });

  it('names a write that only a later length makes room for', () => {
    const properties = written(['bind_count', '1'], ['bind/2/name', '&"c"'], ['bind_count', '3']);
    expect(messages(properties)).toEqual([expect.stringContaining('index(es) 2 stand above bind_count')]);
  });

  it('names a write that a lower length cuts before a higher one', () => {
    const cut = [
      ['bind_count', '3'],
      ['bind/2/name', '&"c"'],
      ['bind_count', '1'],
    ] as const;
    expect(messages(written(...cut, ['bind_count', '3']))).toEqual([
      'Skin bind index(es) 2 stand above a lower bind_count. That line cuts the end of the array, ' +
        'so these bind/<i>/… values are dropped on load.',
    ]);
  });

  it('names the lower length as the reason where it is the last one', () => {
    const properties = written(['bind_count', '3'], ['bind/2/name', '&"c"'], ['bind_count', '1']);
    expect(messages(properties)).toEqual([expect.stringContaining('index(es) 2 stand above a lower')]);
  });

  describe('a length that no rule can read', () => {
    const readable = (count: string) => (count === '1' ? 1 : null);
    const messagesOf = (...writes: (readonly [key: string, value: string])[]) =>
      droppedWriteMessages(BINDS, written(...writes), { key: 'bind_count', after: readable });

    it('takes each write below it', () => {
      expect(messagesOf(['bind_count', '"six"'], ['bind/4/name', '&"c"'])).toEqual([]);
    });

    it('holds until the next length', () => {
      expect(messagesOf(['bind_count', '"six"'], ['bind_count', '1'], ['bind/4/name', '&"c"'])).toEqual([
        expect.stringContaining('index(es) 4 fall outside the length 1'),
      ]);
    });

    it('is no reason to say that the next length cuts a write', () => {
      expect(messagesOf(['bind_count', '"six"'], ['bind/4/name', '&"c"'], ['bind_count', '1'])).toEqual([
        expect.stringContaining('index(es) 4 fall outside the length 1'),
      ]);
    });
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

  it('keeps the length over a later negative count, as the setter does', () => {
    const properties = written(['bind_count', '1'], ['bind/0/bone', '0'], ['bind_count', '-1']);
    expect(rule.check(properties)).toEqual([]);
  });

  it('reports nothing for a count its validator refuses', () => {
    expect(rule.check({ bind_count: '"six"', 'bind/0/bone': '0' })).toEqual([]);
  });
});

describe('droppedWriteReport', () => {
  const arm = pastCountArm(ITEM_LIST_ITEMS, 'test-index-out-of-range');
  const items = droppedByHelper(ITEM_LIST_ITEMS, 'item');
  const report = (rawProperties: Record<string, string>) =>
    droppedWriteReport({ name: 'List', type: 'ItemList', children: [], rawProperties }, items, arm);

  it('reports through the arm, on the node', () => {
    expect(report({ 'item_0/text': '"a"' })).toEqual([
      {
        severity: 'error',
        message:
          'ItemList item index(es) 0 fall outside the length 0 that item_count sets. ' +
          'PropertyListHelper::_get_property returns null for an index at or past the array length ' +
          '(property_list_helper.cpp:58), so these item_<i>/… values are dropped on load.',
        nodeName: 'List',
        nodeType: 'ItemList',
        ruleName: 'test-index-out-of-range',
      },
    ]);
  });

  it('reports a write past the count and a write above it apart', () => {
    const found = report({ 'item_0/text': '"a"', item_count: '1', 'item_1/text': '"b"' });
    expect(found.map(({ message }) => message)).toEqual([
      expect.stringContaining('index(es) 1 fall outside the length 1'),
      expect.stringContaining('index(es) 0 stand above item_count in the file'),
    ]);
  });

  it('names each spelling once, whatever its leaves', () => {
    const [found] = report({
      item_count: '2',
      'item_2/text': '"a"',
      'item_2/icon': 'null',
      'item_+3/icon': 'null',
    });
    expect(found?.message).toContain('index(es) 2, +3 fall');
  });

  // property_list_helper.cpp:57
  it('measures the index Godot stores, not the number the text spells', () => {
    expect(report({ item_count: '1', 'item_4294967296/text': '"a"' })).toEqual([]);
  });

  it('leaves a negative index to the dispatcher that already reports it', () => {
    expect(report({ item_count: '0', 'item_-4/text': '"a"' })).toEqual([]);
  });

  it('says nothing for a count its own validator reports', () => {
    expect(report({ item_count: 'inf', 'item_3/text': '"a"' })).toEqual([]);
  });
});

describe('droppedByPopup', () => {
  const items = droppedByPopup(OPTION_BUTTON_ITEMS, 'its popup (option_button.cpp:168)');

  it('names the popup a forwarded write reaches', () => {
    expect(items.refusal).toBe(
      'OptionButton forwards the write to its popup (option_button.cpp:168), whose ' +
        'PropertyListHelper::_get_property returns null for an index at or past the array length ' +
        '(property_list_helper.cpp:58)'
    );
  });

  it('gives its reason to the message of a dropped write', () => {
    const properties = { item_count: '1', 'popup/item_1/text': '"a"' };
    expect(droppedWriteMessages(items, properties, { key: 'item_count', after: () => 1 })).toEqual([
      expect.stringContaining(items.refusal),
    ]);
  });

  it('gives no message for a write that the popup takes', () => {
    const properties = { item_count: '1', 'popup/item_0/text': '"a"' };
    expect(droppedWriteMessages(items, properties, { key: 'item_count', after: () => 1 })).toEqual([]);
  });
});

describe('droppedByIndexGuard', () => {
  const binds = droppedByIndexGuard(SKIN_BINDS, 'bind', 'binds');

  it('names the guard and the array it measures', () => {
    expect(binds).toEqual({
      family: SKIN_BINDS,
      noun: 'bind',
      refusal: `Skin::_set opens with ERR_FAIL_INDEX_V(which, binds.size(), false) (${SKIN_BINDS.outOfBounds.at})`,
    });
  });

  it('gives its reason to the message of a dropped write', () => {
    const properties = { bind_count: '1', 'bind/1/bone': '0' };
    expect(droppedWriteMessages(binds, properties, { key: 'bind_count', after: () => 1 })).toEqual([
      expect.stringContaining(binds.refusal),
    ]);
  });

  it('gives no message for a write that the array holds', () => {
    const properties = { bind_count: '1', 'bind/0/bone': '0' };
    expect(droppedWriteMessages(binds, properties, { key: 'bind_count', after: () => 1 })).toEqual([]);
  });
});
