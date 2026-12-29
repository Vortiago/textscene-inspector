import { describe, expect, it, vi } from 'vitest';
import { geometryPrimitive } from '../../../../../resources/meshes/godotSurface';
import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../../../physics/shared/debugColor';
import type { TileMapLayerProperties } from '../types';
import { collisionDrawings } from './collisionDrawings';
import { layerOf, layerScene } from './shapeItems.testkit';

function drawingsOf(cellCount: number) {
  const scene = layerScene();
  const { tile_set, cells } = layerOf(scene).properties as TileMapLayerProperties;
  const model = tileSetInScene(tile_set!, scene.internalResources, scene.externalResources)!;
  return collisionDrawings(model, cells!.slice(0, cellCount), 16, DEFAULT_COLLISION_DEBUG_COLOR);
}

describe('collisionDrawings', () => {
  it('draws the faces of a quadrant before its lines, both with no texture', () => {
    const [{ surfaces }] = drawingsOf(2).drawings as [ReturnType<typeof drawingsOf>['drawings'][number]];
    expect(surfaces.map(({ geometry }) => geometryPrimitive(geometry))).toEqual(['triangles', 'lines']);
    expect(surfaces.every(({ isUntextured }) => isUntextured)).toBe(true);
  });

  it('draws nothing for no cells', () => {
    expect(drawingsOf(0).drawings).toEqual([]);
  });

  it('disposes each geometry it made', () => {
    const shapes = drawingsOf(1);
    const onDispose = vi.fn();
    for (const { surfaces } of shapes.drawings) {
      for (const { geometry } of surfaces) geometry.addEventListener('dispose', onDispose);
    }
    shapes.dispose();
    expect(onDispose).toHaveBeenCalledTimes(2);
  });
});
