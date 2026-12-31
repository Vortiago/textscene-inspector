import { describe, expect, it } from 'vitest';
import { parsedNode } from '../../../../parser/testing/parserKit';
import { namesBone } from './namesBone';
import '../boneattachment3d/index';
import '../springbonecollisionsphere3d/index';

const collider = (raw: Record<string, string>) =>
  parsedNode({ name: 'Collider', type: 'SpringBoneCollisionSphere3D' }, raw);

describe('namesBone', () => {
  it.each([
    ['bone_name', '"b1"'],
    ['bone', '0'],
  ])('is true for a collider with %s = %s', (key, value) => {
    expect(namesBone(collider({ [key]: value }))).toBe(true);
  });

  it('is false for a collider with no bone', () => {
    expect(namesBone(collider({}))).toBe(false);
  });

  it('is false for another class with the same property (edge case)', () => {
    const attachment = parsedNode({ name: 'Hand', type: 'BoneAttachment3D' }, { bone_name: '"b1"' });
    expect(namesBone(attachment)).toBe(false);
  });
});
