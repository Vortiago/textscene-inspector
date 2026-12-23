import { describe, expect, it } from 'vitest';
import { BONE_TWIST_DISPERSER_3D_SETTINGS } from '../godot/classdb/skeletonModifierFamilies.js';
import { overlayPropertyWrites } from '../parser/overridePropertyWrites.js';
import { droppedNestedWriteReport, type NestedArray } from './droppedNestedWrites.js';
import { groundedArm, pastCountArm } from './ruleArms.js';

const JOINTS: NestedArray = {
  family: BONE_TWIST_DISPERSER_3D_SETTINGS,
  segment: 'joints',
  countLeaf: 'joint_count',
  refusal: 'The setter refuses the index (x.cpp:1)',
  reachesTest: (leaf) => leaf === 'amount' || leaf === '',
};
const LOST =
  'The setter refuses the index (x.cpp:1), so these settings/<i>/joints/<j>/… values are dropped on load.';
const arm = pastCountArm(BONE_TWIST_DISPERSER_3D_SETTINGS, 'test-index-out-of-range');

function report(rawProperties: Record<string, string>, nested = JOINTS) {
  const node = { name: 'N', type: 'BoneTwistDisperser3D', children: [], rawProperties };
  return droppedNestedWriteReport(node, nested, arm);
}
const messages = (rawProperties: Record<string, string>, nested = JOINTS): string[] =>
  report(rawProperties, nested).map(({ message }) => message);

describe('droppedNestedWriteReport', () => {
  it('names each write past the count of its own element', () => {
    const properties = {
      setting_count: '2',
      'settings/0/joint_count': '3',
      'settings/1/joint_count': '1',
      'settings/0/joints/2/amount': '1',
      'settings/1/joints/2/amount': '1',
    };
    expect(messages(properties)).toEqual([
      `BoneTwistDisperser3D joint(s) 1/2 (setting/joint) stand past their own joint_count. ${LOST}`,
    ]);
  });

  it('names each write above the count of its own element', () => {
    const properties = {
      setting_count: '1',
      'settings/0/joints/0/amount': '1',
      'settings/0/joint_count': '1',
    };
    expect(messages(properties)).toEqual([
      `BoneTwistDisperser3D joint(s) 0/0 (setting/joint) stand above the joint_count that sizes their array. ${LOST}`,
    ]);
  });

  it('reads an absent count as 0, the length the array starts with', () => {
    expect(messages({ setting_count: '1', 'settings/0/joints/0/amount': '1' })).toHaveLength(1);
  });

  it('keeps the length where a later count is negative, which the setter refuses', () => {
    const properties = {
      setting_count: '1',
      'settings/0/joint_count': '3',
      'settings/0/joints/1/amount': '1',
      'settings/0/joint_count/x': '-1',
    };
    expect(messages(properties)).toEqual([]);
  });

  it('reads a key with no index as element 0, as to_int does', () => {
    expect(messages({ setting_count: '1', 'settings/0/joints': '1' })).toEqual([
      expect.stringContaining('joint(s) 0/ (stored as 0/0)'),
    ]);
  });

  it('leaves out a leaf that never reaches the index test', () => {
    expect(messages({ setting_count: '1', 'settings/0/joints/0/bone': '1' })).toEqual([]);
  });

  it('leaves an element the outer array lacks to the report on that array', () => {
    expect(messages({ setting_count: '1', 'settings/1/joints/0/amount': '1' })).toEqual([]);
    expect(messages({ 'settings/0/joints/0/amount': '1', setting_count: '1' })).toEqual([]);
  });

  it('takes a write whose key stands again below the count', () => {
    const early = { setting_count: '1', 'settings/0/joints/0/amount': '1' };
    const below = { 'settings/0/joint_count': '1', 'settings/0/joints/0/amount': '0.5' };
    expect(messages(overlayPropertyWrites(early, below))).toEqual([]);
  });

  it('names a write that only a second count makes room for', () => {
    const short = { setting_count: '1', 'settings/0/joint_count': '1', 'settings/0/joints/2/amount': '1' };
    expect(messages(overlayPropertyWrites(short, { 'settings/0/joint_count': '3' }))).toEqual([
      expect.stringContaining('joint(s) 0/2 (setting/joint) stand above the joint_count'),
    ]);
  });

  it('leaves a write in an element that a later outer count makes to the report on that array', () => {
    const early = { setting_count: '1', 'settings/1/joints/0/amount': '1' };
    expect(messages(overlayPropertyWrites(early, { setting_count: '2' }))).toEqual([]);
  });

  it('leaves a write in an element that a lower outer count cuts to the report on that array', () => {
    const cut = { setting_count: '2', 'settings/1/joints/0/amount': '1' };
    const grown = overlayPropertyWrites(overlayPropertyWrites(cut, { setting_count: '1' }), {
      setting_count: '2',
    });
    expect(messages(grown)).toEqual([]);
  });

  it('starts an element that a lower outer count cuts with an empty array again', () => {
    const sized = { setting_count: '2', 'settings/1/joint_count': '2' };
    const cut = overlayPropertyWrites(sized, { setting_count: '1' });
    const regrown = { setting_count: '2', 'settings/1/joints/0/amount': '1', 'settings/1/joint_count': '1' };
    expect(messages(overlayPropertyWrites(cut, regrown))).toEqual([
      expect.stringContaining('joint(s) 1/0 (setting/joint) stand above the joint_count'),
    ]);
  });

  it('leaves a write that only a cut count makes room for to the report on the outer array', () => {
    const sized = { setting_count: '2', 'settings/1/joint_count': '2' };
    const cut = overlayPropertyWrites(sized, { setting_count: '1' });
    const regrown = { setting_count: '2', 'settings/1/joints/0/amount': '1' };
    expect(messages(overlayPropertyWrites(cut, regrown))).toEqual([]);
  });

  it('names a write that a lower count cuts before a higher one', () => {
    const sized = { setting_count: '1', 'settings/0/joint_count': '3', 'settings/0/joints/2/amount': '1' };
    const cut = overlayPropertyWrites(sized, { 'settings/0/joint_count': '1' });
    expect(messages(overlayPropertyWrites(cut, { 'settings/0/joint_count': '3' }))).toEqual([
      'BoneTwistDisperser3D joint(s) 0/2 (setting/joint) stand above a lower joint_count. That line cuts ' +
        'the end of their array, so these settings/<i>/joints/<j>/… values are dropped on load.',
    ]);
  });

  it('names the lower count as the reason where it is the last one', () => {
    const sized = { setting_count: '1', 'settings/0/joint_count': '3', 'settings/0/joints/2/amount': '1' };
    expect(messages(overlayPropertyWrites(sized, { 'settings/0/joint_count': '1' }))).toEqual([
      expect.stringContaining('joint(s) 0/2 (setting/joint) stand above a lower joint_count'),
    ]);
  });

  it('names a write past the length where a negative count replaces one that Godot drops', () => {
    const early = { 'settings/0/joint_count': '3', setting_count: '1' };
    const below = { 'settings/0/joint_count': '-1', 'settings/0/joints/0/amount': '1' };
    expect(messages(overlayPropertyWrites(early, below))).toEqual([
      expect.stringContaining('joint(s) 0/0 (setting/joint) stand past'),
    ]);
  });

  it('keeps the elements over a later negative outer count, as the setter does', () => {
    const properties = { setting_count: '1', 'settings/0/joints/4/amount': '1' };
    expect(messages(overlayPropertyWrites(properties, { setting_count: '-1' }))).toHaveLength(1);
  });

  it('says nothing of an array whose count no rule can read', () => {
    const properties = {
      setting_count: '1',
      'settings/0/joint_count': '"2"',
      'settings/0/joints/1/amount': '1',
    };
    expect(messages(properties)).toEqual([]);
  });

  it('judges an array again from a count that a rule can read', () => {
    const unread = { setting_count: '1', 'settings/0/joint_count': '"2"', 'settings/0/joints/0/amount': '1' };
    const read = { 'settings/0/joint_count': '1', 'settings/0/joints/4/amount': '1' };
    expect(messages(overlayPropertyWrites(unread, read))).toEqual([
      expect.stringContaining('joint(s) 0/4 (setting/joint) stand past'),
    ]);
  });

  it('does not say that a count cuts a write below one that no rule can read', () => {
    const unread = { setting_count: '1', 'settings/0/joint_count': '"2"', 'settings/0/joints/4/amount': '1' };
    expect(messages(overlayPropertyWrites(unread, { 'settings/0/joint_count': '1' }))).toEqual([
      expect.stringContaining('joint(s) 0/4 (setting/joint) stand past'),
    ]);
  });

  it('takes the writes of its caller in place of those of the node', () => {
    const node = { name: 'N', type: 'BoneTwistDisperser3D', children: [], rawProperties: {} };
    const write = { key: 'k', value: '1', elementText: '0', path: 'joints/0/amount', lands: true };
    expect(droppedNestedWriteReport(node, JOINTS, arm, new Map([[0, [write]]]))).toHaveLength(1);
    expect(droppedNestedWriteReport(node, JOINTS, arm, new Map([[0, [{ ...write, lands: false }]]]))).toEqual(
      []
    );
  });

  it('says nothing where the validator refuses the outer count', () => {
    expect(messages({ setting_count: 'many', 'settings/0/joints/0/amount': '1' })).toEqual([]);
  });
});

describe('droppedNestedWriteReport on an array that a sibling empties', () => {
  const EMPTIED: NestedArray = {
    ...JOINTS,
    emptying: {
      slotOf: (path) => (path === 'root' || path === 'end' ? path : null),
      initial: -1,
      line: 'a root line',
      effect: 'The root setter empties the array (x.cpp:2)',
      arm: groundedArm('test-emptied', { kind: 'configuration-warning' }),
    },
  };
  const SIZED = { setting_count: '2', 'settings/0/joint_count': '3' };
  const JOINT = { 'settings/0/joints/1/amount': '1' };
  const ROOT = { 'settings/0/root': '0' };

  it('names each write that a line below it empties, under the arm of the emptying', () => {
    const [found, ...others] = report({ ...SIZED, ...JOINT, ...ROOT }, EMPTIED);
    expect(others).toEqual([]);
    expect(found?.ruleName).toBe('test-emptied');
    expect(found?.message).toBe(
      'BoneTwistDisperser3D joint(s) 0/1 (setting/joint) stand in an array that a root line below joint_count empties. ' +
        'The root setter empties the array (x.cpp:2), so these settings/<i>/joints/<j>/… values are dropped on load.'
    );
  });

  it('names a write between the line that empties the array and the end', () => {
    expect(messages({ ...SIZED, ...ROOT, ...JOINT }, EMPTIED)).toHaveLength(1);
  });

  it('takes a write below a count that sizes the array again', () => {
    expect(messages({ ...SIZED, ...ROOT, 'settings/0/joint_count/x': '3', ...JOINT }, EMPTIED)).toEqual([]);
  });

  it('takes a write below a count that stands below each such line', () => {
    expect(
      messages({ setting_count: '1', ...ROOT, 'settings/0/joint_count': '3', ...JOINT }, EMPTIED)
    ).toEqual([]);
  });

  it.each(['-1', '-1.0', '4294967295'])('takes a line that sets the held value again, as %s', (value) => {
    expect(messages({ ...SIZED, ...JOINT, 'settings/0/root': value }, EMPTIED)).toEqual([]);
  });

  it('sets no value from a line above the count of the elements', () => {
    const properties = { ...ROOT, ...SIZED, ...JOINT, 'settings/00/root': '0' };
    expect(messages(properties, EMPTIED)).toEqual([expect.stringContaining('a root line below joint_count')]);
  });

  it('blames the count for a write that a later count makes room for', () => {
    const grown = {
      setting_count: '1',
      'settings/0/joint_count': '1',
      ...JOINT,
      'settings/0/joint_count/x': '3',
    };
    expect(messages({ ...grown, ...ROOT }, EMPTIED)).toEqual([
      expect.stringContaining('above the joint_count that sizes their array'),
    ]);
  });

  // Godot 4.6.3 gives setting 1 a root of -1 again, and keeps the one joint.
  it('starts an element that a lower outer count cuts with the initial value again', () => {
    const rooted = { setting_count: '2', 'settings/1/root': '5' };
    const below = {
      'settings/1/joint_count': '1',
      'settings/1/joints/0/amount': '1',
      'settings/1/root': '-1',
    };
    const cut = overlayPropertyWrites(rooted, { setting_count: '1' });
    expect(messages(overlayPropertyWrites(cut, { setting_count: '2', ...below }), EMPTIED)).toEqual([]);
  });

  it('empties only the array of its own element', () => {
    expect(messages({ ...SIZED, ...JOINT, 'settings/1/root': '0' }, EMPTIED)).toEqual([]);
  });

  it('gives a write past the count, or above it, one report', () => {
    const past = { ...SIZED, 'settings/0/joints/3/amount': '1', ...ROOT };
    expect(messages(past, EMPTIED)).toEqual([expect.stringContaining('past their own joint_count')]);
    const early = { setting_count: '1', ...JOINT, 'settings/0/joint_count': '3', ...ROOT };
    expect(messages(early, EMPTIED)).toEqual([expect.stringContaining('above the joint_count')]);
  });
});
