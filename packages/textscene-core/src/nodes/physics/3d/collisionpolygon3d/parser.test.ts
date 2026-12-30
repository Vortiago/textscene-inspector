import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { parseCollisionPolygon3D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseCollisionPolygon3D(heading('CollisionPolygon3D', { name: 'Poly' }), properties);

describe('parseCollisionPolygon3D', () => {
  it('reads what the node stores', () => {
    const properties = parse({
      transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0)',
      polygon: 'PackedVector2Array(0, 0, 1, 0, 0, 1)',
      depth: '2.5',
      disabled: 'true',
      debug_color: 'Color(1, 0.5, 0, 0.25)',
      debug_fill: 'false',
    });
    expect(properties).toMatchObject({
      polygon: new Float32Array([0, 0, 1, 0, 0, 1]),
      depth: 2.5,
      disabled: true,
      debugColor: { r: 1, g: 0.5, b: 0, a: 0.25 },
      isFilled: false,
    });
    expect(properties.transform?.origin.y).toBe(2);
  });

  // collision_polygon_3d.h:41-53
  it('has the defaults of Godot for what the node leaves out', () => {
    expect(parse({})).toMatchObject({
      polygon: new Float32Array(0),
      depth: 1,
      disabled: false,
      debugColor: DEFAULT_COLLISION_DEBUG_COLOR,
      isFilled: true,
    });
  });

  it('has the defaults for a value that does not parse', () => {
    expect(parse({ polygon: 'PackedVector2Array(0, x)', depth: 'deep' })).toMatchObject({
      polygon: new Float32Array(0),
      depth: 1,
    });
  });
});
