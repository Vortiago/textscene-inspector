import type { PlacedCell } from '../../nodes/2d/tiles/shared/tileData';
import type { OccluderPolygon2DData } from '../shapes/occluderpolygon2d/types';
import { OccluderPolygon2DCullMode } from '../../godot/scene/lightOccluder2d';
import {
  TILE_TRANSFORM_FLIP_H,
  TILE_TRANSFORM_FLIP_V,
  TILE_TRANSFORM_TRANSPOSE,
} from '../../godot/scene/tileSet';
import { drawableCells } from './drawableCell';
import { mapToLocalPx } from './tilePlacement';
import type { TileSetModel } from './types';

/** The occluders of each occlusion layer of `cells`, in the layer's frame (`tile_map_layer.cpp:619-698`). */
export function tileLayerOccluders(
  model: TileSetModel,
  cells: readonly PlacedCell[]
): OccluderPolygon2DData[][] {
  const layers = model.occlusionLayers.map((): OccluderPolygon2DData[] => []);
  for (const cell of drawableCells(model, cells)) {
    const origin = mapToLocalPx(model, cell.coords);
    const { occluders } = cell.tileData;
    for (let layer = 0; layer < Math.min(occluders.length, layers.length); layer++) {
      for (const polygon of occluders[layer]!) {
        if (polygon) layers[layer]!.push(placedOccluder(polygon, cell.alternativeId, origin));
      }
    }
  }
  return layers;
}

/** `polygon` at `origin`. Under a cell transform, it is closed and unculled (`tile_set.cpp:6336`). */
function placedOccluder(
  polygon: OccluderPolygon2DData,
  alternativeId: number,
  origin: { x: number; y: number }
): OccluderPolygon2DData {
  const flipH = (alternativeId & TILE_TRANSFORM_FLIP_H) !== 0;
  const flipV = (alternativeId & TILE_TRANSFORM_FLIP_V) !== 0;
  const transpose = (alternativeId & TILE_TRANSFORM_TRANSPOSE) !== 0;
  const points = new Float32Array(polygon.polygon.length);
  for (let at = 0; at < points.length; at += 2) {
    const x = polygon.polygon[transpose ? at + 1 : at]!;
    const y = polygon.polygon[transpose ? at : at + 1]!;
    points[at] = (flipH ? -x : x) + origin.x;
    points[at + 1] = (flipV ? -y : y) + origin.y;
  }
  if (!flipH && !flipV && !transpose) return { ...polygon, polygon: points };
  return { polygon: points, isClosed: true, cullMode: OccluderPolygon2DCullMode.DISABLED };
}
