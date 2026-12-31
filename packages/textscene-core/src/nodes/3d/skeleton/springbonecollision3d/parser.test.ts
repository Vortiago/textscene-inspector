import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseSpringBoneCollision3D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseSpringBoneCollision3D(heading('SpringBoneCollisionPlane3D', { name: 'C' }), properties);

describe('parseSpringBoneCollision3D', () => {
  it('keeps the Node3D parse', () => {
    const { name, transform } = parse({ transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4)' });
    expect(name).toBe('C');
    expect(transform?.origin).toEqual({ x: 2, y: 3, z: 4 });
  });

  // spring_bone_collision_3d.h:41-45
  it('binds no bone and offsets nothing where the file writes none', () => {
    expect(parse({})).toMatchObject({
      boneName: '',
      bone: -1,
      positionOffset: { x: 0, y: 0, z: 0 },
      rotationOffset: { x: 0, y: 0, z: 0, w: 1 },
    });
  });

  it('reads the bone and its offsets', () => {
    expect(
      parse({
        bone_name: '&"Head"',
        bone: '3',
        position_offset: 'Vector3(1, 2, 3)',
        rotation_offset: 'Quaternion(0, 0.6, 0, 0.8)',
      })
    ).toMatchObject({
      boneName: 'Head',
      bone: 3,
      positionOffset: { x: 1, y: 2, z: 3 },
      rotationOffset: { x: 0, y: expect.closeTo(0.6), z: 0, w: expect.closeTo(0.8) },
    });
  });

  it('keeps the default of an offset it cannot read', () => {
    expect(parse({ position_offset: '"up"', rotation_offset: 'Vector3(0, 1, 0)' })).toMatchObject({
      positionOffset: { x: 0, y: 0, z: 0 },
      rotationOffset: { x: 0, y: 0, z: 0, w: 1 },
    });
  });
});
