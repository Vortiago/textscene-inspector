import { describe, expect, it } from 'vitest';
import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
import type { TileSetStatus } from '../../../../../r3f/useTileSetModel';
import type { TileMapLayerProperties } from '../types';
import { layerOf, layerScene, shapeItems, worldPositionOf } from './shapeItems.testkit';
import { TileCollisionShapes } from './TileCollisionShapes';

interface Shown {
  layer?: string;
  collisions?: boolean;
  status?: TileSetStatus;
}

function itemsOf({ layer, collisions, status = 'loaded' }: Shown) {
  const scene = layerScene({ layer });
  const node = layerOf(scene);
  const { tile_set } = node.properties as TileMapLayerProperties;
  const model = tileSetInScene(tile_set!, scene.internalResources, scene.externalResources);
  return shapeItems(scene, <TileCollisionShapes node={node} model={model} status={status} />, { collisions });
}

describe('TileCollisionShapes', () => {
  it('draws at the first cell of the debug quadrant, in the frame it sits in', async () => {
    const [item] = await itemsOf({});
    expect(worldPositionOf(item!)).toEqual({ x: 8, y: -8 });
  });

  it.each<[string, Shown, number]>([
    ['the Collisions toggle on', {}, 1],
    ['the toggle off', { collisions: false }, 0],
    ['Force Show, the toggle off', { collisions: false, layer: 'collision_visibility_mode = 1' }, 1],
    ['Force Hide', { layer: 'collision_visibility_mode = 2' }, 0],
    ['collision_enabled off', { layer: 'collision_enabled = false' }, 0],
    ['enabled off', { layer: 'enabled = false' }, 0],
    ['no cells', { layer: 'tile_map_data = PackedByteArray()' }, 0],
    ['a TileSet that failed to load', { status: 'unavailable' }, 0],
  ])('makes the canvas items for %s', async (_name, shown, count) => {
    expect(await itemsOf(shown)).toHaveLength(count);
  });
});
