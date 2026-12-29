import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { geometryPrimitive } from '../../../../../resources/meshes/godotSurface';
import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../../../physics/shared/debugColor';
import type { TileMapLayerProperties } from '../types';
import { collisionDrawings } from './collisionDrawings';
import { crossingBars, solidCell, tileSetOfPolygons } from './costlyPolygons.testkit';
import { layerOf, layerScene } from './shapeItems.testkit';

function drawingsOf(cellCount: number) {
  const scene = layerScene();
  const { tile_set, cells } = layerOf(scene).properties as TileMapLayerProperties;
  const model = tileSetInScene(tile_set!, scene.internalResources, scene.externalResources)!;
  const layer = { name: 'Walls', model, cells: cells!.slice(0, cellCount), physicsQuadrantSize: 16 };
  return collisionDrawings(layer, DEFAULT_COLLISION_DEBUG_COLOR);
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

  it('warns once, with the name of the layer, of the bodies it leaves out', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const cells = [solidCell(0, 0), solidCell(16, 0)];
    const layer = {
      name: 'Walls',
      model: tileSetOfPolygons(crossingBars(40)),
      cells,
      physicsQuadrantSize: 16,
    };
    for (const build of [1, 2]) {
      expect(collisionDrawings(layer, DEFAULT_COLLISION_DEBUG_COLOR).drawings, `build ${build}`).toEqual([]);
    }
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/^Tile layer "Walls" draws no collision shapes for 2 of its physics bodies/)],
    ]);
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
