import { describe, expect, it } from 'vitest';
import {
  layerOf,
  layerScene,
  shapeItems,
  worldPositionOf,
  type LayerOptions,
} from './collisionShapes/shapeItems.testkit';
import { YSortedLayerParts } from './TileGroupRenderer';

const Y_SORTED = 'y_sort_enabled = true';

function itemsOf(options: LayerOptions) {
  const scene = layerScene(options);
  return shapeItems(scene, <YSortedLayerParts node={layerOf(scene)} />);
}

describe('YSortedLayerParts', () => {
  it('draws the collision shapes in the frame of the layer', async () => {
    const [item] = await itemsOf({ layer: Y_SORTED });
    expect(worldPositionOf(item!)).toEqual({ x: 8, y: -8 });
  });

  it('draws nothing for a hidden layer', async () => {
    expect(await itemsOf({ layer: `${Y_SORTED}\nvisible = false` })).toHaveLength(0);
  });

  it('draws no shapes for a layer without a TileSet', async () => {
    expect(await itemsOf({ layer: `${Y_SORTED}\ntile_set = null` })).toHaveLength(0);
  });
});
