import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../parser/TscnParser';
import './index';
import { parseSpringBoneCollisionCapsule3D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseSpringBoneCollisionCapsule3D(heading('SpringBoneCollisionCapsule3D'), properties);

describe('parseSpringBoneCollisionCapsule3D', () => {
  // spring_bone_collision_capsule_3d.h:38-40
  it('is an outer capsule of radius 0.1 and height 0.5 where the file writes none', () => {
    expect(parse({})).toMatchObject({ radius: Math.fround(0.1), height: 0.5, inside: false });
  });

  it('reads the side and the bone', () => {
    expect(parse({ inside: 'true', bone: '2' })).toMatchObject({ inside: true, bone: 2 });
  });

  // spring_bone_collision_capsule_3d.cpp:35-55
  it.each([
    ['a radius that fits', { radius: '0.25', height: '2.0' }, 0.25, 2],
    ['a radius past half the default height', { radius: '1.0' }, 1, 2],
    ['a height under two default radii', { height: '0.125' }, 0.0625, 0.125],
    ['a height that lowers the radius written before it', { radius: '1.0', height: '1.0' }, 0.5, 1],
    ['a radius that raises the height written before it', { height: '1.0', radius: '1.0' }, 1, 2],
    ['a height that replaces the one the radius raised', { radius: '0.5', height: '3.0' }, 0.5, 3],
  ])('applies the setters in file order: %s', (_label, properties, radius, height) => {
    expect(parse(properties)).toMatchObject({ radius, height });
  });

  it('runs both writes of a property that an override writes again (edge case)', () => {
    const { nodes } = new TscnParser().parse(`[gd_scene format=3]
[node name="Capsule" type="SpringBoneCollisionCapsule3D"]
radius = 1.0
height = 1.0
height = 4.0
`);
    expect(nodes[0]!.properties).toMatchObject({ radius: 0.5, height: 4 });
  });
});
