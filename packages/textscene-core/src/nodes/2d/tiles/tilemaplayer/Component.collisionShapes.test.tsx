import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { NodeDispatcher } from '../../../../r3f/NodeDispatcher';
import {
  layerScene,
  shapeItems,
  worldPositionOf,
  type LayerOptions,
} from './collisionShapes/shapeItems.testkit';

function itemsOf(options: LayerOptions) {
  const scene = layerScene(options);
  return shapeItems(scene, <NodeDispatcher nodes={scene.nodes} />);
}

const isDrawn = (object: THREE.Object3D | null): boolean =>
  object === null || (object.visible && isDrawn(object.parent));

describe('the collision shapes of a TileMapLayer', () => {
  it.each<[string, LayerOptions]>([
    ['a layer', {}],
    ['a y-sorted layer', { layer: 'y_sort_enabled = true' }],
    [
      'a y-sorted layer of a y-sorted parent',
      { layer: 'y_sort_enabled = true', root: 'y_sort_enabled = true' },
    ],
  ])('draw once for %s, at its cells', async (_name, options) => {
    const items = await itemsOf(options);
    expect(items.map(worldPositionOf)).toEqual([{ x: 108, y: -58 }]);
  });

  it('hide with the layer', async () => {
    const items = await itemsOf({ layer: 'visible = false' });
    expect(items.some(isDrawn)).toBe(false);
  });
});
