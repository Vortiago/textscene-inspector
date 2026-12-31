/**
 * TileSet resolver: a TileSet reference into the TileSetModel. In the scene
 * adapter, the TileSet and its atlas sources are SubResources of the scene, and
 * texture refs resolve against the scene's external resources.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { tileSetInFile, tileSetInScene } from './testing/readTileSet';
import { referenceKey } from '../reading';
import { CanvasItemMaterialBlendMode } from '../../godot/scene/canvasItemMaterial';
import { TscnParser } from '../../parser/TscnParser';
import { parseTresFile } from '../../parser/parsedResource';
import type { TscnExternalResource, TscnInternalResource } from '../../parser/types';
import { countedTable } from '../testing/countedTable';
import { cellsInAtlasGrid, drawableCells } from './drawableCell';
import { atlasAtSize } from './decode';
import { paddedAtlasLayout, paddedAtlasPixels } from './paddedAtlas';

const TILESET_PATH = 'res://tileset.tres';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

const externals: TscnExternalResource[] = [{ id: '2', type: 'Texture2D', path: 'res://tiles.png' }];

const internals: TscnInternalResource[] = [
  {
    id: 'atlas1',
    type: 'TileSetAtlasSource',
    data: {
      texture: 'ExtResource("2")',
      texture_region_size: 'Vector2i(32, 24)',
    },
  },
  {
    id: 'ts',
    type: 'TileSet',
    data: { 'sources/0': 'SubResource("atlas1")' },
  },
];

describe('tileSetInScene', () => {
  it('resolves an embedded TileSet: grid defaults plus an atlas source with texture path and region size', () => {
    const model = tileSetInScene('SubResource("ts")', internals, externals);
    expect(model).not.toBeNull();
    expect(model!.tileSize).toEqual({ x: 16, y: 16 }); // Godot default
    const source = model!.sources.get(0);
    expect(source).toBeDefined();
    expect(source!.texture).toMatchObject({ ref: 'ExtResource("2")', isHeldLocally: false });
    expect(referenceKey(source!.texture!)).toBe('res://tiles.png');
    expect(source!.textureRegionSize).toEqual({ x: 32, y: 24 });
    expect(source!.margins).toEqual({ x: 0, y: 0 });
    expect(source!.separation).toEqual({ x: 0, y: 0 });
  });

  it('pads the atlas by default, as TileSetAtlasSource does (tile_set.h use_texture_padding = true)', () => {
    const source = tileSetInScene('SubResource("ts")', internals, externals)!.sources.get(0)!;
    expect(source.usesTexturePadding).toBe(true);
  });

  it('reads `use_texture_padding = false` as an unpadded atlas', () => {
    const unpadded = internals.map((r) =>
      r.id === 'atlas1' ? { ...r, data: { ...r.data, use_texture_padding: 'false' } } : r
    );
    const source = tileSetInScene('SubResource("ts")', unpadded, externals)!.sources.get(0)!;
    expect(source.usesTexturePadding).toBe(false);
  });

  it('keeps the padding for a value Godot does not read as false (edge)', () => {
    const odd = internals.map((r) =>
      r.id === 'atlas1' ? { ...r, data: { ...r.data, use_texture_padding: 'maybe' } } : r
    );
    const source = tileSetInScene('SubResource("ts")', odd, externals)!.sources.get(0)!;
    expect(source.usesTexturePadding).toBe(true);
  });

  it('reads per-tile entries: alternatives with flip flags, texture_origin, and size_in_atlas', () => {
    const richInternals: TscnInternalResource[] = [
      {
        id: 'atlas1',
        type: 'TileSetAtlasSource',
        data: {
          texture: 'ExtResource("2")',
          '0:0/next_alternative_id': '2',
          '0:0/0': '0',
          '0:0/1': '1',
          '0:0/1/flip_h': 'true',
          '0:0/1/transpose': 'true',
          '2:1/0': '0',
          '2:1/0/texture_origin': 'Vector2i(0, -16)',
          '1:3/size_in_atlas': 'Vector2i(2, 2)',
          '1:3/0': '0',
        },
      },
      { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas1")' } },
    ];
    const model = tileSetInScene('SubResource("ts")', richInternals, externals);
    const source = model!.sources.get(0)!;

    expect(source.tiles.get('0:0')!.alternatives.get(1)).toMatchObject({
      flipH: true,
      flipV: false,
      transpose: true,
      textureOrigin: { x: 0, y: 0 },
    });
    expect(source.tiles.get('2:1')!.alternatives.get(0)!.textureOrigin).toEqual({ x: 0, y: -16 });
    expect(source.tiles.get('1:3')!.sizeInAtlas).toEqual({ x: 2, y: 2 });
  });

  // Every index here is gated on `String::is_valid_int()`, which skips one
  // leading sign, `+` as readily as `-` (ustring.cpp:4752): the source id at
  // tile_set.cpp:3961, the two coordinate components at :4754, the alternative
  // id at :4797.
  it('resolves source, coordinate and alternative indices the way is_valid_int does', () => {
    const signedInternals: TscnInternalResource[] = [
      {
        id: 'atlas1',
        type: 'TileSetAtlasSource',
        data: {
          texture: 'ExtResource("2")',
          '+0:+0/+1/flip_v': 'true',
          '-1:2/0/texture_origin': 'Vector2i(4, 4)',
          // -1 is INVALID_TILE_ALTERNATIVE and `_set` refuses it (:4799).
          '+0:+0/-1/flip_h': 'true',
        },
      },
      { id: 'ts', type: 'TileSet', data: { 'sources/+3': 'SubResource("atlas1")' } },
    ];
    const model = tileSetInScene('SubResource("ts")', signedInternals, externals);
    const source = model!.sources.get(3)!;

    expect(source).toBeDefined();
    expect(source.tiles.get('0:0')!.alternatives.get(1)!.flipV).toBe(true);
    expect(source.tiles.get('0:0')!.alternatives.has(-1)).toBe(false);
    expect(source.tiles.get('-1:2')!.alternatives.get(0)!.textureOrigin).toEqual({ x: 4, y: 4 });
  });

  // The source id, both halves of a tile coordinate and the alternative id are each `to_int()`
  // stored in 32 bits (tile_set.cpp:3963, :4755, :4798), so each keeps its low 32 bits.
  it('reads an id or coordinate past 32 bits as the int Godot stores', () => {
    const wrappedInternals: TscnInternalResource[] = [
      {
        id: 'atlas1',
        type: 'TileSetAtlasSource',
        data: {
          texture: 'ExtResource("2")',
          '4294967296:4294967298/4294967297/flip_h': 'true',
        },
      },
      { id: 'ts', type: 'TileSet', data: { 'sources/4294967299': 'SubResource("atlas1")' } },
    ];
    const model = tileSetInScene('SubResource("ts")', wrappedInternals, externals);

    expect([...model!.sources.keys()]).toEqual([3]);
    expect(model!.sources.get(3)!.tiles.get('0:2')!.alternatives.get(1)!.flipH).toBe(true);
  });

  // `add_source` re-seats a `-1` override at the auto-assigned `next_source_id`
  // (tile_set.cpp:481-482) and refuses anything below it (:479), so neither
  // spelling names source -1 and this decode cannot know which id the first one
  // landed on.
  it('drops a negative source id rather than seating one', () => {
    const negativeInternals: TscnInternalResource[] = [
      internals[0]!,
      { id: 'ts', type: 'TileSet', data: { 'sources/-1': 'SubResource("atlas1")' } },
    ];
    const model = tileSetInScene('SubResource("ts")', negativeInternals, externals);

    expect(model!.sources.size).toBe(0);
    expect([...model!.sources.keys()]).toEqual([]);
    // With the engine's grammar the key reaches the reader, so the drop is reported.
    const idWarns = warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('negative source id'));
    expect(idWarns).toHaveLength(1);
  });

  // `is_valid_int()` reads `sources/1`, `sources/01` and `sources/+1` as the
  // same source, and `_set` drops whatever sits at the id before re-adding
  // (tile_set.cpp:3965-3968), so the model holds the id once.
  it('collapses several spellings of one source id to a single source, last value winning', () => {
    const dupInternals: TscnInternalResource[] = [
      internals[0]!,
      {
        id: 'atlas2',
        type: 'TileSetAtlasSource',
        data: { texture: 'ExtResource("2")', texture_region_size: 'Vector2i(8, 8)' },
      },
      {
        id: 'atlas3',
        type: 'TileSetAtlasSource',
        data: { texture: 'ExtResource("2")', texture_region_size: 'Vector2i(4, 4)' },
      },
      {
        id: 'ts',
        type: 'TileSet',
        data: {
          'sources/1': 'SubResource("atlas1")',
          'sources/01': 'SubResource("atlas2")',
          'sources/+1': 'SubResource("atlas3")',
        },
      },
    ];
    const model = tileSetInScene('SubResource("ts")', dupInternals, externals);

    expect([...model!.sources.keys()]).toEqual([1]);
    expect(model!.sources.size).toBe(1);
    expect(model!.sources.get(1)!.textureRegionSize).toEqual({ x: 4, y: 4 });
  });

  it('keeps a re-spelled id in its first-seen place among distinct sources', () => {
    const mixedInternals: TscnInternalResource[] = [
      internals[0]!,
      {
        id: 'atlas2',
        type: 'TileSetAtlasSource',
        data: { texture: 'ExtResource("2")', texture_region_size: 'Vector2i(8, 8)' },
      },
      {
        id: 'ts',
        type: 'TileSet',
        data: {
          'sources/7': 'SubResource("atlas1")',
          'sources/2': 'SubResource("atlas1")',
          'sources/07': 'SubResource("atlas2")',
        },
      },
    ];
    const model = tileSetInScene('SubResource("ts")', mixedInternals, externals);

    expect([...model!.sources.keys()]).toEqual([7, 2]);
    expect(model!.sources.get(7)!.textureRegionSize).toEqual({ x: 8, y: 8 });
  });

  it('keeps distinct sources in file order, one entry each', () => {
    const manyInternals: TscnInternalResource[] = [
      internals[0]!,
      {
        id: 'ts',
        type: 'TileSet',
        data: {
          'sources/5': 'SubResource("atlas1")',
          'sources/0': 'SubResource("atlas1")',
          'sources/3': 'SubResource("atlas1")',
        },
      },
    ];
    const model = tileSetInScene('SubResource("ts")', manyInternals, externals);

    expect([...model!.sources.keys()]).toEqual([5, 0, 3]);
  });

  it('seats a lone source once', () => {
    const model = tileSetInScene('SubResource("ts")', internals, externals);
    expect([...model!.sources.keys()]).toEqual([0]);
  });

  it('reads the grid surface: tile_shape, tile_layout, tile_offset_axis, tile_size', () => {
    const isoInternals: TscnInternalResource[] = [
      internals[0]!,
      {
        id: 'ts',
        type: 'TileSet',
        data: {
          tile_shape: '1',
          tile_layout: '5',
          tile_size: 'Vector2i(128, 64)',
          'sources/0': 'SubResource("atlas1")',
        },
      },
    ];
    const model = tileSetInScene('SubResource("ts")', isoInternals, externals);
    expect(model!.shape).toBe(1);
    expect(model!.layout).toBe(5);
    expect(model!.offsetAxis).toBe(0); // Absent: the horizontal default.
    expect(model!.tileSize).toEqual({ x: 128, y: 64 });
  });

  it('does not warn for hexagon/half-offset shapes — they place correctly now', () => {
    for (const shape of ['2', '3']) {
      warnSpy.mockClear();
      const hexInternals: TscnInternalResource[] = [
        internals[0]!,
        {
          id: 'ts',
          type: 'TileSet',
          data: { tile_shape: shape, 'sources/0': 'SubResource("atlas1")' },
        },
      ];
      const model = tileSetInScene('SubResource("ts")', hexInternals, externals);
      expect(model!.shape).toBe(Number(shape));
      const shapeWarns = warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('tile_shape'));
      expect(shapeWarns).toHaveLength(0);
    }
  });

  it('warns ONCE per TileSet for genuinely unknown tile shapes', () => {
    const oddInternals: TscnInternalResource[] = [
      internals[0]!,
      {
        id: 'ts',
        type: 'TileSet',
        data: { tile_shape: '99', 'sources/0': 'SubResource("atlas1")' },
      },
    ];
    tileSetInScene('SubResource("ts")', oddInternals, externals);
    const shapeWarns = warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('tile_shape'));
    expect(shapeWarns).toHaveLength(1);
  });
});

describe('tileSetInFile', () => {
  const TILESET_TRES = `[gd_resource type="TileSet" load_steps=3 format=3]

[ext_resource type="Texture2D" path="res://tileset/isotiles.png" id="1"]

[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_a"]
texture = ExtResource("1")
margins = Vector2i(28, 75)
texture_region_size = Vector2i(135, 105)
0:0/0 = 0
0:0/1 = 1
0:0/1/flip_h = true

[resource]
tile_shape = 1
tile_layout = 5
tile_size = Vector2i(128, 64)
sources/0 = SubResource("TileSetAtlasSource_a")
`;

  it('resolves a TileSet .tres against its own ext/sub resources', () => {
    const model = tileSetInFile(parseTresFile(TILESET_TRES), TILESET_PATH);
    expect(model).not.toBeNull();
    expect(model!.shape).toBe(1);
    expect(model!.tileSize).toEqual({ x: 128, y: 64 });
    const source = model!.sources.get(0)!;
    expect(source.texture?.ref).toBe('ExtResource("1")');
    expect(source.margins).toEqual({ x: 28, y: 75 });
    expect(source.textureRegionSize).toEqual({ x: 135, y: 105 });
    expect(source.tiles.get('0:0')!.alternatives.get(1)!.flipH).toBe(true);
  });

  it('resolves the TileSet a path addresses inside a resource file, by its sub-resource id', () => {
    const library = parseTresFile(
      '[gd_resource type="Resource" format=3]\n\n' +
        '[sub_resource type="TileSet" id="TileSet_1"]\ntile_size = Vector2i(32, 32)\n\n' +
        '[resource]\n'
    );
    expect(tileSetInFile(library, 'res://library.tres::TileSet_1')?.tileSize).toEqual({ x: 32, y: 32 });
  });

  it('returns null for a .tres that is not a TileSet', () => {
    const material = parseTresFile(
      '[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nmetallic = 0.5\n'
    );
    expect(tileSetInFile(material, TILESET_PATH)).toBeNull();
  });
});

describe('a TileSet Vector2i slot follows the composite type, not the token', () => {
  // A `Vector2` holds two doubles, so `Vector2(4294967295, 16)` narrows through
  // `double -> int32` to the UB sentinel rather than wrapping to -1 the way the
  // `Vector2i` spelling of the same digits does. Measured on 4.6.3.
  it('falls back rather than sizing a tile at a number no platform holds', () => {
    const wide: TscnInternalResource[] = [
      internals[0]!,
      {
        id: 'ts',
        type: 'TileSet',
        data: { tile_size: 'Vector2(4294967295, 16)', 'sources/0': 'SubResource("atlas1")' },
      },
    ];
    const model = tileSetInScene('SubResource("ts")', wide, externals);
    expect(model!.tileSize).toEqual({ x: 16, y: 16 }); // Godot's default
    expect(warnSpy).toHaveBeenCalled();
  });

  it('still wraps the same digits in the canonical spelling, and reads an ordinary conversion', () => {
    const cases: Array<[string, { x: number; y: number }]> = [
      ['Vector2i(4294967295, 16)', { x: -1, y: 16 }],
      ['Vector2(128, 64)', { x: 128, y: 64 }],
    ];
    for (const [literal, expected] of cases) {
      const model = tileSetInScene(
        'SubResource("ts")',
        [
          internals[0]!,
          {
            id: 'ts',
            type: 'TileSet',
            data: { tile_size: literal, 'sources/0': 'SubResource("atlas1")' },
          },
        ],
        externals
      );
      expect(model!.tileSize).toEqual(expected);
    }
  });
});

describe('a TileSet enum Godot reads differently from `parseInt`', () => {
  it('reads the layout the exponent spelling names', () => {
    // Godot's tokenizer types `1e1` as FLOAT and stores 10, where `parseInt`
    // would stop at the `e` and read 1 (STACKED_OFFSET).
    const model = tileSetInFile(
      parseTresFile('[gd_resource type="TileSet"]\n\n[resource]\ntile_layout = 1e1\n')!,
      TILESET_PATH
    );

    expect(model?.layout).toBe(10);
  });
});

describe('TileSet source lookups', () => {
  const ATLAS_IDS = ['a0', 'a1', 'a2', 'a3'];

  /** Four atlas sources, as `SubResource` blocks of one file. */
  function atlasSources(): TscnInternalResource[] {
    return ATLAS_IDS.map((id) => ({
      id,
      type: 'TileSetAtlasSource',
      data: { id, texture: 'ExtResource("2")' },
    }));
  }

  /** A TileSet body naming every atlas in `ATLAS_IDS`, as `sources/0` to `sources/3`. */
  function tileSetBody(): Record<string, string> {
    return Object.fromEntries(ATLAS_IDS.map((id, i) => [`sources/${i}`, `SubResource("${id}")`]));
  }

  it('reads each entry of the scene table once, however many sources the TileSet names', () => {
    const { table, entryReads } = countedTable([
      ...atlasSources(),
      { id: 'ts', type: 'TileSet', data: { ...tileSetBody() } },
    ]);
    const model = tileSetInScene('SubResource("ts")', table, externals);

    expect([...model!.sources.keys()]).toEqual([0, 1, 2, 3]);
    expect(entryReads()).toBe(table.length);
  });

  it('reads each entry of a .tres table once, however many sources it names', () => {
    const { table, entryReads } = countedTable(atlasSources());
    const model = tileSetInFile(
      {
        resourceType: 'TileSet',
        properties: tileSetBody(),
        extResources: externals,
        subResources: table,
      },
      TILESET_PATH
    );

    expect([...model!.sources.keys()]).toEqual([0, 1, 2, 3]);
    expect(entryReads()).toBe(table.length);
  });

  it('skips a source whose id names nothing, as before (error path)', () => {
    const { table } = countedTable([
      { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("gone")' } },
    ]);
    expect([...tileSetInScene('SubResource("ts")', table, externals)!.sources.keys()]).toEqual([]);
  });
});

describe('a Godot-3 texture_offset', () => {
  it('reaches textureOrigin once the scan has renamed it (tile_set.cpp:6701-6704)', () => {
    const scene = new TscnParser().parse(
      '[gd_scene format=3]\n\n[sub_resource type="TileSetAtlasSource" id="a"]\n0:0/0 = 0\n0:0/0/texture_offset = Vector2i(3, 4)\n\n[sub_resource type="TileSet" id="ts"]\nsources/0 = SubResource("a")\n\n[node name="R" type="Node"]\n'
    );
    const model = tileSetInScene('SubResource("ts")', scene.internalResources, []);
    expect(model!.sources.get(0)!.tiles.get('0:0')!.alternatives.get(0)!.textureOrigin).toEqual({
      x: 3,
      y: 4,
    });
  });
});

describe('per-tile TileData that changes a frame (tile_set.cpp:7174-7177)', () => {
  function alternativeOf(atlas: Record<string, string>, extra: TscnInternalResource[] = []) {
    const model = tileSetInScene(
      'SubResource("ts")',
      [
        { id: 'atlas', type: 'TileSetAtlasSource', data: { '0:0/0': '0', ...atlas } },
        { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")' } },
        ...extra,
      ],
      externals
    );
    return (altId = 0) => model!.sources.get(0)!.tiles.get('0:0')!.alternatives.get(altId)!;
  }

  it('reads an alternative with none of them at TileData defaults', () => {
    const alternative = alternativeOf({})();
    expect(alternative.modulate).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(alternative.material).toBeNull();
    expect(alternative.zIndex).toBe(0);
    expect(alternative.ySortOrigin).toBe(0);
  });

  it('reads modulate as the authored colour', () => {
    expect(alternativeOf({ '0:0/0/modulate': 'Color(1, 0.5, 0.25, 0.75)' })().modulate).toEqual({
      r: 1,
      g: 0.5,
      b: 0.25,
      a: 0.75,
    });
  });

  it('reads z_index and y_sort_origin as ints', () => {
    const alternative = alternativeOf({ '0:0/0/z_index': '-3', '0:0/0/y_sort_origin': '12' })();
    expect(alternative.zIndex).toBe(-3);
    expect(alternative.ySortOrigin).toBe(12);
  });

  it('keeps the TileData default for a malformed int', () => {
    expect(alternativeOf({ '0:0/0/z_index': '"high"' })().zIndex).toBe(0);
  });

  it('resolves a CanvasItemMaterial SubResource to its properties', () => {
    const alternative = alternativeOf({ '0:0/0/material': 'SubResource("mat")' }, [
      { id: 'mat', type: 'CanvasItemMaterial', data: { blend_mode: '1', light_mode: '1' } },
    ])();
    expect(alternative.material).toMatchObject({ properties: { blendMode: 1, lightMode: 1 } });
  });

  it('gives tiles that name one material the same material, as one Ref', () => {
    const at = alternativeOf(
      { '0:0/1': '0', '0:0/0/material': 'SubResource("mat")', '0:0/1/material': 'SubResource("mat")' },
      [{ id: 'mat', type: 'CanvasItemMaterial', data: {} }]
    );
    expect(at(0).material).toBe(at(1).material);
  });

  it('gives tiles that name two equal materials two materials', () => {
    const at = alternativeOf(
      { '0:0/1': '0', '0:0/0/material': 'SubResource("a")', '0:0/1/material': 'SubResource("b")' },
      [
        { id: 'a', type: 'CanvasItemMaterial', data: {} },
        { id: 'b', type: 'CanvasItemMaterial', data: {} },
      ]
    );
    expect(at(0).material).not.toBe(at(1).material);
  });

  it('gives tiles that name two ShaderMaterials with no shader two materials', () => {
    const at = alternativeOf(
      { '0:0/1': '0', '0:0/0/material': 'SubResource("a")', '0:0/1/material': 'SubResource("b")' },
      [
        { id: 'a', type: 'ShaderMaterial', data: {} },
        { id: 'b', type: 'ShaderMaterial', data: {} },
      ]
    );
    expect(at(0).material).not.toBe(at(1).material);
  });

  it('keeps a ShaderMaterial as an own material with no CanvasItemMaterial properties', () => {
    const alternative = alternativeOf({ '0:0/0/material': 'SubResource("shader")' }, [
      { id: 'shader', type: 'ShaderMaterial', data: {} },
    ])();
    expect(alternative.material).toEqual({ properties: null, shader: null });
  });

  it('reads a material reference that names nothing as no material', () => {
    expect(alternativeOf({ '0:0/0/material': 'SubResource("gone")' })().material).toBeNull();
  });
});

describe('a tile material outside the TileSet file', () => {
  it('reads an ExtResource material from its file', () => {
    const model = tileSetInScene(
      'SubResource("ts")',
      [
        {
          id: 'atlas',
          type: 'TileSetAtlasSource',
          data: { '0:0/0': '0', '0:0/0/material': 'ExtResource("m")' },
        },
        { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")' } },
      ],
      [{ id: 'm', type: 'Material', path: 'res://tile.tres' }],
      {
        'res://tile.tres': '[gd_resource type="CanvasItemMaterial" format=3]\n\n[resource]\nblend_mode = 1\n',
      }
    );
    const material = model!.sources.get(0)!.tiles.get('0:0')!.alternatives.get(0)!.material;
    expect(material?.properties?.blendMode).toBe(CanvasItemMaterialBlendMode.ADD);
  });

  it('warns once for a material that names nothing, however many tiles name it', () => {
    tileSetInScene(
      'SubResource("ts")',
      [
        {
          id: 'atlas',
          type: 'TileSetAtlasSource',
          data: {
            '0:0/0': '0',
            '0:0/0/material': 'SubResource("gone")',
            '1:0/0': '0',
            '1:0/0/material': 'SubResource("gone")',
          },
        },
        { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")' } },
      ],
      externals
    );
    const materialWarns = warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('names nothing'));
    expect(materialWarns).toHaveLength(1);
  });

  it('draws a material file it cannot load with plain blending', () => {
    const model = tileSetInScene(
      'SubResource("ts")',
      [
        {
          id: 'atlas',
          type: 'TileSetAtlasSource',
          data: { '0:0/0': '0', '0:0/0/material': 'ExtResource("m")' },
        },
        { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")' } },
      ],
      [{ id: 'm', type: 'Material', path: 'res://missing.tres' }]
    );
    expect(model!.sources.get(0)!.tiles.get('0:0')!.alternatives.get(0)!.material).toEqual({
      properties: null,
      shader: null,
    });
  });
});

describe('the base tile of an atlas tile', () => {
  const sourceOf = (atlas: Record<string, string>) =>
    tileSetInScene(
      'SubResource("ts")',
      [
        { id: 'atlas', type: 'TileSetAtlasSource', data: atlas },
        { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")' } },
      ],
      externals
    )!.sources.get(0)!;

  it('exists once any key names the tile, as create_tile makes it (tile_set.cpp:4991)', () => {
    expect(sourceOf({ '1:0/size_in_atlas': 'Vector2i(1, 1)' }).tiles.get('1:0')!.alternatives.has(0)).toBe(
      true
    );
  });

  it('refuses a transform, which only an alternative tile allows (tile_set.cpp:6192, :4993)', () => {
    const base = sourceOf({
      '0:0/0': '0',
      '0:0/0/flip_h': 'true',
      '0:0/0/flip_v': 'true',
      '0:0/0/transpose': 'true',
    })
      .tiles.get('0:0')!
      .alternatives.get(0)!;
    expect([base.flipH, base.flipV, base.transpose]).toEqual([false, false, false]);
  });
});

describe('atlas tile animation', () => {
  function atlas(writes: string, texture = 'SubResource("image")') {
    const scene = new TscnParser().parse(`[gd_scene format=3]
[sub_resource type="GradientTexture2D" id="image"]
width = 64
height = 64
[sub_resource type="CameraTexture" id="camera"]
camera_feed_id = 7
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ${texture}
texture_region_size = Vector2i(16, 16)
${writes}
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")
[node name="Root" type="TileMapLayer"]
tile_set = SubResource("ts")`);
    return tileSetInScene('SubResource("ts")', scene.internalResources, scene.externalResources)!;
  }

  function animation(writes: string) {
    return atlas(writes).sources.get(0)!.tiles.get('0:0')!.animation;
  }

  it.each([
    '0:0/0 = 0',
    '0:0/animation_speed = nan\n0:0/animation_mode = 1',
    '0:0/animation_frame_0/duration = 0.1',
    '0:0/animation_frame_1/duration = 2\n0:0/animation_frames_count = 1',
  ])('keeps a single frame static for %s', (writes) => {
    expect(animation(writes)).toBeNull();
  });

  it('defaults to one second per frame in a single row', () => {
    expect(animation('0:0/animation_frames_count = 3')).toEqual({
      columns: 0,
      separation: { x: 0, y: 0 },
      speed: 1,
      mode: 0,
      durations: [1, 1, 1],
    });
  });

  it('shares the animation of a tile across its alternatives and their cell transforms', () => {
    const model = atlas(`0:0/animation_columns = 2
0:0/animation_separation = Vector2i(1, 2)
0:0/animation_speed = 0.1
0:0/animation_mode = -7
0:0/animation_frame_0/duration = 2
0:0/animation_frame_+2/duration = 0.7
0:0/1/flip_h = true
0:0/1/animation_speed = 4`);
    const cells = drawableCells(
      model,
      [0, 1, 0x2001].map((alternativeId, x) => ({
        coords: { x, y: 0 },
        atlasCoords: { x: 0, y: 0 },
        sourceId: 0,
        alternativeId,
      }))
    );
    const animation = cells[0]!.tile.animation;
    expect(animation).toEqual({
      columns: 2,
      separation: { x: 1, y: 2 },
      speed: Math.fround(0.1),
      mode: 4_294_967_289,
      durations: [2, 1, Math.fround(0.7)],
    });
    expect(cells.map(({ tileData }) => tileData.flipH)).toEqual([false, true, true]);
    expect(cells[1]!.tile.animation).toBe(animation);
    expect(cells[2]!.tile.animation).toBe(animation);
  });

  it('retains the last accepted values when a setter refuses a write', () => {
    expect(
      animation(`0:0/animation_columns = 2
0:0/animation_columns = -1
0:0/animation_separation = Vector2i(1, 1)
0:0/animation_separation = Vector2i(-1, 0)
0:0/animation_separation = Vector2i(0, -1)
0:0/animation_speed = 3.5
0:0/animation_speed = 0
0:0/animation_speed = -1
0:0/animation_mode = 1
0:0/animation_frames_count = 3
0:0/animation_frames_count = 0
0:0/animation_frames_count = -1
0:0/animation_frame_1/duration = 2
0:0/animation_frame_1/duration = 0
0:0/animation_frame_1/duration = -1`)
    ).toEqual({
      columns: 2,
      separation: { x: 1, y: 1 },
      speed: 3.5,
      mode: 1,
      durations: [1, 2, 1],
    });
  });

  it('grows before refusing a duration and forgets removed frames when the count shrinks', () => {
    expect(
      animation(`0:0/animation_frame_1/duration = 3
0:0/animation_frame_2/duration = 4
0:0/animation_frames_count = 2
0:0/animation_frame_3/duration = 0`)!.durations
    ).toEqual([1, 3, 1, 1]);
  });

  it('casts the first Variant to the setter type and reads only the relevant path components', () => {
    expect(
      animation(`0:0/animation_speed/extra = 3.5oops
0:0/animation_mode = 4294967297oops
0:0/animation_columns = 2oops
0:0/animation_frames_count = 3oops
0:0/animation_frame_-1/duration = 9
0:0/animation_frame_4294967297/duration = 2oops
0:0/animation_frame_2/durationx = 3`)
    ).toMatchObject({ mode: 1, speed: 3.5, columns: 2, durations: [1, 2, 1] });
  });

  it('accepts a string as the speed setter argument', () => {
    const result = animation(`0:0/animation_frame_1/duration = 2
0:0/animation_speed = "3.5"`);
    expect(result!.speed).toBe(3.5);
  });

  it.each(['1/duration/', '2/duration/extra', '4294967297/duration/extra'])(
    'ignores a suffix on animation_frame_%s without growing or overwriting a frame',
    (leaf) => {
      const result = animation(`0:0/animation_frame_1/duration = 0.75
0:0/animation_frame_${leaf} = 3`);
      expect(result!.durations).toEqual([1, 0.75]);
    }
  );

  it('accepts a boolean as the speed setter argument', () => {
    const result = animation(`0:0/animation_frame_1/duration = 2
0:0/animation_speed = 3.5
0:0/animation_speed = true`);
    expect(result!.speed).toBe(1);
  });

  it('rounds wide integer speed and duration writes once at their float32 setters', () => {
    const result = animation(`0:0/animation_speed = 1152921573326323713
0:0/animation_frame_1/duration = 1152921710765277183`);
    const rounded = 2 ** 60 + 2 ** 37;
    expect(result).toMatchObject({ speed: rounded, durations: [1, rounded] });
  });

  it.each([
    ['4294967296.0', 0],
    ['4294967297.0', 1],
    ['9007199254740993', 1],
    ['"-1"', 4_294_967_295],
    ['nan', 0],
    ['inf', 0],
    ['-inf', 0],
  ] as const)('keeps the low 32 bits of the int64 animation mode for %s', (literal, expected) => {
    const result = animation(`0:0/animation_frames_count = 2
0:0/animation_mode = 2
0:0/animation_mode = ${literal}`);
    expect(result!.mode).toBe(expected);
  });

  it.each([
    ['nan', NaN],
    ['inf', Infinity],
    ['-inf', 1],
  ] as const)('uses the non-positive guard on %s speed and duration', (literal, expected) => {
    const result = animation(`0:0/animation_speed = ${literal}\n0:0/animation_frame_1/duration = ${literal}`);
    expect(result!.speed).toBe(expected);
    expect(result!.durations).toEqual([1, expected]);
  });

  it.each([
    ['past the atlas', '0:0/animation_frames_count = 9'],
    ['into another tile', '0:2/0 = 0\n0:0/animation_frame_4/duration = 5'],
    ['across an occupied column', '2:0/0 = 0\n0:0/animation_columns = 0'],
    ['over a neighbour', '2:0/0 = 0\n0:0/animation_separation = Vector2i(1, 0)'],
    ['past the bottom edge', '0:0/animation_separation = Vector2i(0, 3)'],
  ])('refuses a layout change %s', (_name, change) => {
    const result = animation(`0:0/animation_columns = 2
0:0/animation_frame_2/duration = 0.5
${change}`);
    expect(result).toMatchObject({
      columns: 2,
      separation: { x: 0, y: 0 },
      durations: [1, 1, 0.5],
    });
  });

  it('reserves an unbounded atlas without visiting every unwritten frame', () => {
    const model = atlas('0:0/animation_frame_999999999/duration = 2', 'SubResource("camera")');
    const durations = model.sources.get(0)!.tiles.get('0:0')!.animation!.durations;
    expect(durations).toHaveLength(1_000_000_000);
    expect(durations[999_999_999]).toBe(2);
  });

  function placedTile(writes: string, atlasX = 0, texture?: string) {
    const model = atlas(writes, texture);
    const source = model.sources.get(0)!;
    const size = { width: 64, height: 64 };
    const cells = drawableCells(model, [
      { coords: { x: 0, y: 0 }, atlasCoords: { x: atlasX, y: 0 }, alternativeId: 0, sourceId: 0 },
    ]);
    return {
      cells: cellsInAtlasGrid(cells, source, size),
      layout: paddedAtlasLayout(source, size).tiles.get(`${atlasX}:0`),
      tile: source.tiles.get(`${atlasX}:0`)!,
    };
  }

  it.each(['margins = Vector2i(16, 0)', 'texture_region_size = Vector2i(32, 64)'])(
    'keeps the accepted frames when a later write shrinks the grid: %s',
    (change) => {
      const { cells } = placedTile(`texture_region_size = Vector2i(16, 64)
0:0/animation_frames_count = 4
${change}`);
      expect(cells[0]!.tile.animation?.durations).toHaveLength(4);
    }
  );

  it('checks a reservation made under unknown bounds at its actual atlas origin', () => {
    const { cells, layout } = placedTile('2:0/animation_frames_count = 3', 2, 'SubResource("camera")');
    expect(cells[0]!.tile.animation).toBeNull();
    expect(layout?.frameReservation).toBe('unchecked');
  });

  it('retains earlier duration writes when the loaded sheet refuses a later frame', () => {
    const { cells } = placedTile(
      `2:0/animation_frame_0/duration = 3
2:0/animation_frame_1/duration = 2
2:0/animation_frame_2/duration = 1`,
      2,
      'SubResource("camera")'
    );
    expect(cells[0]!.tile.animation?.durations).toEqual([3, 2]);
  });

  it('refuses a single jump over the loaded sheet without inventing intermediate frames', () => {
    const { cells } = placedTile('2:0/animation_frame_2/duration = 3', 2, 'SubResource("camera")');
    expect(cells[0]!.tile.animation).toBeNull();
  });

  it('draws the next tile when the loaded sheet refuses an earlier reservation over it', () => {
    const { cells } = placedTile(
      `0:0/animation_frames_count = 5
1:0/animation_frame_1/duration = 2
1:0/0 = 0`,
      1,
      'SubResource("camera")'
    );
    expect(cells[0]?.tile.animation?.durations).toEqual([1, 2]);
  });

  it('omits a tile covered by a reservation that fits the loaded sheet', () => {
    const { cells } = placedTile(
      `0:0/animation_frames_count = 4
1:0/animation_frame_1/duration = 2
1:0/0 = 0`,
      1,
      'SubResource("camera")'
    );
    expect(cells).toHaveLength(0);
  });

  it.each([
    [5, 1],
    [4, 0],
  ])('checks a static tile %i regions wide before drawing its neighbour', (width, visible) => {
    const { cells } = placedTile(
      `0:0/size_in_atlas = Vector2i(${width}, 1)
1:0/0 = 0`,
      1,
      'SubResource("camera")'
    );
    expect(cells).toHaveLength(visible);
  });

  it('plays an animation across the space a refused static tile leaves free', () => {
    const source = atlas(
      `2:0/size_in_atlas = Vector2i(1, 5)
0:1/animation_columns = 3
0:1/animation_frame_5/duration = 2`,
      'SubResource("camera")'
    ).sources.get(0)!;
    const loaded = atlasAtSize(source, { width: 64, height: 64 });
    expect(loaded.tiles.get('0:1')?.animation?.durations).toEqual([1, 1, 1, 1, 1, 2]);
  });

  it('keeps the original placement check when a later margin change makes room', () => {
    const { cells } = placedTile(
      `margins = Vector2i(16, 0)
3:0/0 = 0
margins = Vector2i(0, 0)`,
      3,
      'SubResource("camera")'
    );
    expect(cells).toHaveLength(0);
  });

  it('restores the last valid layout when a later column change needs a taller sheet', () => {
    const { cells } = placedTile(
      `0:0/animation_frames_count = 4
0:0/animation_columns = 2
0:0/animation_separation = Vector2i(1, 1)
0:0/animation_columns = 1`,
      0,
      'SubResource("camera")'
    );
    expect(cells[0]!.tile.animation).toMatchObject({ columns: 2, separation: { x: 1, y: 1 } });
  });

  it('keeps a confirmed reservation when the loaded image is smaller', () => {
    const source = atlas('0:0/animation_frames_count = 4').sources.get(0)!;
    expect(atlasAtSize(source, { width: 32, height: 16 })).toBe(source);
  });

  it('shares the resolved sheet until the loaded dimensions change', () => {
    const source = atlas('0:0/animation_frames_count = 3', 'SubResource("camera")').sources.get(0)!;
    const small = atlasAtSize(source, { width: 32, height: 16 });
    expect(small.tiles.get('0:0')!.animation).toBeNull();
    expect(atlasAtSize(source, { width: 32, height: 16 })).toBe(small);
    const large = atlasAtSize(source, { width: 48, height: 16 });
    expect(large.tiles.get('0:0')!.animation?.durations).toEqual([1, 1, 1]);
  });

  it('gives two views of a reloading sheet the same model for each size on every read', () => {
    const source = atlas('0:0/animation_frames_count = 3', 'SubResource("camera")').sources.get(0)!;
    const sizes = [32, 48].map((width) => ({ width, height: 16 }));
    const first = sizes.map((size) => atlasAtSize(source, size));
    const second = sizes.map((size) => atlasAtSize(source, size));
    expect(second.map((model, view) => model === first[view])).toEqual([true, true]);
  });

  it('refuses a resize that the texture of that write has no room for', () => {
    const source = atlas(
      `0:0/animation_frames_count = 9
1:0/0 = 0
texture = SubResource("image")
1:0/size_in_atlas = Vector2i(4, 1)
texture = SubResource("camera")`,
      'SubResource("camera")'
    ).sources.get(0)!;
    const sheet = atlasAtSize(source, { width: 128, height: 64 });
    expect(sheet.tiles.get('1:0')!.sizeInAtlas).toEqual({ x: 1, y: 1 });
  });

  it('pads the same two frames that the resolved tile plays', () => {
    const source = atlas(
      `0:0/animation_frame_1/duration = 2
0:0/animation_frame_2/duration = 3`,
      'SubResource("camera")'
    ).sources.get(0)!;
    const image = { width: 32, height: 16, data: new Uint8Array(32 * 16 * 4).fill(255) };
    const sheet = atlasAtSize(source, image);
    const layout = structuredClone(paddedAtlasLayout(sheet, image));
    expect(layout.tiles.get('0:0')!.animation?.count).toBe(2);
    expect(paddedAtlasPixels(image, layout).data.every((byte) => byte === 255)).toBe(true);
  });

  it('keeps alternative data without drawing a tile on another animation frame', () => {
    const { cells, layout, tile } = placedTile('0:0/animation_frames_count = 2\n1:0/0 = 0', 1);
    expect(tile.alternatives.has(0)).toBe(true);
    expect(cells).toHaveLength(0);
    expect(layout?.frameReservation).toBe('refused');
  });

  it('keeps negative atlas coordinates out of the padded copy', () => {
    const source = atlas(`-1:0/1 = 1
-1:0/animation_frames_count = 2
0:-1/1 = 1
0:-1/animation_frames_count = 2`).sources.get(0)!;
    const image = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(255) };
    const layout = paddedAtlasLayout(source, image);
    expect(layout.tiles.get('-1:0')?.frameReservation).toBe('refused');
    expect(layout.tiles.get('0:-1')?.frameReservation).toBe('refused');
    expect(paddedAtlasPixels(image, layout).data.every((byte) => byte === 0)).toBe(true);
  });
});

describe('repeated resource property writes in authored order (issue #2288)', () => {
  const inlineScene = `[gd_scene format=3]

[sub_resource type="TileSetAtlasSource" id="large"]
texture_region_size = Vector2i(16, 16)
[sub_resource type="TileSetAtlasSource" id="small"]
texture_region_size = Vector2i(4, 4)
[sub_resource type="TileSet" id="ts"]
sources/01 = SubResource("small")
sources/1 = SubResource("large")
sources/01 = SubResource("small")

[node name="Root" type="TileMapLayer"]
tile_set = SubResource("ts")
`;

  const fileTres = `[gd_resource type="TileSet" format=3]

[sub_resource type="TileSetAtlasSource" id="large"]
texture_region_size = Vector2i(16, 16)
[sub_resource type="TileSetAtlasSource" id="small"]
texture_region_size = Vector2i(4, 4)

[resource]
sources/01 = SubResource("small")
sources/1 = SubResource("large")
sources/01 = SubResource("small")
`;

  it('keeps the last write in an inline TileSet sub_resource', () => {
    const scene = new TscnParser().parse(inlineScene);
    const model = tileSetInScene('SubResource("ts")', scene.internalResources, scene.externalResources);
    expect(model!.sources.get(1)!.textureRegionSize.x).toBe(4);
  });

  it('keeps the last write in a file-backed TileSet .tres resource', () => {
    const parsed = parseTresFile(fileTres);
    const model = tileSetInFile(parsed, TILESET_PATH);
    expect(model!.sources.get(1)!.textureRegionSize.x).toBe(4);
  });
});
