import { defineIndexedFamily } from './indexedFamily.js';

/** `_set_property_pinned_points_attachment` refuses an index at or past the length of `pinned_points`. */
export const SOFT_BODY_3D_ATTACHMENTS = defineIndexedFamily({
  owner: 'SoftBody3D',
  prefix: 'attachments/',
  indexParse: 'to_int',
  countKey: { key: null, cite: 'soft_body_3d.cpp:222' },
  outOfBounds: { policy: 'dropped', at: 'soft_body_3d.cpp:222' },
});

/** `slot_table` is a map, so `_set` takes or makes any slot. */
export const GRAPH_NODE_SLOTS = defineIndexedFamily({
  owner: 'GraphNode',
  prefix: 'slot/',
  indexParse: 'to_int',
  countKey: { key: null, cite: 'graph_node.cpp:130' },
  outOfBounds: { policy: 'assigned', at: 'graph_node.cpp:49' },
});

/** `_set` adds layers until the index exists. */
export const TILE_MAP_LAYERS = defineIndexedFamily({
  owner: 'TileMap',
  prefix: 'layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_map.cpp:1003' },
  outOfBounds: { policy: 'assigned', at: 'tile_map.cpp:701' },
});

export const TILE_SET_OCCLUSION_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'occlusion_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4370' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3845' },
});

export const TILE_SET_PHYSICS_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'physics_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4373' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3865' },
});

export const TILE_SET_TERRAIN_SETS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'terrain_set_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4374' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3899' },
});

export const TILE_SET_NAVIGATION_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'navigation_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4376' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3935' },
});

export const TILE_SET_CUSTOM_DATA_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'custom_data_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4378' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3948' },
});

/** `_set` creates a missing scene tile at the written id. */
export const TILE_SET_SCENE_TILES = defineIndexedFamily({
  owner: 'TileSetScenesCollectionSource',
  prefix: 'scenes/',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:5911' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:5879' },
});

/** `item_map` is a map, so `_set` creates a missing item. */
export const MESH_LIBRARY_ITEMS = defineIndexedFamily({
  owner: 'MeshLibrary',
  prefix: 'item/',
  indexParse: 'to_int',
  countKey: { key: null, cite: 'mesh_library.cpp:143' },
  outOfBounds: { policy: 'assigned', at: 'mesh_library.cpp:42' },
});

/** Each bind setter opens with `ERR_FAIL_INDEX(p_index, bind_count)`. */
export const SKIN_BINDS = defineIndexedFamily({
  owner: 'Skin',
  prefix: 'bind/',
  indexParse: 'to_int',
  countKey: { key: 'bind_count' },
  outOfBounds: { policy: 'dropped', at: 'skin.cpp:56' },
});

/** Each `_set` opens with `ERR_FAIL_INDEX_V(which, <chain>.size(), false)`. */
export const SKELETON_MODIFICATION_2D_CCDIK_JOINTS = defineIndexedFamily({
  owner: 'SkeletonModification2DCCDIK',
  prefix: 'joint_data/',
  indexParse: 'to_int',
  countKey: { key: 'ccdik_data_chain_length' },
  outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_ccdik.cpp:40' },
});

export const SKELETON_MODIFICATION_2D_FABRIK_JOINTS = defineIndexedFamily({
  owner: 'SkeletonModification2DFABRIK',
  prefix: 'joint_data/',
  indexParse: 'to_int',
  countKey: { key: 'fabrik_data_chain_length' },
  outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_fabrik.cpp:40' },
});

export const SKELETON_MODIFICATION_2D_JIGGLE_JOINTS = defineIndexedFamily({
  owner: 'SkeletonModification2DJiggle',
  prefix: 'joint_data/',
  indexParse: 'to_int',
  countKey: { key: 'jiggle_data_chain_length' },
  outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_jiggle.cpp:42' },
});
