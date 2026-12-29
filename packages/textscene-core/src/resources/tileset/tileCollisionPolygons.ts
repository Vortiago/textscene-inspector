import { warn } from '@textscene/utils/logger';
import { indexedKeyRegex } from '../../godot/classdb/indexedKey.js';
import { storedReal } from '../../godot/math/real.js';
import type { Vector2 } from '../../godot/math/vector.js';
import { stringToInt } from '../../godot/string/string.js';
import type { VariantReading } from '../../godot/variant/strToVar.js';
import { fileBoolArgument, fileFloatArgument } from '../../godot/variant/variantParser.js';
import { realVec2Or } from '../../parser/valueParsers';
import { parsePackedVector2Array, vector2Elements } from '../shapes/packedArray';
import type { TileCollisionPolygon } from './types';
import { intVariant } from './typedVariant';

const PHYSICS_LEAF_RE = indexedKeyRegex(
  '^physics_layer_(#)/(?:(linear_velocity|angular_velocity|polygons_count)|polygon_(#)/(points|one_way|one_way_margin))$',
  'is_valid_int'
);

type LayerPolygon = Pick<TileCollisionPolygon, 'points' | 'isOneWay' | 'oneWayMargin'>;

interface WrittenLeaf {
  /** The whole key, for a warning to name. */
  readonly key: string;
  readonly value: string;
}

interface PhysicsLayer {
  linearVelocity: Vector2;
  angularVelocity: number;
  polygons: Map<number, LayerPolygon>;
  /** One past the highest polygon index, or a larger `polygons_count`. */
  polygonCount: number;
}

/** A tile's collision polygons from the leaves of its `TileData`, by physics layer, then by polygon. */
// tile_set.cpp:6761-6815
export function decodeTileCollisionPolygons(
  leaves: Iterable<readonly [leaf: string, written: WrittenLeaf]>,
  reading: VariantReading
): TileCollisionPolygon[] {
  const layers = new Map<number, PhysicsLayer>();
  for (const [leaf, written] of leaves) {
    const match = PHYSICS_LEAF_RE.exec(leaf);
    if (!match) continue;
    const [, layerText, layerLeaf, polygonText, polygonLeaf] = match;
    const layerIndex = stringToInt(layerText!);
    const polygonIndex = polygonText === undefined ? 0 : stringToInt(polygonText);
    if (layerIndex < 0 || polygonIndex < 0) continue;
    const layer = valueAt(layers, layerIndex, newPhysicsLayer);
    if (layerLeaf) writeLayerLeaf(layer, layerLeaf, written);
    else {
      layer.polygonCount = Math.max(layer.polygonCount, polygonIndex + 1);
      writePolygonLeaf(valueAt(layer.polygons, polygonIndex, newPolygon), polygonLeaf!, written, reading);
    }
  }
  return inIndexOrder(layers).flatMap(([physicsLayer, layer]) => {
    const { linearVelocity, angularVelocity } = layer;
    return layerPolygons(layer).map((polygon) => ({
      physicsLayer,
      linearVelocity,
      angularVelocity,
      ...polygon,
    }));
  });
}

/** The polygons by index. One empty polygon stands for all that the file leaves out: they share a body. */
function layerPolygons({ polygons, polygonCount }: PhysicsLayer): LayerPolygon[] {
  let firstGap = 0;
  while (polygons.has(firstGap)) firstGap++;
  if (firstGap < polygonCount) polygons.set(firstGap, newPolygon());
  return inIndexOrder(polygons).map(([, polygon]) => polygon);
}

const newPhysicsLayer = (): PhysicsLayer => ({
  linearVelocity: { x: 0, y: 0 },
  angularVelocity: 0,
  polygons: new Map(),
  polygonCount: 0,
});

// tile_set.h:871
const newPolygon = (): LayerPolygon => ({ points: [], isOneWay: false, oneWayMargin: 1 });

function writeLayerLeaf(layer: PhysicsLayer, leaf: string, { key, value }: WrittenLeaf): void {
  if (leaf === 'linear_velocity') {
    layer.linearVelocity = realVec2Or(value, layer.linearVelocity, `[TileSet] ${key}`);
  } else if (leaf === 'angular_velocity') {
    layer.angularVelocity = storedReal(fileFloatArgument(value) ?? layer.angularVelocity);
  } else {
    resizePolygons(layer, intVariant(value));
  }
}

// tile_set.cpp:6372
function resizePolygons(layer: PhysicsLayer, count: number | undefined): void {
  if (count === undefined || count < 0) return;
  layer.polygonCount = count;
  for (const index of layer.polygons.keys()) if (index >= count) layer.polygons.delete(index);
}

function writePolygonLeaf(
  polygon: LayerPolygon,
  leaf: string,
  written: WrittenLeaf,
  reading: VariantReading
): void {
  const { value } = written;
  if (leaf === 'one_way') polygon.isOneWay = fileBoolArgument(value, reading);
  else if (leaf === 'one_way_margin') {
    polygon.oneWayMargin = storedReal(fileFloatArgument(value) ?? polygon.oneWayMargin);
  } else polygon.points = polygonPoints(written) ?? polygon.points;
}

/** Nothing for one or two points, which the setter refuses. */
// tile_set.cpp:6402
function polygonPoints({ key, value }: WrittenLeaf): Vector2[] | undefined {
  try {
    const points = vector2Elements(parsePackedVector2Array(value));
    return points.length === 0 || points.length >= 3 ? points : undefined;
  } catch (error) {
    warn(`[TileSet] ${key}: expected the points of a collision polygon, got ${value}: ${error}`);
    return [];
  }
}

function valueAt<T>(map: Map<number, T>, index: number, make: () => T): T {
  let value = map.get(index);
  if (value === undefined) map.set(index, (value = make()));
  return value;
}

const inIndexOrder = <T>(map: ReadonlyMap<number, T>): [number, T][] => [...map].sort(([a], [b]) => a - b);
