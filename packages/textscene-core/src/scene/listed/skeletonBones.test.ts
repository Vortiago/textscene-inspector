import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../godot/math/transform3d';
import { readBones } from '../../nodes/3d/skeleton3d/readBones';
import type { Bone } from '../../nodes/3d/skeleton3d/skeletonPose';
import { boneTextsOf } from './skeletonBones';

const bone = (name: string, extra: Partial<Bone> = {}): Bone => ({
  name,
  parent: -1,
  rest: identityTransform3D(),
  enabled: true,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  scale: { x: 1, y: 1, z: 1 },
  ...extra,
});

describe('boneTextsOf', () => {
  it('writes each leaf of a bone as a scene file stores it', () => {
    expect(boneTextsOf([bone('Hip', { position: { x: 0, y: 1.5, z: 0 } })])).toEqual({
      'bones/0/name': '"Hip"',
      'bones/0/parent': '-1',
      'bones/0/rest': 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)',
      'bones/0/enabled': 'true',
      'bones/0/position': 'Vector3(0, 1.5, 0)',
      'bones/0/rotation': 'Quaternion(0, 0, 0, 1)',
      'bones/0/scale': 'Vector3(1, 1, 1)',
    });
  });

  it('writes texts that read back as the same bones', () => {
    const bones = [bone('Hip'), bone('Knee "left"', { parent: 0, enabled: false })];
    expect(readBones(boneTextsOf(bones))).toMatchObject(bones);
  });

  it('writes no text for no bone', () => {
    expect(boneTextsOf([])).toEqual({});
  });
});
