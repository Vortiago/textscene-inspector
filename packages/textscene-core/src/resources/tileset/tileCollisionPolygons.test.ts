import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { SECTION_READING } from '../../godot/variant/tagReader';
import { decodeTileCollisionPolygons } from './tileCollisionPolygons';

const TRIANGLE = 'PackedVector2Array(-16, 16, 16, -16, 16, 16)';
const TRIANGLE_POINTS = [
  { x: -16, y: 16 },
  { x: 16, y: -16 },
  { x: 16, y: 16 },
];
const DEFAULTS = {
  physicsLayer: 0,
  linearVelocity: { x: 0, y: 0 },
  angularVelocity: 0,
  isOneWay: false,
  oneWayMargin: 1,
};

beforeEach(() => vi.spyOn(logger, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

const decode = (leaves: Record<string, string>) =>
  decodeTileCollisionPolygons(
    Object.entries(leaves).map(([leaf, value]) => [leaf, { key: `0:0/0/${leaf}`, value }]),
    SECTION_READING
  );

describe('decodeTileCollisionPolygons', () => {
  it('gives none where the file writes none', () => {
    expect(decode({})).toEqual([]);
  });

  it('reads the points, with the defaults for the rest', () => {
    expect(decode({ 'physics_layer_0/polygon_0/points': TRIANGLE })).toEqual([
      { ...DEFAULTS, points: TRIANGLE_POINTS },
    ]);
  });

  it('reads one_way and one_way_margin', () => {
    const [polygon] = decode({
      'physics_layer_0/polygon_0/points': TRIANGLE,
      'physics_layer_0/polygon_0/one_way': 'true',
      'physics_layer_0/polygon_0/one_way_margin': '2.5',
    });
    expect(polygon).toMatchObject({ isOneWay: true, oneWayMargin: 2.5 });
  });

  it('gives each polygon the velocities of its physics layer', () => {
    const polygons = decode({
      'physics_layer_1/linear_velocity': 'Vector2(3, -4)',
      'physics_layer_1/angular_velocity': '0.5',
      'physics_layer_0/polygon_0/points': TRIANGLE,
      'physics_layer_1/polygon_0/points': TRIANGLE,
    });
    expect(polygons).toMatchObject([
      { physicsLayer: 0, linearVelocity: { x: 0, y: 0 }, angularVelocity: 0 },
      { physicsLayer: 1, linearVelocity: { x: 3, y: -4 }, angularVelocity: 0.5 },
    ]);
  });

  it('orders by layer, then by polygon, whatever the order of the file', () => {
    const polygons = decode({
      'physics_layer_1/polygon_0/points': TRIANGLE,
      'physics_layer_0/polygon_1/one_way_margin': '1.0',
      'physics_layer_0/polygon_0/one_way_margin': '0.0',
    });
    expect(polygons.map(({ physicsLayer, oneWayMargin }) => [physicsLayer, oneWayMargin])).toEqual([
      [0, 0],
      [0, 1],
      [1, 1],
    ]);
  });

  it.each([
    ['1', 1],
    ['0', 0],
    ['3', 3],
    // tile_set.cpp:6372
    ['-1', 2],
    // tile_set.cpp:6780
    ['1.0', 2],
  ])('ends at a polygons_count of %s', (count, length) => {
    const polygons = decode({
      'physics_layer_0/polygon_0/points': TRIANGLE,
      'physics_layer_0/polygon_1/points': TRIANGLE,
      'physics_layer_0/polygons_count': count,
    });
    expect(polygons).toHaveLength(length);
  });

  it.each([
    ['two points', 'PackedVector2Array(0, 0, 4, 4)'],
    ['no points', 'PackedVector2Array()'],
    ['an unreadable value', 'PackedVector2Array(0, zero)'],
  ])('gives no points for %s', (_name, points) => {
    expect(decode({ 'physics_layer_0/polygon_0/points': points })).toEqual([{ ...DEFAULTS, points: [] }]);
  });

  it('holds an empty polygon for an index the file leaves out', () => {
    const polygons = decode({ 'physics_layer_0/polygon_2/points': TRIANGLE });
    expect(polygons).toEqual([
      { ...DEFAULTS, points: [] },
      { ...DEFAULTS, points: TRIANGLE_POINTS },
    ]);
  });

  it('clears the points for an empty array', () => {
    const [polygon] = decode({
      'physics_layer_0/polygon_0/points': TRIANGLE,
      'physics_layer_00/polygon_0/points': 'PackedVector2Array()',
    });
    expect(polygon!.points).toEqual([]);
  });

  it('keeps the points before a refused write', () => {
    const [polygon] = decode({
      'physics_layer_0/polygon_0/points': TRIANGLE,
      'physics_layer_00/polygon_0/points': 'PackedVector2Array(0, 0, 4, 4)',
    });
    expect(polygon!.points).toEqual(TRIANGLE_POINTS);
  });

  it('leaves out a negative layer or polygon', () => {
    const polygons = decode({
      'physics_layer_-1/polygon_0/points': TRIANGLE,
      'physics_layer_0/polygon_-1/points': TRIANGLE,
    });
    expect(polygons).toEqual([]);
  });
});
