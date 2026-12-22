import { describe, expect, it } from 'vitest';
import { BONE_TWIST_DISPERSER_3D_SETTINGS } from '../godot/classdb/skeletonModifierFamilies.js';
import { droppedNestedWriteReport, type NestedArray } from './droppedNestedWrites.js';
import { pastCountArm } from './ruleArms.js';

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

function messages(rawProperties: Record<string, string>): string[] {
  const node = { name: 'N', type: 'BoneTwistDisperser3D', children: [], rawProperties };
  return droppedNestedWriteReport(node, JOINTS, arm).map(({ message }) => message);
}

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

  it('says nothing where the validator refuses the outer count', () => {
    expect(messages({ setting_count: 'many', 'settings/0/joints/0/amount': '1' })).toEqual([]);
  });
});
