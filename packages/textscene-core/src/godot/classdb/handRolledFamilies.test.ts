import { describe, expect, it } from 'vitest';
import type { IndexedFamily } from './indexedFamily.js';
import * as declarations from './handRolledFamilies.js';

/** The engine lines of each family, read in the Godot 4.6.3 source. */
const ENGINE_ROWS: readonly IndexedFamily[] = [
  {
    owner: 'SoftBody3D',
    prefix: 'attachments/',
    indexParse: 'to_int',
    countKey: { key: null, cite: 'soft_body_3d.cpp:222' },
    outOfBounds: { policy: 'dropped', at: 'soft_body_3d.cpp:222' },
  },
  {
    owner: 'GraphNode',
    prefix: 'slot/',
    indexParse: 'to_int',
    countKey: { key: null, cite: 'graph_node.cpp:130' },
    outOfBounds: { policy: 'assigned', at: 'graph_node.cpp:49' },
  },
  {
    owner: 'TileMap',
    prefix: 'layer_',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_map.cpp:1003' },
    outOfBounds: { policy: 'assigned', at: 'tile_map.cpp:701' },
  },
  {
    owner: 'TileSet',
    prefix: 'occlusion_layer_',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_set.cpp:4370' },
    outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3845' },
  },
  {
    owner: 'TileSet',
    prefix: 'physics_layer_',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_set.cpp:4373' },
    outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3865' },
  },
  {
    owner: 'TileSet',
    prefix: 'terrain_set_',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_set.cpp:4374' },
    outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3899' },
  },
  {
    owner: 'TileSet',
    prefix: 'navigation_layer_',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_set.cpp:4376' },
    outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3935' },
  },
  {
    owner: 'TileSet',
    prefix: 'custom_data_layer_',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_set.cpp:4378' },
    outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3948' },
  },
  {
    owner: 'TileSetScenesCollectionSource',
    prefix: 'scenes/',
    indexParse: 'is_valid_int',
    countKey: { key: null, cite: 'tile_set.cpp:5911' },
    outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:5879' },
  },
  {
    owner: 'MeshLibrary',
    prefix: 'item/',
    indexParse: 'to_int',
    countKey: { key: null, cite: 'mesh_library.cpp:143' },
    outOfBounds: { policy: 'assigned', at: 'mesh_library.cpp:42' },
  },
  {
    owner: 'Skin',
    prefix: 'bind/',
    indexParse: 'to_int',
    countKey: { key: 'bind_count' },
    outOfBounds: { policy: 'dropped', at: 'skin.cpp:56' },
  },
  {
    owner: 'SkeletonModification2DCCDIK',
    prefix: 'joint_data/',
    indexParse: 'to_int',
    countKey: { key: 'ccdik_data_chain_length' },
    outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_ccdik.cpp:40' },
  },
  {
    owner: 'SkeletonModification2DFABRIK',
    prefix: 'joint_data/',
    indexParse: 'to_int',
    countKey: { key: 'fabrik_data_chain_length' },
    outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_fabrik.cpp:40' },
  },
  {
    owner: 'SkeletonModification2DJiggle',
    prefix: 'joint_data/',
    indexParse: 'to_int',
    countKey: { key: 'jiggle_data_chain_length' },
    outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_jiggle.cpp:42' },
  },
];

const declared: IndexedFamily[] = Object.values(declarations);

describe('the hand-rolled indexed families', () => {
  it.each(ENGINE_ROWS)('declares $owner $prefix as the engine states it', (row) => {
    expect(declared).toContainEqual(row);
  });

  it('declares no family the engine table leaves out', () => {
    expect(declared).toHaveLength(ENGINE_ROWS.length);
  });

  it('declares each family once per owner and prefix', () => {
    const identities = declared.map((family) => `${family.owner} ${family.prefix}`);
    expect(new Set(identities).size).toBe(declared.length);
  });
});
