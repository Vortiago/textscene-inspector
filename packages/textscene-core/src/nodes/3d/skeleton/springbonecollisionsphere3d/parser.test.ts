import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseSpringBoneCollisionSphere3D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseSpringBoneCollisionSphere3D(heading('SpringBoneCollisionSphere3D'), properties);

describe('parseSpringBoneCollisionSphere3D', () => {
  // spring_bone_collision_sphere_3d.h:38-39
  it('is an outer sphere of radius 0.1 where the file writes neither', () => {
    expect(parse({})).toMatchObject({ radius: Math.fround(0.1), inside: false });
  });

  it('reads the radius, the side and the bone', () => {
    expect(parse({ radius: '2.5', inside: 'true', bone_name: '"Head"' })).toMatchObject({
      radius: 2.5,
      inside: true,
      boneName: 'Head',
    });
  });

  it('keeps a negative radius, as the setter does (edge case)', () => {
    expect(parse({ radius: '-1.0' }).radius).toBe(-1);
  });
});
