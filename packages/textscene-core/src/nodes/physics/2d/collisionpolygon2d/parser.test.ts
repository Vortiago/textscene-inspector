import { describe, expect, it } from 'vitest';
import { CollisionPolygon2DBuildMode } from '../../../../godot/scene/collisionPolygon2d';
import { heading } from '../../../../parser/testing/parserKit';
import { parseCollisionPolygon2D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseCollisionPolygon2D(heading('CollisionPolygon2D'), properties);

describe('parseCollisionPolygon2D', () => {
  it('parses what its drawing reads (happy path)', () => {
    const properties = parse({
      polygon: 'PackedVector2Array(0, 0, 20.5, 0, 0, -20)',
      build_mode: '1',
      one_way_collision: 'true',
    });

    expect([...properties.polygon]).toEqual([0, 0, 20.5, 0, 0, -20]);
    expect(properties.build_mode).toBe(CollisionPolygon2DBuildMode.BUILD_SEGMENTS);
    expect(properties.one_way_collision).toBe(true);
  });

  it('starts from the defaults of Godot (edge case)', () => {
    expect(parse({})).toMatchObject({
      polygon: new Float32Array(),
      build_mode: CollisionPolygon2DBuildMode.BUILD_SOLIDS,
      one_way_collision: false,
    });
  });

  it('keeps the defaults for values it cannot read (error path)', () => {
    expect(parse({ polygon: 'PackedVector2Array(a, b)', build_mode: '7' })).toMatchObject({
      polygon: new Float32Array(),
      build_mode: CollisionPolygon2DBuildMode.BUILD_SOLIDS,
    });
  });
});
