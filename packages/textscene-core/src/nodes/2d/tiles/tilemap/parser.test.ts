import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseTileMap } from './parser';

describe('parseTileMap', () => {
  it('collects layers in index order with per-layer surface and decoded cells', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      position: 'Vector2(-64, -32)',
      tile_set: 'ExtResource("1")',
      format: '2',
      'layer_0/name': '"Ground"',
      'layer_0/tile_data': 'PackedInt32Array(-917493, 0, 0)',
      'layer_1/name': '"Walls"',
      'layer_1/z_index': '1',
      'layer_1/enabled': 'false',
      'layer_1/tile_data': 'PackedInt32Array(0, 2, 65536)',
    });

    expect(result.position).toEqual({ x: -64, y: -32 });
    expect(result.tile_set).toBe('ExtResource("1")');
    expect(result.layers).toHaveLength(2);
    expect(result.layers[0]).toMatchObject({ name: 'Ground', enabled: true, zIndex: 0 });
    expect(result.layers[0]!.cells).toEqual([
      { coords: { x: 11, y: -14 }, sourceId: 0, atlasCoords: { x: 0, y: 0 }, alternativeId: 0 },
    ]);
    expect(result.layers[1]).toMatchObject({ name: 'Walls', enabled: false, zIndex: 1 });
    expect(result.layers[1]!.cells).toEqual([
      { coords: { x: 0, y: 0 }, sourceId: 2, atlasCoords: { x: 0, y: 0 }, alternativeId: 1 },
    ]);
  });

  // `is_property_valid` (tile_map.cpp:700) gates the index on
  // `String::is_valid_int()` (property_list_helper.cpp:125), which takes `+` as
  // readily as `-` (ustring.cpp:4752). `_get_property` then refuses a negative
  // index (:58).
  it('keeps the default z_index of a layer for a value set_z_index refuses (tile_map.cpp:375-377)', () => {
    const { layers } = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_0/z_index': '4097',
      'layer_1/z_index': '-4096',
    });
    expect(layers.map((layer) => layer.zIndex)).toEqual([0, -4096]);
  });

  it('resolves a layer index the way is_valid_int does', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_0/name': '"Ground"',
      'layer_+0/z_index': '3',
      'layer_+1/name': '"Walls"',
      'layer_-1/name': '"Dropped"',
      'layer_x/name': '"Dropped"',
    });

    expect(result.layers).toHaveLength(2);
    expect(result.layers[0]).toMatchObject({ name: 'Ground', zIndex: 3 });
    expect(result.layers[1]).toMatchObject({ name: 'Walls' });
  });

  // `_set` builds each layer up to the written index, named after it and suffixed (tile_map.cpp:701-710).
  it('fills the layers below the highest index written, at their defaults', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      format: '2',
      'layer_2/tile_data': 'PackedInt32Array(0, 0, 0)',
    });

    expect(result.layers).toHaveLength(3);
    expect(result.layers.map((layer) => layer.name)).toEqual(['Layer0', 'Layer2', 'Layer3']);
    expect(result.layers[0]).toMatchObject({ enabled: true, zIndex: 0, cells: [] });
    expect(result.layers[1]).toMatchObject({ enabled: true, zIndex: 0, cells: [] });
    expect(result.layers[2]!.cells).toEqual([
      { coords: { x: 0, y: 0 }, sourceId: 0, atlasCoords: { x: 0, y: 0 }, alternativeId: 0 },
    ]);
  });

  // Growth is gated on the leaf, not just the index: `_set` reaches the loop
  // only through `is_property_valid` (tile_map.cpp:700), which ends at
  // `property_list.has(components[1])` (property_list_helper.cpp:135) over the
  // eight leaves `register_property` declares (tile_map.cpp:1030-1039).
  it('grows the vector for a leaf the property helper registers', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_3/y_sort_origin': '4',
    });

    expect(result.layers.map((layer) => layer.name)).toEqual(['Layer0', 'Layer3', 'Layer4', 'Layer5']);
  });

  it('grows the vector for no other leaf', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_9/bogus': '1',
      'layer_9/name/deeper': '"Dropped"',
    });

    expect(result.layers.map((layer) => layer.name)).toEqual(['Layer0']);
  });

  // Fence: `Node::set_name` opens with `ERR_FAIL_COND(p_name.is_empty())`
  // (node.cpp:1432), so an empty `layer_N/name` never lands and the layer keeps
  // the name `_set` built it with. `??` in place of `||` would take the "".
  it('keeps the engine name when layer_N/name is empty', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_0/name': '""',
    });

    expect(result.layers[0]!.name).toBe('Layer0');
  });

  // A sparse index is otherwise a `layers` array as long as the number
  // written: `layer_2000000000/tile_data` is 33 bytes.
  it('stops filling at a sparse index, keeping the layers the file writes', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      format: '2',
      'layer_0/tile_data': 'PackedInt32Array(0, 0, 0)',
      'layer_1000/tile_data': 'PackedInt32Array(1, 0, 0)',
      'layer_2000000000/name': '"Far"',
    });

    expect(result.layers.map((layer) => layer.name)).toEqual(['Layer0', 'Layer1999', 'Far']);
  });

  // `int index = ….to_int()` (property_list_helper.cpp:130-131) keeps the low 32 bits, so
  // `4294967296` names layer 0, not a far layer.
  it('applies an index that wraps past 32 bits to the layer it lands on', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      format: '2',
      'layer_0/tile_data': 'PackedInt32Array(0, 0, 0)',
      'layer_4294967296/name': '"Renamed"',
    });

    expect(result.layers.map((layer) => layer.name)).toEqual(['Renamed']);
  });

  // The fill ceiling costs a contiguous file nothing: every index between its
  // layers is one it writes, so the two branches agree past 64 layers.
  it('keeps every layer of a contiguous file past the fill ceiling', () => {
    const properties = Object.fromEntries(
      Array.from({ length: 71 }, (_, index) => [`layer_${index}/z_index`, '0'])
    );
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), properties);

    expect(result.layers).toHaveLength(71);
    expect(result.layers[70]!.name).toBe('Layer70');
    expect(result.layers.map((layer) => layer.name)).toEqual(
      Array.from({ length: 71 }, (_, index) => `Layer${index}`)
    );
  });

  // `TileMap::TileMap()` builds a "Layer0" TileMapLayer and pushes it before any
  // property is applied (tile_map.cpp:1014-1021), so the vector is never empty.
  it('handles a TileMap without layers or tile_set (edge case)', () => {
    const result = parseTileMap({ type: 'node', attributes: {} }, {});
    expect(result.name).toBe('');
    expect(result.layers).toEqual([
      { name: 'Layer0', enabled: true, zIndex: 0, ySortEnabled: false, ySortOrigin: 0, cells: [] },
    ]);
    expect(result.tile_set).toBeUndefined();
  });

  it('reads an absent format as the current one, not as Godot 3 data', () => {
    // `mutable TileMapDataFormat format = TILE_MAP_DATA_FORMAT_3` (tile_map.h:64),
    // which is 2. Defaulting to 0 dropped every cell of an unversioned TileMap.
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_0/tile_data': 'PackedInt32Array(0, 0, 0, 1, 65536, 0)',
    });
    expect(result.layers[0]?.cells).toHaveLength(2);
  });

  it('fills the layers Godot builds for a skipped index', () => {
    // `_set` grows `layers` one at a time up to the written index
    // (tile_map.cpp:701-710), so layer 1 exists at TileMapLayer's own defaults.
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_0/name': '"Ground"',
      'layer_2/name': '"Sky"',
    });
    expect(result.layers.map((l) => l.name)).toEqual(['Ground', 'Layer2', 'Sky']);
  });

  it('reads each layer y_sort_enabled and y_sort_origin', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map', parent: '.' }), {
      'layer_0/y_sort_enabled': 'true',
      'layer_0/y_sort_origin': '-8',
    });
    expect(result.layers[0]).toMatchObject({ ySortEnabled: true, ySortOrigin: -8 });
  });

  it('reads rendering_quadrant_size', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map' }), { rendering_quadrant_size: '4' });
    expect(result.rendering_quadrant_size).toBe(4);
  });

  it('reads the deprecated cell_quadrant_size as rendering_quadrant_size (tile_map.cpp:695-697)', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map' }), { cell_quadrant_size: '8' });
    expect(result.rendering_quadrant_size).toBe(8);
  });

  it('takes the later of rendering_quadrant_size and cell_quadrant_size, as `_set` applies them in file order', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map' }), {
      rendering_quadrant_size: '4',
      cell_quadrant_size: '8',
    });
    expect(result.rendering_quadrant_size).toBe(8);
  });

  it('keeps the size before a refused one, as set_rendering_quadrant_size does (tile_map.cpp:224)', () => {
    const result = parseTileMap(heading('TileMap', { name: 'Map' }), {
      cell_quadrant_size: '8',
      rendering_quadrant_size: '0',
    });
    expect(result.rendering_quadrant_size).toBe(8);
  });

  it("defaults rendering_quadrant_size to Godot's 16", () => {
    expect(parseTileMap(heading('TileMap', { name: 'Map' }), {}).rendering_quadrant_size).toBe(16);
  });
});
