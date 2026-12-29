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

interface PhysicsLayer {
  linearVelocity: Vector2;
  angularVelocity: number;
  polygons: Map<number, LayerPolygon>;
}

/** A tile's collision polygons from the leaves of its `TileData`, by physics layer, then by polygon. */
// tile_set.cpp:6761-6815
export function decodeTileCollisionPolygons(
  leaves: Iterable<readonly [leaf: string, written: { readonly value: string }]>,
  reading: VariantReading
): TileCollisionPolygon[] {
  const layers = new Map<number, PhysicsLayer>();
  for (const [leaf, { value }] of leaves) {
    const match = PHYSICS_LEAF_RE.exec(leaf);
    if (!match) continue;
    const [, layerText, layerLeaf, polygonText, polygonLeaf] = match;
    const layerIndex = stringToInt(layerText!);
    const polygonIndex = polygonText === undefined ? 0 : stringToInt(polygonText);
    if (layerIndex < 0 || polygonIndex < 0) continue;
    const layer = valueAt(layers, layerIndex, newPhysicsLayer);
    if (layerLeaf) writeLayerLeaf(layer, layerLeaf, value);
    else writePolygonLeaf(valueAt(layer.polygons, polygonIndex, newPolygon), polygonLeaf!, value, reading);
  }
  return inIndexOrder(layers).flatMap(([physicsLayer, { polygons, ...velocities }]) =>
    inIndexOrder(polygons).map(([, polygon]) => ({ physicsLayer, ...velocities, ...polygon }))
  );
}

const newPhysicsLayer = (): PhysicsLayer => ({
  linearVelocity: { x: 0, y: 0 },
  angularVelocity: 0,
  polygons: new Map(),
});

// tile_set.h:871
const newPolygon = (): LayerPolygon => ({ points: [], isOneWay: false, oneWayMargin: 1 });

function writeLayerLeaf(layer: PhysicsLayer, leaf: string, value: string): void {
  if (leaf === 'linear_velocity') {
    layer.linearVelocity = realVec2Or(value, layer.linearVelocity, `[TileSet] ${leaf}`);
  } else if (leaf === 'angular_velocity') {
    layer.angularVelocity = storedReal(fileFloatArgument(value) ?? layer.angularVelocity);
  } else {
    trimPolygons(layer.polygons, intVariant(value));
  }
}

// tile_set.cpp:6372
function trimPolygons(polygons: PhysicsLayer['polygons'], count: number | undefined): void {
  if (count === undefined || count < 0) return;
  for (const index of polygons.keys()) if (index >= count) polygons.delete(index);
}

function writePolygonLeaf(polygon: LayerPolygon, leaf: string, value: string, reading: VariantReading): void {
  if (leaf === 'one_way') polygon.isOneWay = fileBoolArgument(value, reading);
  else if (leaf === 'one_way_margin') {
    polygon.oneWayMargin = storedReal(fileFloatArgument(value) ?? polygon.oneWayMargin);
  } else polygon.points = polygonPoints(value);
}

function polygonPoints(value: string): Vector2[] {
  try {
    const points = vector2Elements(parsePackedVector2Array(value));
    // tile_set.cpp:6402
    return points.length < 3 ? [] : points;
  } catch (error) {
    warn(`[TileSet] expected the points of a collision polygon, got ${value}: ${error}`);
    return [];
  }
}

function valueAt<T>(map: Map<number, T>, index: number, make: () => T): T {
  let value = map.get(index);
  if (value === undefined) map.set(index, (value = make()));
  return value;
}

const inIndexOrder = <T>(map: ReadonlyMap<number, T>): [number, T][] => [...map].sort(([a], [b]) => a - b);
