import { describe, expect, it } from 'vitest';
import { BonePoses, newBone } from '../../skeleton3d/skeletonPose';
import { boneOf } from './boneOf';

describe('boneOf', () => {
  const poses = new BonePoses([newBone('root'), newBone('child')], false);

  it('prefers the named bone over a conflicting index', () => {
    expect(boneOf(poses, 'child', 0)).toBe(1);
  });

  it('rejects an unknown name even with a valid index', () => {
    expect(boneOf(poses, 'absent', 0)).toBe(-1);
  });

  it('uses the index for an empty name', () => {
    expect(boneOf(poses, '', 0)).toBe(0);
  });

  it.each([-1, 2])('rejects index %i outside the skeleton', (index) => {
    expect(boneOf(poses, '', index)).toBe(-1);
  });
});
