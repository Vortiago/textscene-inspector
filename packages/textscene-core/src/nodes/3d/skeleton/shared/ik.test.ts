import { describe, expect, it } from 'vitest';
import {
  QUATERNION_IDENTITY,
  quaternionFromAxisAngle,
  quaternionMultiply,
} from '../../../../godot/math/quaternion';
import { VECTOR3_ZERO } from '../../../../godot/math/vector';
import { BoneDirection } from '../../../../godot/scene/skeletonModifier';
import { BonePoses, newBone } from '../../skeleton3d/skeletonPose';
import { boneAxis, localPoseRotation, projectedNormal, snapVectorToPlane, swing } from './ik';

const x = { x: 1, y: 0, z: 0 };
const y = { x: 0, y: 1, z: 0 };
const z = { x: 0, y: 0, z: 1 };
const turn = quaternionFromAxisAngle(x, Math.PI / 2);
const root = { ...newBone('root'), rotation: turn };
const child = { ...newBone('child'), parent: 0, position: y };
const poses = new BonePoses([root, child], false);

describe('IK joint frames', () => {
  it('takes the pose offset for a mutable parent direction', () => {
    expect(boneAxis(poses, 1, BoneDirection.FROM_PARENT, true)).toEqual(y);
  });
  it('takes the rest offset for a fixed parent direction', () => {
    expect(boneAxis(poses, 1, BoneDirection.FROM_PARENT, false)).toEqual(VECTOR3_ZERO);
  });
  it('uses signed directions', () => {
    expect(boneAxis(poses, 1, BoneDirection.MINUS_Z, true).z).toBe(-1);
  });
  it('leaves an unknown direction empty', () => {
    expect(boneAxis(poses, 1, 99, true)).toEqual(VECTOR3_ZERO);
  });
  it('removes only the actual parent rotation', () => {
    expect(localPoseRotation(poses, 1, turn)).toMatchObject({
      x: expect.closeTo(0, 6),
      w: expect.closeTo(1, 6),
    });
  });
  it('keeps the global rotation on a root bone', () => {
    expect(localPoseRotation(poses, 0, turn)).toEqual(turn);
  });
  it('removes a twist while keeping a perpendicular swing', () => {
    const rotation = quaternionMultiply(turn, quaternionFromAxisAngle(z, 1));
    expect(swing(rotation, z)).toEqual({
      x: expect.closeTo(turn.x, 6),
      y: expect.closeTo(0, 6),
      z: expect.closeTo(0, 6),
      w: expect.closeTo(turn.w, 6),
    });
  });
  it('skips twist removal for a zero axis', () => {
    expect(swing(turn, VECTOR3_ZERO)).toEqual(turn);
  });
  it('keeps a perpendicular half turn', () => {
    expect(swing({ ...x, w: 0 }, z)).toEqual({ ...x, w: 0 });
  });
  it('keeps the identity rotation', () => {
    expect(swing(QUATERNION_IDENTITY, z)).toEqual(QUATERNION_IDENTITY);
  });
  it('projects a pole beyond the end onto the infinite line', () => {
    expect(projectedNormal(VECTOR3_ZERO, x, { x: 2, y: 3, z: 0 })).toEqual(y);
  });
  it('returns zero for a collapsed line', () => {
    expect(projectedNormal(x, x, y)).toEqual(VECTOR3_ZERO);
  });
  it('returns zero for a pole on the line', () => {
    expect(projectedNormal(VECTOR3_ZERO, x, x)).toEqual(VECTOR3_ZERO);
  });
  it('preserves the in-plane length with a nonunit normal', () => {
    expect(snapVectorToPlane({ x: 0, y: 0, z: 2 }, { x: 3, y: 0, z: 4 })).toEqual({ x: 3, y: 0, z: 0 });
  });
  it('ignores a zero plane normal', () => {
    expect(snapVectorToPlane(VECTOR3_ZERO, x)).toEqual(x);
  });
  it('removes a vector perpendicular to the plane', () => {
    expect(snapVectorToPlane(z, z)).toEqual(VECTOR3_ZERO);
  });
});
