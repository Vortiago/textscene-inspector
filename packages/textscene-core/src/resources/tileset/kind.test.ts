/**
 * The TileSet kinds read a TileSet and each of its sources the same way from the scene and from a
 * file (`tile_set.cpp:3961-3968`), and a reference written in a source resolves in the tables of
 * the file that holds the source.
 */
import { describe, expect, it } from 'vitest';
import { TEXTURE_FILES } from '../fileKinds';
import { referenceKey, snapshotOver } from '../reading';
import { loaderSnapshots } from '../reading/loaderSnapshots';
import { nodeReference } from '../reading/scopedReference';
import { sceneTables } from '../reading/reading.testkit';
import { staticSnapshot } from '../reading/staticSnapshot.testkit';
import type { Read } from '../reading/read';
import { loaderServing } from '../testing/servingResourceLoader';
import { atlasAtSize } from './decode';
import { TILE_SET } from './kind';
import type { TileSetModel } from './types';

const ATLAS_BODY = `texture = ExtResource("tex")
texture_region_size = Vector2i(32, 24)
0:0/0 = 0`;

const SCENES_BODY = `scenes/1/scene = ExtResource("scene")
scenes/1/display_placeholder = true`;

/** The source `body` of class `className` as `sources/0` of a TileSet, from each origin. */
function origins(className: string, body: string, tables: string) {
  const inline = {
    scene: `${tables}

[sub_resource type="${className}" id="source"]
${body}

[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("source")`,
    ref: 'SubResource("ts")',
    files: {},
  };
  const sourceFile = {
    scene: `[ext_resource type="${className}" path="res://source.tres" id="src"]

[sub_resource type="TileSet" id="ts"]
sources/0 = ExtResource("src")`,
    ref: 'SubResource("ts")',
    files: {
      'res://source.tres': `[gd_resource type="${className}" format=3]\n\n${tables}\n\n[resource]\n${body}\n`,
    },
  };
  const tileSetFile = {
    scene: '[ext_resource type="TileSet" path="res://tile_set.tres" id="ts"]',
    ref: 'ExtResource("ts")',
    files: {
      'res://tile_set.tres': `[gd_resource type="TileSet" format=3]

${tables}

[sub_resource type="${className}" id="source"]
${body}

[resource]
sources/0 = SubResource("source")
`,
    },
  };
  return { inline, sourceFile, tileSetFile };
}

function readTileSet({ scene, ref, files }: { scene: string; ref: string; files: Record<string, string> }) {
  return staticSnapshot(files).read(nodeReference(ref, sceneTables(scene)), TILE_SET);
}

function loaded(read: Read<TileSetModel>): TileSetModel {
  if (read.status !== 'loaded') throw new Error(`expected the TileSet to load, got ${read.status}`);
  return read.value;
}

/** The atlas source with its texture as the file it names, so the origins compare. */
function atlasSummary(model: TileSetModel) {
  const source = model.sources.get(0);
  if (!source) return null;
  const { texture, ...rest } = source;
  return { ...rest, texture: texture && referenceKey(texture) };
}

function sceneSummary(model: TileSetModel) {
  return model.sceneSources.get(0)?.scenes.get(1) ?? null;
}

describe('a TileSetAtlasSource', () => {
  const cases = origins(
    'TileSetAtlasSource',
    ATLAS_BODY,
    '[ext_resource type="Texture2D" path="res://tiles.png" id="tex"]'
  );

  it('decodes in a sub-resource of the scene', () => {
    expect(atlasSummary(loaded(readTileSet(cases.inline)))).toMatchObject({
      texture: 'res://tiles.png',
      textureRegionSize: { x: 32, y: 24 },
    });
  });

  it('decodes the same in a .tres of its own', () => {
    expect(atlasSummary(loaded(readTileSet(cases.sourceFile)))).toEqual(
      atlasSummary(loaded(readTileSet(cases.inline)))
    );
  });

  it('decodes the same with the TileSet in a .tres', () => {
    expect(atlasSummary(loaded(readTileSet(cases.tileSetFile)))).toEqual(
      atlasSummary(loaded(readTileSet(cases.inline)))
    );
  });

  it('resolves its texture in the tables of the file that holds it', () => {
    const scene = `[ext_resource type="Texture2D" path="res://scene_tiles.png" id="tex"]\n\n${cases.sourceFile.scene}`;
    const model = loaded(readTileSet({ ...cases.sourceFile, scene }));
    expect(atlasSummary(model)?.texture).toBe('res://tiles.png');
  });

  it('makes the TileSet wait while the file of its source loads', () => {
    const stillLoading = snapshotOver({ getCached: () => undefined });
    const read = stillLoading.read(
      nodeReference(cases.sourceFile.ref, sceneTables(cases.sourceFile.scene)),
      TILE_SET
    );
    expect(read.status).toBe('pending');
  });
});

describe('a TileSetScenesCollectionSource', () => {
  const cases = origins(
    'TileSetScenesCollectionSource',
    SCENES_BODY,
    '[ext_resource type="PackedScene" path="res://tile.tscn" id="scene"]'
  );

  it('decodes in a sub-resource of the scene', () => {
    expect(sceneSummary(loaded(readTileSet(cases.inline)))).toEqual({
      scene: { path: 'res://tile.tscn' },
      displayPlaceholder: true,
    });
  });

  it('decodes the same in a .tres of its own', () => {
    expect(sceneSummary(loaded(readTileSet(cases.sourceFile)))).toEqual(
      sceneSummary(loaded(readTileSet(cases.inline)))
    );
  });

  it('decodes the same with the TileSet in a .tres', () => {
    expect(sceneSummary(loaded(readTileSet(cases.tileSetFile)))).toEqual(
      sceneSummary(loaded(readTileSet(cases.inline)))
    );
  });

  it('resolves its scene in the tables of the file that holds it', () => {
    const scene = `[ext_resource type="PackedScene" path="res://scene_tile.tscn" id="scene"]\n\n${cases.sourceFile.scene}`;
    expect(sceneSummary(loaded(readTileSet({ ...cases.sourceFile, scene })))?.scene).toEqual({
      path: 'res://tile.tscn',
    });
  });
});

describe('repeated source writes', () => {
  it.each([
    ['Vector2i(-1, -1)', ''],
    ['Vector2i(0, 1)', ''],
    ['Vector2i(9, 1)', ''],
    ['Vector2i(3, 1)', '2:0/0 = 0'],
  ])('keeps the atlas size after a refused write of %s', (last, otherTile) => {
    const model = loaded(
      readTileSet({
        scene: '[ext_resource type="TileSet" path="res://tile_set.tres" id="ts"]',
        ref: 'ExtResource("ts")',
        files: {
          'res://tile_set.tres': `[gd_resource type="TileSet" format=3]
[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("texture")
texture_region_size = Vector2i(8, 8)
${otherTile}
0:0/size_in_atlas = Vector2i(1, 1)
00:0/size_in_atlas = Vector2i(2, 1)
0:0/size_in_atlas = ${last}
[resource]
sources/0 = SubResource("atlas")`,
        },
      })
    );
    expect(model.sources.get(0)?.tiles.get('0:0')?.sizeInAtlas).toEqual({ x: 2, y: 1 });
  });

  it('releases the adjacent atlas cell when a Vector3 resize shrinks the first tile', () => {
    const scene = `[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("texture")
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(2, 1)
0:0/size_in_atlas = Vector3(1, 1, 0)
1:0/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const tiles = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} })).sources.get(0)!.tiles;
    expect(tiles.get('0:0')?.sizeInAtlas).toEqual({ x: 1, y: 1 });
    expect(tiles.has('1:0')).toBe(true);
  });

  it('checks tile room against the atlas layout when the tile was written', () => {
    const model = loaded(
      readTileSet({
        scene: `[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("texture")
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(4, 2)
texture_region_size = Vector2i(32, 32)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`,
        ref: 'SubResource("ts")',
        files: {},
      })
    );
    const source = model.sources.get(0);
    expect(source?.textureRegionSize).toEqual({ x: 32, y: 32 });
    expect(source?.tiles.get('0:0')?.sizeInAtlas).toEqual({ x: 4, y: 2 });
  });

  it('uses the clamped region dimensions for later tile writes', () => {
    const scene = `[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("texture")
texture_region_size = Vector2i(64, 64)
texture_region_size = Vector2i(-1, 16)
4:0/0 = 0
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    const source = model.sources.get(0);
    expect(source?.textureRegionSize).toEqual({ x: 1, y: 16 });
    expect(source?.tiles.has('4:0')).toBe(true);
  });

  it('casts Nil atlas layout arguments to zero before checking tile placement', () => {
    const scene = `[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("texture")
texture_region_size = Vector2i(8, 8)
margins = Vector2i(16, 16)
margins = null
separation = Vector2i(2, 2)
separation = null
7:7/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    const source = model.sources.get(0);
    expect(source?.margins).toEqual({ x: 0, y: 0 });
    expect(source?.separation).toEqual({ x: 0, y: 0 });
    expect(source?.tiles.has('7:7')).toBe(true);
  });

  it.each([
    ['Vector2(0.99999999, 2)', { x: 1, y: 2 }],
    ['Vector3(4294968320, 0, 0)', { x: 0, y: 0 }],
    ['Vector3i(16777217, 9, 0)', { x: 16777216, y: 9 }],
    ['Vector2i(16777217, 9)', { x: 16777217, y: 9 }],
    ['Vector2i(4294968320.0, 0)', { x: 0, y: 0 }],
    ['Vector3i(4294968320.0, 0, 0)', { x: 0, y: 0 }],
    ['Vector2i(9007199254740993, 0)', { x: 1, y: 0 }],
  ])('casts %s into atlas margins at the native slot width', (value, expected) => {
    const scene = `[sub_resource type="TileSetAtlasSource" id="atlas"]
margins = Vector2i(5, 5)
margins = ${value}
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    expect(model.sources.get(0)?.margins).toEqual(expected);
  });

  it('keeps the origin tile when a resize names a negative coordinate on an imported atlas', () => {
    const scene = `[ext_resource type="Texture2D" path="res://atlas.png" id="texture"]
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ExtResource("texture")
-1:0/size_in_atlas = Vector2i(2, 1)
0:0/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    expect([...model.sources.get(0)!.tiles.keys()]).toEqual(['0:0']);
  });

  it.each([
    ['', 'ExtResource("texture")'],
    [
      '[sub_resource type="AtlasTexture" id="wrapper"]\natlas = ExtResource("texture")',
      'SubResource("wrapper")',
    ],
  ])('checks imported atlas extents before reserving any tile room (%s)', (wrapper, texture) => {
    const path = 'res://atlas.png';
    const tables = sceneTables(`[ext_resource type="Texture2D" path="${path}" id="texture"]
${wrapper}
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ${texture}
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(2, 1)
0:0/size_in_atlas = Vector2i(9, 1)
4:0/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`);
    const ref = nodeReference('SubResource("ts")', tables);
    let image: { image: { width: number; height: number } } | undefined;
    const snapshot = snapshotOver({
      getCached: () => null,
      loaded: (kind, address) => (kind === TEXTURE_FILES && address === path ? image : null),
    });

    expect(snapshot.read(ref, TILE_SET).status).toBe('pending');
    image = { image: { width: 64, height: 64 } };
    const tiles = loaded(snapshot.read(ref, TILE_SET)).sources.get(0)!.tiles;
    expect(tiles.get('0:0')?.sizeInAtlas).toEqual({ x: 2, y: 1 });
    expect(tiles.has('4:0')).toBe(true);

    image = { image: { width: 80, height: 64 } };
    const resizedTiles = loaded(snapshot.read(ref, TILE_SET)).sources.get(0)!.tiles;
    expect(resizedTiles.get('0:0')?.sizeInAtlas).toEqual({ x: 9, y: 1 });
    expect(resizedTiles.has('4:0')).toBe(false);
  });

  it.each([
    ['SubResource("box")', ['1:0']],
    ['SubResource("sheet")\ntexture = SubResource("box")', ['1:0']],
    ['null', ['1:0']],
    ['SubResource("sheet")', ['0:0']],
    ['SubResource("small")', ['1:0']],
    ['SubResource("large")', ['0:0']],
    ['SubResource("wrapped")', ['1:0']],
  ])('uses the atlas area of the current texture %s during a replacement', (first, coordinates) => {
    const scene = `[sub_resource type="BoxMesh" id="box"]
[sub_resource type="PlaceholderTexture2D" id="small"]
size = Vector2(4, 4)
[sub_resource type="PlaceholderTexture2D" id="large"]
size = Vector2(64, 64)
[sub_resource type="AtlasTexture" id="wrapped"]
atlas = SubResource("small")
[sub_resource type="GradientTexture2D" id="sheet"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ${first}
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(2, 1)
texture = SubResource("sheet")
1:0/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    expect([...model.sources.get(0)!.tiles.keys()]).toEqual(coordinates);
  });

  it('keeps alternative data after a placement is refused by another tile', () => {
    const scene = `[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("texture")
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(3, 1)
1:0/0/texture_origin = Vector2i(4, 4)
2:0/1 = 1
0:0/size_in_atlas = Vector2i(4, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    const tiles = model.sources.get(0)!.tiles;
    expect(tiles.get('1:0')?.alternatives.get(0)?.textureOrigin).toEqual({ x: 4, y: 4 });
    expect([...tiles.get('2:0')!.alternatives.keys()]).toEqual([1]);
    expect(tiles.get('0:0')?.sizeInAtlas).toEqual({ x: 4, y: 1 });
  });

  it.each(['texture', 'viewport'])(
    'keeps alternative data written before %s has complete cells',
    (initial) => {
      const scene = `[sub_resource type="GradientTexture2D" id="texture"]
width = 64
height = 64
[sub_resource type="ViewportTexture" id="viewport"]
viewport_path = NodePath("SubViewport")
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("${initial}")
texture_region_size = Vector2i(128, 128)
1:0/1 = 1
texture = SubResource("texture")
texture_region_size = Vector2i(8, 8)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
      const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
      expect([...model.sources.get(0)!.tiles.get('1:0')!.alternatives.keys()]).toEqual([1]);
    }
  );

  it.each([
    ['TileSetAtlasSource', 'null'],
    ['TileSetScenesCollectionSource', 'SubResource("wrong_type")'],
  ])('clears a %s replaced by %s', (sourceType, replacement) => {
    const scene = `[sub_resource type="${sourceType}" id="source"]
[sub_resource type="Resource" id="wrong_type"]
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("source")
sources/0 = ${replacement}`;

    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    expect(model.sources.size).toBe(0);
    expect(model.sceneSources.size).toBe(0);
  });

  it('loads the final source while an overwritten source file is pending', () => {
    const tables =
      sceneTables(`[ext_resource type="TileSetAtlasSource" path="res://pending.tres" id="pending"]
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture_region_size = Vector2i(32, 24)
[sub_resource type="TileSet" id="ts"]
sources/0 = ExtResource("pending")
sources/0 = SubResource("atlas")`);
    const snapshot = snapshotOver({ getCached: () => undefined });
    const model = loaded(snapshot.read(nodeReference('SubResource("ts")', tables), TILE_SET));
    expect(model.sources.get(0)?.textureRegionSize).toEqual({ x: 32, y: 24 });
  });

  it.each(['1', '-1'])('loads the final scene after a pending scene was written at id %s', (firstId) => {
    const tables = sceneTables(`[ext_resource type="PackedScene" path="res://pending.tres" id="pending"]
[ext_resource type="PackedScene" path="res://current.tscn" id="current"]
[sub_resource type="TileSetScenesCollectionSource" id="source"]
scenes/${firstId}/scene = ExtResource("pending")
scenes/1/display_placeholder = true
scenes/1/scene = ExtResource("current")
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("source")`);
    const snapshot = snapshotOver({ getCached: () => undefined });
    const model = loaded(snapshot.read(nodeReference('SubResource("ts")', tables), TILE_SET));
    expect(sceneSummary(model)).toEqual({ scene: { path: 'res://current.tscn' }, displayPlaceholder: true });
  });

  it('invalidates a live decode when removing a repeated write from a scene source', () => {
    const snapshots = loaderSnapshots(loaderServing());
    const read = (lastWrite: string) => {
      snapshots.restart();
      const tables = sceneTables(`[sub_resource type="TileSetScenesCollectionSource" id="source"]
scenes/01/display_placeholder = true
scenes/1/display_placeholder = false
${lastWrite}
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("source")`);
      return loaded(snapshots.current().read(nodeReference('SubResource("ts")', tables), TILE_SET));
    };

    const lastWrite = 'scenes/01/display_placeholder = true';
    const before = read(lastWrite);
    expect(sceneSummary(before)?.displayPlaceholder).toBe(true);
    expect(read(lastWrite)).toBe(before);

    const after = read('');
    expect(sceneSummary(after)?.displayPlaceholder).toBe(false);
    expect(read('')).toBe(after);
  });

  it('casts the last scene flag from its authored Variant', () => {
    const scene = `[sub_resource type="TileSetScenesCollectionSource" id="source"]
scenes/01/display_placeholder = "on"
scenes/1/display_placeholder = true
scenes/01/display_placeholder = "on"
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("source")`;
    const model = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} }));
    expect(sceneSummary(model)?.displayPlaceholder).toBe(true);
  });

  it('checks a resource-valued scene flag again when its declaration changes', () => {
    const snapshots = loaderSnapshots(loaderServing());
    const read = (flagResource: string) => {
      snapshots.restart();
      const tables = sceneTables(`${flagResource}
[sub_resource type="TileSetScenesCollectionSource" id="source"]
scenes/1/display_placeholder = SubResource("flag")
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("source")`);
      return loaded(snapshots.current().read(nodeReference('SubResource("ts")', tables), TILE_SET));
    };

    const declaration = '[sub_resource type="Resource" id="flag"]';
    const before = read(declaration);
    expect(sceneSummary(before)?.displayPlaceholder).toBe(true);
    expect(read(declaration)).toBe(before);
    const after = read('');
    expect(sceneSummary(after)?.displayPlaceholder).toBe(false);
    expect(read('')).toBe(after);
  });
});

describe('animated atlas tile placement', () => {
  it.each([
    [
      'repeated frame count',
      `0:0/animation_frames_count = 1
0:0/animation_frames_count = 2
1:0/size_in_atlas = Vector2i(2, 1)
2:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '2:0': [1, 1] },
    ],
    [
      'wrapped rows with gaps',
      `0:0/animation_frames_count = 4
0:0/animation_columns = 2
0:0/animation_separation = Vector2i(1, 1)
1:0/size_in_atlas = Vector2i(1, 1)
2:0/size_in_atlas = Vector2i(1, 1)
0:2/size_in_atlas = Vector2i(1, 1)
2:2/size_in_atlas = Vector2i(1, 1)
1:1/size_in_atlas = Vector2i(1, 1)
3:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '1:0': [1, 1], '1:1': [1, 1], '3:0': [1, 1] },
    ],
    [
      'refused rewrap and out-of-bounds separation',
      `0:0/animation_frames_count = 2
0:1/size_in_atlas = Vector2i(1, 1)
0:0/animation_columns = 1
0:0/animation_separation = Vector2i(8, 0)
1:0/size_in_atlas = Vector2i(1, 1)
2:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '0:1': [1, 1], '2:0': [1, 1] },
    ],
    [
      'shrink releases cells',
      `0:0/animation_frames_count = 3
0:0/animation_frames_count = 1
1:0/size_in_atlas = Vector2i(2, 1)
2:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '1:0': [2, 1] },
    ],
    [
      'duration grows the frame count',
      `0:0/animation_frame_+2/duration = 0.5
2:0/size_in_atlas = Vector2i(1, 1)
3:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '3:0': [1, 1] },
    ],
    [
      'animated resize checks every frame',
      `0:0/animation_frames_count = 2
3:0/size_in_atlas = Vector2i(1, 1)
0:0/size_in_atlas = Vector2i(2, 1)
1:0/size_in_atlas = Vector2i(1, 1)
2:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '2:0': [1, 1], '3:0': [1, 1] },
    ],
    [
      'animated resize updates spacing',
      `0:0/animation_columns = 1
0:0/animation_frames_count = 2
0:0/size_in_atlas = Vector2i(2, 2)
1:3/size_in_atlas = Vector2i(1, 1)
2:1/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [2, 2], '2:1': [1, 1] },
    ],
    [
      'invalid animation setters and final partial row',
      `0:0/animation_columns = 2
0:0/animation_frames_count = 3
0:0/animation_frames_count = 0
0:0/animation_columns = -1
0:0/animation_separation = Vector2i(-1, 0)
1:0/size_in_atlas = Vector2i(1, 1)
0:1/size_in_atlas = Vector2i(1, 1)
1:1/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '1:1': [1, 1] },
    ],
    [
      'two animated tiles with intersecting bounds',
      `0:0/animation_separation = Vector2i(1, 0)
0:0/animation_columns = 2
0:0/animation_frames_count = 4
1:0/animation_columns = 1
1:0/animation_frames_count = 2
1:0/animation_columns = 0
1:1/size_in_atlas = Vector2i(1, 1)
2:0/size_in_atlas = Vector2i(1, 1)
3:0/size_in_atlas = Vector2i(1, 1)`,
      { '0:0': [1, 1], '1:0': [1, 1], '3:0': [1, 1] },
    ],
  ])('%s', (_name, writes, expected) => {
    const scene = `[sub_resource type="GradientTexture2D" id="tex"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("tex")
texture_region_size = Vector2i(8, 8)
${writes}
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
    const tiles = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} })).sources.get(0)!.tiles;
    expect(
      Object.fromEntries(
        [...tiles].map(([coords, { sizeInAtlas }]) => [coords, [sizeInAtlas.x, sizeInAtlas.y]])
      )
    ).toEqual(expected);
  });
});

describe('atlas writes with unavailable texture dimensions', () => {
  const unknown = 'texture = SubResource("camera")';
  const known = 'texture = SubResource("known")';
  const early = '0:0/size_in_atlas = Vector2i(2, 1)';
  const later = '1:0/size_in_atlas = Vector2i(2, 1)';

  it.each([
    [
      [unknown, early, known, later, '2:0/size_in_atlas = Vector2i(1, 1)'],
      ['0:0', '1:0'],
    ],
    [[unknown, early, later], ['0:0', '1:0'], ['0:0']],
    [
      [unknown, '0:0/size_in_atlas = Vector2i(9, 1)', later],
      ['0:0', '1:0'],
      ['0:0', '1:0'],
    ],
    [
      [
        known,
        early,
        unknown,
        '0:0/size_in_atlas = Vector2i(4, 1)',
        known,
        later,
        '3:0/size_in_atlas = Vector2i(1, 1)',
      ],
      ['0:0', '3:0'],
    ],
  ])(
    'keeps possible placements until the texture size is known: %j',
    (writes, possible, expected = possible) => {
      const scene = `[sub_resource type="CameraTexture" id="camera"]
camera_feed_id = 7
[sub_resource type="GradientTexture2D" id="known"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture_region_size = Vector2i(8, 8)
${writes.join('\n')}
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`;
      const atlas = loaded(readTileSet({ scene, ref: 'SubResource("ts")', files: {} })).sources.get(0)!;
      expect([...atlas.tiles.keys()]).toEqual(possible);
      expect([...atlasAtSize(atlas, { width: 64, height: 64 }).tiles.keys()]).toEqual(expected);
    }
  );
});

describe('a TileSet', () => {
  const read = (body: string) =>
    loaded(
      readTileSet({
        scene: `[sub_resource type="TileSet" id="ts"]\n${body}`,
        ref: 'SubResource("ts")',
        files: {},
      })
    );

  it('clips no tile UV by default', () => {
    expect(read('tile_size = Vector2i(16, 16)').usesUvClipping).toBe(false);
  });

  it('clips each tile UV to its region with uv_clipping', () => {
    expect(read('uv_clipping = true').usesUvClipping).toBe(true);
  });
});
