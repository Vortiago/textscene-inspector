/**
 * The decode of a `TileSetScenesCollectionSource`: each scene tile's scene file and
 * `display_placeholder`. A value that names no PackedScene gives the tile no scene, as the property
 * takes a PackedScene. Part of the TileSet slice's decode (ADR-0031).
 */

import { indexedKeyRegex } from '../../godot/classdb/indexedKey.js';
import { stringToInt } from '../../godot/string/string.js';
import { fileBoolArgument } from '../../godot/variant/variantParser.js';
import { propertyWrites } from '../../parser/overridePropertyWrites.js';
import { PACKED_SCENE, type SceneFile } from '../formats/packedscene/kind';
import type { Follow } from '../reading';
import type { SceneCollectionSourceModel, SceneTileModel } from './types';

/** `(next_scene_id % 1073741823) + 1`: the ids wrap at 2 ** 30 (`tile_set.cpp:5741`). */
const MAX_SCENE_ID = 1073741823;

/**
 * `_set` splits the name into at most three parts and gates the id on `is_valid_int()`, which skips
 * one leading sign (`tile_set.cpp:5870-5874`). Any other leaf sets nothing (`:5892`).
 */
const SCENE_KEY_RE = indexedKeyRegex('^scenes/(#)/(scene|display_placeholder)$', 'is_valid_int');

/** A `TileSetScenesCollectionSource` from its properties. Each scene resolves in the file that holds the source. */
export function decodeSceneCollectionSource(
  properties: Readonly<Record<string, string>>,
  follow: Follow
): SceneCollectionSourceModel {
  const scenes = new Map<number, SceneTileModel>();
  const writtenScenes = new Map<SceneTileModel, string>();
  // `next_scene_id`, advanced past the taken ids after each created tile (`tile_set.cpp:5739-5743`).
  let nextSceneId = 1;
  const createTile = (id: number): SceneTileModel => {
    // `create_scene_tile` takes the override only from 0 up and otherwise `next_scene_id` (`:5781-5783`).
    const newId = id >= 0 ? id : nextSceneId;
    const tile = { scene: null, displayPlaceholder: false };
    scenes.set(newId, tile);
    while (scenes.has(nextSceneId)) nextSceneId = (nextSceneId % MAX_SCENE_ID) + 1;
    return tile;
  };
  for (const [key, value] of propertyWrites(properties)) {
    const match = SCENE_KEY_RE.exec(key);
    if (!match) continue;
    const sceneId = stringToInt(match[1]!);
    const tile = scenes.get(sceneId) ?? createTile(sceneId);
    if (match[2] === 'scene') writtenScenes.set(tile, value);
    // A negative id allocates a tile but cannot set its flag (tile_set.cpp:5844-5845).
    else if (sceneId >= 0) tile.displayPlaceholder = fileBoolArgument(value, follow.variantReading);
  }

  // Resolving the surviving references keeps overwritten pending files out of the decode.
  const sceneByValue = new Map<string, SceneFile | null>();
  for (const [tile, ref] of writtenScenes) {
    let scene = sceneByValue.get(ref);
    if (scene === undefined) {
      scene = follow.read(PACKED_SCENE, ref).value;
      sceneByValue.set(ref, scene);
    }
    tile.scene = scene;
  }
  return { scenes };
}
