import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseTileMapLayer } from './parser';

describe('parseTileMapLayer', () => {
  it('parses the Node2D base plus tile_set ref and enabled (happy path)', () => {
    const result = parseTileMapLayer(heading('TileMapLayer', { name: 'Layer0', parent: '.' }), {
      position: 'Vector2(10, 20)',
      tile_set: 'ExtResource("1")',
      enabled: 'false',
    });
    expect(result.name).toBe('Layer0');
    expect(result.parent).toBe('.');
    expect(result.position).toEqual({ x: 10, y: 20 });
    expect(result.tile_set).toBe('ExtResource("1")');
    expect(result.enabled).toBe(false);
  });

  it('decodes tile_map_data into placed cells at parse time', () => {
    const result = parseTileMapLayer(heading('TileMapLayer', { name: 'L' }), {
      tile_map_data: 'PackedByteArray(0, 0, 9, 0, 11, 0, 2, 0, 1, 0, 0, 0, 5, 0)',
    });
    expect(result.cells).toEqual([
      { coords: { x: 9, y: 11 }, sourceId: 2, atlasCoords: { x: 1, y: 0 }, alternativeId: 5 },
    ]);
  });

  it('reads rendering_quadrant_size', () => {
    const result = parseTileMapLayer(heading('TileMapLayer', { name: 'L' }), {
      rendering_quadrant_size: '4',
    });
    expect(result.rendering_quadrant_size).toBe(4);
  });

  it("defaults rendering_quadrant_size to Godot's 16", () => {
    expect(parseTileMapLayer(heading('TileMapLayer', { name: 'L' }), {}).rendering_quadrant_size).toBe(16);
  });

  it('reads the collision properties', () => {
    const result = parseTileMapLayer(heading('TileMapLayer', { name: 'L' }), {
      collision_enabled: 'false',
      collision_visibility_mode: '1',
      physics_quadrant_size: '5',
    });
    expect(result).toMatchObject({
      collision_enabled: false,
      collision_visibility_mode: 1,
      physics_quadrant_size: 5,
    });
  });

  it.each([
    ['no value', {}],
    ['a physics_quadrant_size below 1, which the setter refuses', { physics_quadrant_size: '0' }],
  ])('has the collision defaults of Godot for %s', (_name, properties) => {
    expect(parseTileMapLayer(heading('TileMapLayer', { name: 'L' }), properties)).toMatchObject({
      collision_enabled: true,
      collision_visibility_mode: 0,
      physics_quadrant_size: 16,
    });
  });

  it('keeps 16 for a rendering_quadrant_size below 1, which the setter refuses', () => {
    const result = parseTileMapLayer(heading('TileMapLayer', { name: 'L' }), {
      rendering_quadrant_size: '0',
    });
    expect(result.rendering_quadrant_size).toBe(16);
  });
});
