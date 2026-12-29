/**
 * The TileSet kinds: a TileSet and each of its sources, from a scene or from a file.
 * `TileSet::_set` adds the source it receives for `sources/<n>` (`tile_set.cpp:3961-3968`), which
 * the loader resolved from either origin, so a reference in a source resolves in the file that
 * holds the source. No THREE.
 */

import { indexedKeyRegex } from '../../godot/classdb/indexedKey.js';
import { familyKeyRegex } from '../../godot/classdb/indexedFamily.js';
import {
  TILE_SET_OCCLUSION_LAYERS,
  TILE_SET_PHYSICS_LAYERS,
} from '../../godot/classdb/handRolledFamilies.js';
import { stringToInt } from '../../godot/string/string.js';
import { warn } from '@textscene/utils/logger';
import { propertyWrites } from '../../parser/overridePropertyWrites.js';
import type { Follow, HeldResource, ResourceKind, UnavailableReason } from '../reading';
import { decodeAtlasSource, decodeTileGrid } from './decode';
import { boolSlotValue } from '../../godot/variant/variantBool.js';
import { decodeSceneCollectionSource } from './sceneCollection';
import type { AtlasSourceModel, SceneCollectionSourceModel, TileOcclusionLayer, TileSetModel } from './types';
import { VARIANT_TYPE } from '../../godot/variant/variantType.js';
import { boolVariant, intVariant, isVariantOf } from './typedVariant';

/** A TileSet source, by its class. */
type TileSetSource =
  | { readonly form: 'atlas'; readonly atlas: AtlasSourceModel }
  | { readonly form: 'scenes'; readonly scenes: SceneCollectionSourceModel };

type SourceDecode = (held: HeldResource, follow: Follow) => TileSetSource;

const SOURCES: Readonly<Record<string, SourceDecode>> = {
  TileSetAtlasSource: ({ properties }, follow) => ({
    form: 'atlas',
    atlas: decodeAtlasSource(properties, follow),
  }),
  TileSetScenesCollectionSource: ({ properties }, follow) => ({
    form: 'scenes',
    scenes: decodeSceneCollectionSource(properties, follow),
  }),
};

/** A TileSetAtlasSource or a TileSetScenesCollectionSource. Another class answers `wrong-type`. */
const TILE_SET_SOURCE: ResourceKind<TileSetSource> = {
  name: 'TileSetSource',
  accepts: (type) => Object.hasOwn(SOURCES, type),
  decode: (held, follow) => SOURCES[held.type]!(held, follow),
};

export const TILE_SET: ResourceKind<TileSetModel> = {
  name: 'TileSet',
  accepts: (type) => type === 'TileSet',
  decode: ({ properties }, follow) => ({
    ...decodeTileGrid(properties),
    usesUvClipping: boolSlotValue(properties.uv_clipping) === true,
    ...decodeSources(properties, follow),
    occlusionLayers: decodeOcclusionLayers(properties),
    physicsLayerCount: decodePhysicsLayerCount(properties),
  }),
};

const OCCLUSION_LAYER_KEY_RE = familyKeyRegex(TILE_SET_OCCLUSION_LAYERS, '/(light_mask|sdf_collision)$');

/** Each `occlusion_layer_N`, made by its first write, as in `TileSet::_set` (`tile_set.cpp:3839-3858`). */
function decodeOcclusionLayers(properties: Readonly<Record<string, string>>): TileOcclusionLayer[] {
  const layers: TileOcclusionLayer[] = [];
  for (const [key, value] of propertyWrites(properties)) {
    const match = OCCLUSION_LAYER_KEY_RE.exec(key);
    if (!match) continue;
    const index = stringToInt(match[1]!);
    const lightMask = match[2] === 'light_mask' ? intVariant(value) : undefined;
    const sdfCollision = match[2] === 'sdf_collision' ? boolVariant(value) : undefined;
    // `_set` refuses a value of another type before it adds a layer (`:3844`, `:3851`).
    if (index < 0 || (lightMask === undefined && sdfCollision === undefined)) continue;
    while (layers.length <= index) layers.push({ lightMask: 1, sdfCollision: false });
    const layer = layers[index]!;
    if (lightMask !== undefined) layer.lightMask = lightMask;
    if (sdfCollision !== undefined) layer.sdfCollision = sdfCollision;
  }
  return layers;
}

const PHYSICS_LAYER_KEY_RE = familyKeyRegex(
  TILE_SET_PHYSICS_LAYERS,
  '/(collision_layer|collision_mask|collision_priority|physics_material)$'
);
const PHYSICS_LAYER_LEAF_TYPES: Readonly<Record<string, number>> = {
  collision_layer: VARIANT_TYPE.INT,
  collision_mask: VARIANT_TYPE.INT,
  collision_priority: VARIANT_TYPE.FLOAT,
};

// tile_set.cpp:3859-3890
function decodePhysicsLayerCount(properties: Readonly<Record<string, string>>): number {
  let count = 0;
  for (const [key, value] of propertyWrites(properties)) {
    const match = PHYSICS_LAYER_KEY_RE.exec(key);
    if (!match) continue;
    const type = PHYSICS_LAYER_LEAF_TYPES[match[2]!];
    if (type === undefined || isVariantOf(value, type)) count = Math.max(count, stringToInt(match[1]!) + 1);
  }
  return count;
}

/**
 * `TileSet::_set` gates the source id on `components[1].is_valid_int()`
 * (tile_set.cpp:3961), which skips ONE leading sign (ustring.cpp:4752), so
 * `sources/+3` is source 3. The id is `to_int()` stored in an `int` (:3963).
 */
const SOURCE_KEY_RE = indexedKeyRegex('^sources/(#)$', 'is_valid_int');

function decodeSources(
  properties: Readonly<Record<string, string>>,
  follow: Follow
): Pick<TileSetModel, 'sources' | 'sceneSources'> {
  const sources = new Map<number, AtlasSourceModel>();
  const sceneSources = new Map<number, SceneCollectionSourceModel>();
  for (const [id, { key, ref }] of finalSourceWrites(properties)) {
    const read = follow.read(TILE_SET_SOURCE, ref);
    if (read.status === 'loaded') {
      if (read.value.form === 'atlas') sources.set(id, read.value.atlas);
      else sceneSources.set(id, read.value.scenes);
    } else if (read.status === 'unavailable')
      warn(`[TileSet] source ${key}: ${UNREAD_REASONS[read.reason]} "${ref}", skipped`);
  }
  return { sources, sceneSources };
}

/** Why a source did not load, as a warning names it. */
const UNREAD_REASONS: Readonly<Record<UnavailableReason, string>> = {
  // TileSetSource is abstract (`register_scene_types.cpp:944`), so this is a resource of another class,
  // which casts to a null source that `add_source` refuses (`tile_set.cpp:477`).
  'wrong-type': 'resource that is no TileSetSource',
  'unknown-id': 'unresolvable reference',
  'missing-file': 'missing file',
  cycle: 'cyclic reference',
  undecodable: 'undecodable source',
};

interface WrittenSource {
  key: string;
  ref: string;
}

function finalSourceWrites(properties: Readonly<Record<string, string>>): Map<number, WrittenSource> {
  const sources = new Map<number, WrittenSource>();
  for (const [key, ref] of propertyWrites(properties)) {
    const match = SOURCE_KEY_RE.exec(key);
    if (!match) continue;
    const id = stringToInt(match[1]!);
    // `add_source` re-seats -1 at the auto-assigned `next_source_id` (tile_set.cpp:481)
    // and refuses anything below (:479). The landing id depends on every other
    // source, so the source is dropped, not misplaced.
    if (id < 0) {
      warn(`[TileSet] source ${key}: Godot re-assigns a negative source id, skipped`);
      continue;
    }
    // An invalid last reference still clears the existing source (tile_set.cpp:3965-3968).
    sources.set(id, { key, ref });
  }
  return sources;
}
