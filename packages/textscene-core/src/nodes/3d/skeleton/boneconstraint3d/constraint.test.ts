import { describe, expect, it, vi } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { makeNode } from '../../../../parser/testing/parserKit';
import { BonePoses, newBone } from '../../skeleton3d/skeletonPose';
import { constraintReader, referenceTransform } from './constraint';
import { newConstraintSetting } from './settings';
import type { BoneConstraintSetting } from './types';
import './index';

function translated(x: number) {
  return { ...identityTransform3D(), origin: { x, y: 0, z: 0 } };
}

function rig() {
  return new BonePoses(
    [
      { ...newBone('root'), position: translated(3).origin, rest: translated(1) },
      { ...newBone('child'), parent: 0 },
    ],
    false
  );
}

function modifier(settings: Partial<BoneConstraintSetting>[], active = true) {
  return makeNode('Constraint', 'BoneConstraint3D', {
    properties: {
      name: 'Constraint',
      active,
      influence: 0.5,
      settings: settings.map((setting) => ({
        ...newConstraintSetting(),
        applyBone: 1,
        referenceBone: 0,
        ...setting,
      })),
    },
  });
}

const target = translated(12);
const world = {
  skeletonGlobal: translated(5),
  nodeGlobal: (path: string) => (path === '../Target' ? target : null),
};

describe('constraintReader', () => {
  it('resolves names ahead of indices for both bones', () => {
    const apply = vi.fn();
    const node = modifier([{ applyBoneName: 'root', referenceBoneName: 'child' }]);
    const poses = rig();
    constraintReader(apply)(node, world)!.edit(poses);
    expect(apply).toHaveBeenCalledWith(poses, expect.anything(), 0, 1, 0.5);
  });

  it('dispatches an unknown nonzero reference type to the node branch', () => {
    const apply = vi.fn();
    const node = modifier([{ referenceType: 2, referenceNode: '../Target' }]);
    const poses = rig();
    constraintReader(apply)(node, world)!.edit(poses);
    expect(apply).toHaveBeenCalledWith(
      poses,
      expect.anything(),
      1,
      { node: target, skeleton: world.skeletonGlobal },
      0.5
    );
  });

  it.each([
    { amount: 0 },
    { applyBone: -1 },
    { referenceBone: 2 },
    { referenceBoneName: 'missing' },
    { referenceType: 1 },
    { referenceType: 1, referenceNode: '../Missing' },
  ])('does not dispatch %o', (setting) => {
    const apply = vi.fn();
    constraintReader(apply)(modifier([setting]), world)!.edit(rig());
    expect(apply).not.toHaveBeenCalled();
  });

  it('lists nonempty paths in setting order only for node references', () => {
    const node = modifier([
      { referenceNode: '../Unused' },
      { referenceType: 2, referenceNode: '../First' },
      { referenceType: 1 },
      { referenceType: 1, referenceNode: '../Second' },
    ]);
    expect(constraintReader(vi.fn()).nodeTargets!(node)).toEqual(['../First', '../Second']);
  });

  it('samples only applicable node references when the edit runs', () => {
    const node = modifier([
      { referenceType: 1, referenceNode: '../Zero', amount: 0 },
      { referenceType: 1, referenceNode: '../Invalid', applyBone: -1 },
      { referenceType: 1, referenceNode: '../Target' },
    ]);
    const reader = constraintReader(vi.fn());
    const nodeGlobal = vi.fn(world.nodeGlobal);
    const modifierEdit = reader(node, { ...world, nodeGlobal })!;
    expect(reader.nodeTargets!(node)).toEqual(['../Zero', '../Invalid', '../Target']);
    expect(nodeGlobal).not.toHaveBeenCalled();
    modifierEdit.edit(rig());
    expect(nodeGlobal.mock.calls).toEqual([['../Target']]);
  });

  it('does not track targets of an inactive modifier', () => {
    const node = modifier([{ referenceType: 1, referenceNode: '../Target' }], false);
    expect(constraintReader(vi.fn()).nodeTargets!(node)).toEqual([]);
  });
});

describe('referenceTransform', () => {
  it('reads the reference bone pose without subtracting the rest in absolute mode', () => {
    expect(referenceTransform(rig(), 1, 0, false)).toEqual(translated(3));
  });

  it('measures a relative bone reference from its rest', () => {
    expect(referenceTransform(rig(), 1, 0, true)).toEqual(translated(2));
  });

  it('uses the pose model identity for an absent reference bone', () => {
    expect(referenceTransform(rig(), 1, -1, false)).toEqual(identityTransform3D());
  });

  it.each([
    [1, 4],
    [0, 7],
  ])('expresses the target in the parent space of bone %i', (bone, x) => {
    const reference = { node: target, skeleton: world.skeletonGlobal };
    expect(referenceTransform(rig(), bone, reference, true)).toEqual(translated(x));
  });
});
