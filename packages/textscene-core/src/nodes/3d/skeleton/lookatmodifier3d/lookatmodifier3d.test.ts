import { describe, expect, it, vi } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { makeNode } from '../../../../parser/testing/parserKit';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../../base/node3d/Component';
import { BonePoses, newBone, poseUnder } from '../../skeleton3d/skeletonPose';
import { parseLookAtModifier3D } from './parser';
import { readLookAtModifier } from './lookAtModifier';
import './index';
import './index.r3f';

const skeletonGlobal = identityTransform3D();
const target = { ...identityTransform3D(), origin: { x: 1, y: 0, z: 0 } };
function modifier(overrides: Record<string, string> = {}) {
  return makeNode('Mod', 'LookAtModifier3D', {
    rawProperties: {
      bone_name: '"root"',
      bone: '99',
      target_node: 'NodePath("../../Target")',
      origin_from: '2',
      origin_external_node: 'NodePath("../../Origin")',
      ...overrides,
    },
  });
}

describe('LookAtModifier3D registration', () => {
  it('registers the LookAt parser', () => {
    expect(nodeRegistry.getRegistration('LookAtModifier3D')!.parser).toBe(parseLookAtModifier3D);
  });
  it('keeps the Node3D transform for children', () => {
    expect(nodeComponentRegistry.get('LookAtModifier3D')).toBe(Node3D);
  });
  it('draws no geometry of its own', () => {
    expect(nodeComponentRegistry.renderIntentOf('LookAtModifier3D')).toBe('transform-only');
  });
  it('participates in the scene pass', () => {
    expect(nodeComponentRegistry.scenePassTypeNames().has('LookAtModifier3D')).toBe(true);
  });
  it('registers the pose reader', () => {
    expect(nodeComponentRegistry.poseModifierOf('LookAtModifier3D')).toBe(readLookAtModifier);
  });
  it('declares active target paths and omits unused origins', () => {
    expect(readLookAtModifier.nodeTargets!(modifier())).toEqual(['../../Target', '../../Origin']);
    expect(readLookAtModifier.nodeTargets!(modifier({ origin_from: '1' }))).toEqual(['../../Target']);
    expect(readLookAtModifier.nodeTargets!(modifier({ active: 'false' }))).toEqual([]);
  });
  it('returns no edit when inactive', () => {
    const inactive = modifier({ active: 'false' });
    expect(readLookAtModifier(inactive, { skeletonGlobal, nodeGlobal: vi.fn() })).toBeNull();
  });
  it('samples the target before the optional origin when the edit runs', () => {
    const nodeGlobal = vi.fn((path: string) => (path === '../../Target' ? target : null));
    const edit = readLookAtModifier(modifier({ influence: '0.5' }), { skeletonGlobal, nodeGlobal })!;
    expect(nodeGlobal).not.toHaveBeenCalled();
    edit.edit(new BonePoses([newBone('root')], false));
    expect(nodeGlobal.mock.calls).toEqual([['../../Target'], ['../../Origin']]);
  });
  it('blends just the rotation once', () => {
    const nodeGlobal = (path: string) => (path === '../../Target' ? target : null);
    const edit = readLookAtModifier(modifier({ influence: '0.5' }), { skeletonGlobal, nodeGlobal })!;
    const bone = { ...newBone('root'), position: { x: 2, y: 3, z: 4 }, scale: { x: 1, y: 2, z: 3 } };
    const poses = poseUnder(new BonePoses([bone], false), [edit]);
    expect(poses.poseRotation(0).y).toBeCloseTo(Math.sin(Math.PI / 8), 5);
    expect(poses.posePosition(0)).toEqual(bone.position);
    expect(poses.poseScale(0)).toEqual(bone.scale);
  });
  it('selects a bone by index when the name is empty', () => {
    const edit = readLookAtModifier(modifier({ bone_name: '""', bone: '0', origin_from: '0' }), {
      skeletonGlobal,
      nodeGlobal: () => target,
    })!;
    const poses = poseUnder(new BonePoses([newBone('root')], false), [edit]);
    expect(poses.poseRotation(0).y).toBeCloseTo(Math.SQRT1_2, 5);
  });
  it('falls back to self for a missing origin bone', () => {
    const edit = readLookAtModifier(
      modifier({
        origin_from: '1',
        origin_bone_name: '"missing"',
        origin_bone: '0',
      }),
      { skeletonGlobal, nodeGlobal: () => target }
    )!;
    const bone = { ...newBone('root'), position: { x: 1, y: 0, z: 1 } };
    const poses = poseUnder(new BonePoses([bone], false), [edit]);
    expect(poses.poseRotation(0).y).toBeCloseTo(Math.SQRT1_2, 5);
  });
  it('does not schedule an origin or read any node without a target path', () => {
    const nodeGlobal = vi.fn(() => target);
    const node = modifier({ target_node: 'NodePath("")', duration: '0.5' });
    expect(readLookAtModifier.nodeTargets!(node)).toEqual([]);
    const edit = readLookAtModifier(node, { skeletonGlobal, nodeGlobal })!;
    const bone = { ...newBone('root'), rotation: { x: 1, y: 0, z: 0, w: 0 } };
    const poses = poseUnder(new BonePoses([bone], false), [edit]);
    expect(poses.poseRotation(0)).toEqual(bone.rotation);
    expect(nodeGlobal).not.toHaveBeenCalled();
  });
  it('does not read the origin when the target is absent', () => {
    const nodeGlobal = vi.fn(() => null);
    const edit = readLookAtModifier(modifier(), { skeletonGlobal, nodeGlobal })!;
    edit.edit(new BonePoses([newBone('root')], false));
    expect(nodeGlobal.mock.calls).toEqual([['../../Target']]);
  });
  it.each([
    ['"missing"', '0'],
    ['""', '1'],
  ])('skips invalid bone %s at index %s before any reads', (bone_name, bone) => {
    const nodeGlobal = vi.fn(() => target);
    const edit = readLookAtModifier(modifier({ bone_name, bone }), { skeletonGlobal, nodeGlobal })!;
    const poses = new BonePoses([newBone('root')], false);
    edit.edit(poses);
    expect(poses.didWrite).toBe(false);
    expect(nodeGlobal).not.toHaveBeenCalled();
  });
});
