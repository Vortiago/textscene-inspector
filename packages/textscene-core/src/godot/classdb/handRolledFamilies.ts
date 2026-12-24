import { defineIndexedFamily } from './indexedFamily.js';

/** Parsed at soft_body_3d.cpp:137. The setter refuses an index past the length of `pinned_points`. */
export const SOFT_BODY_3D_ATTACHMENTS = defineIndexedFamily({
  owner: 'SoftBody3D',
  prefix: 'attachments/',
  indexParse: 'to_int',
  countKey: { key: null, cite: 'soft_body_3d.cpp:178' },
  outOfBounds: { policy: 'dropped', at: 'soft_body_3d.cpp:222' },
});

/** Parsed at graph_node.cpp:45. `slot_table` is a map, so `_set` takes or makes any slot. */
export const GRAPH_NODE_SLOTS = defineIndexedFamily({
  owner: 'GraphNode',
  prefix: 'slot/',
  indexParse: 'to_int',
  countKey: { key: null, cite: 'graph_node.cpp:130' },
  outOfBounds: { policy: 'assigned', at: 'graph_node.cpp:49' },
});

/** Parsed at tile_set.cpp:3839. */
export const TILE_SET_OCCLUSION_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'occlusion_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4370' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3845' },
});

/** Parsed at tile_set.cpp:3859. */
export const TILE_SET_PHYSICS_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'physics_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4373' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3865' },
});

/** Parsed at tile_set.cpp:3893. */
export const TILE_SET_TERRAIN_SETS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'terrain_set_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4374' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3899' },
});

/** Parsed at tile_set.cpp:3928. */
export const TILE_SET_NAVIGATION_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'navigation_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4376' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3935' },
});

/** Parsed at tile_set.cpp:3942. */
export const TILE_SET_CUSTOM_DATA_LAYERS = defineIndexedFamily({
  owner: 'TileSet',
  prefix: 'custom_data_layer_',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:4378' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:3948' },
});

/** Parsed at tile_set.cpp:5873. `_set` creates a missing scene tile at the written id. */
export const TILE_SET_SCENE_TILES = defineIndexedFamily({
  owner: 'TileSetScenesCollectionSource',
  prefix: 'scenes/',
  indexParse: 'is_valid_int',
  countKey: { key: null, cite: 'tile_set.cpp:5911' },
  outOfBounds: { policy: 'assigned', at: 'tile_set.cpp:5879' },
});

/** Parsed at mesh_library.cpp:40. `item_map` is a map, so `_set` creates a missing item. */
export const MESH_LIBRARY_ITEMS = defineIndexedFamily({
  owner: 'MeshLibrary',
  prefix: 'item/',
  indexParse: 'to_int',
  countKey: { key: null, cite: 'mesh_library.cpp:143' },
  outOfBounds: { policy: 'assigned', at: 'mesh_library.cpp:42' },
});

/** Parsed at skin.cpp:94. Each bind setter opens with `ERR_FAIL_INDEX(p_index, bind_count)`. */
export const SKIN_BINDS = defineIndexedFamily({
  owner: 'Skin',
  prefix: 'bind/',
  indexParse: 'to_int',
  // skin.cpp:34
  countKey: { key: 'bind_count' },
  outOfBounds: { policy: 'dropped', at: 'skin.cpp:56' },
});

/** Parsed at skeleton_modification_2d_ccdik.cpp:38. `_set` refuses an index past the chain. */
export const SKELETON_MODIFICATION_2D_CCDIK_JOINTS = defineIndexedFamily({
  owner: 'SkeletonModification2DCCDIK',
  prefix: 'joint_data/',
  indexParse: 'to_int',
  // cowdata.h:396
  countKey: { key: 'ccdik_data_chain_length' },
  outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_ccdik.cpp:40' },
});

/** Parsed at skeleton_modification_2d_fabrik.cpp:38. `_set` refuses an index past the chain. */
export const SKELETON_MODIFICATION_2D_FABRIK_JOINTS = defineIndexedFamily({
  owner: 'SkeletonModification2DFABRIK',
  prefix: 'joint_data/',
  indexParse: 'to_int',
  // cowdata.h:396
  countKey: { key: 'fabrik_data_chain_length' },
  outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_fabrik.cpp:40' },
});

/** Parsed at skeleton_modification_2d_jiggle.cpp:40. `_set` refuses an index past the chain. */
export const SKELETON_MODIFICATION_2D_JIGGLE_JOINTS = defineIndexedFamily({
  owner: 'SkeletonModification2DJiggle',
  prefix: 'joint_data/',
  indexParse: 'to_int',
  // skeleton_modification_2d_jiggle.cpp:401
  countKey: { key: 'jiggle_data_chain_length' },
  outOfBounds: { policy: 'dropped', at: 'skeleton_modification_2d_jiggle.cpp:42' },
});
