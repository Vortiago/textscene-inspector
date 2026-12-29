import { describe, expect, it } from 'vitest';
import type { Vector2 } from '../../../../../godot/math/vector';
import { path } from '../../../../../godot/math/clipper/path.testkit';
import { TileLayout, TileOffsetAxis, TileShape } from '../../../../../godot/scene/tileSet';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../../../physics/shared/debugColor';
import { collisionDebugMeshes, type CollisionDebugMesh } from './collisionDebugMeshes';
import type { ConvexPiece, TileCollisionQuadrant } from './tileCollisionBodies';

const GRID = {
  shape: TileShape.TILE_SHAPE_SQUARE,
  layout: TileLayout.TILE_LAYOUT_STACKED,
  offsetAxis: TileOffsetAxis.TILE_OFFSET_AXIS_HORIZONTAL,
  tileSize: { x: 32, y: 32 },
};
const TRIANGLE = path('0,0 32,0 32,32');
const SQUARE = path('0,0 32,0 32,32 0,32');

const quadrantAt = (x: number, y: number, ...bodies: ConvexPiece[][]): TileCollisionQuadrant => ({
  coords: { x, y },
  origin: { x: 32 * x + 16, y: 32 * y + 16 },
  bodies,
  hasRefusedBody: false,
});

const cellAt = (x: number, y: number) => ({
  coords: { x, y },
  sourceId: 0,
  atlasCoords: { x: 0, y: 0 },
  alternativeId: 0,
});

/** The cells are the first one of each quadrant, unless a case gives them. */
const meshesOf = (
  quadrants: TileCollisionQuadrant[],
  quadrantSize = 16,
  cells = quadrants.map(({ coords }) => cellAt(coords.x * quadrantSize, coords.y * quadrantSize))
) => collisionDebugMeshes(GRID, cells, quadrants, quadrantSize, DEFAULT_COLLISION_DEBUG_COLOR);
const bytes = (colors: Float32Array, vertex: number) =>
  [...colors.subarray(vertex * 4, vertex * 4 + 4)].map((channel) => Math.round(channel * 255));
const pairs = (positions: Float32Array): Vector2[] =>
  Array.from({ length: positions.length / 2 }, (_, i) => ({
    x: positions[i * 2]!,
    y: positions[i * 2 + 1]!,
  }));
const only = (meshes: CollisionDebugMesh[]) => {
  expect(meshes).toHaveLength(1);
  return meshes[0]!;
};

describe('collisionDebugMeshes', () => {
  it('fans the faces of a piece from its first corner', () => {
    const { surfaces } = only(meshesOf([quadrantAt(0, 0, [SQUARE])]));
    expect(pairs(surfaces[0]!.faces.positions)).toEqual(SQUARE);
    expect(surfaces[0]!.faces.indices).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('draws the edge from the last corner to the first one first', () => {
    const { surfaces } = only(meshesOf([quadrantAt(0, 0, [TRIANGLE])]));
    expect(pairs(surfaces[0]!.lines.positions)).toEqual(path('32,32 0,0 0,0 32,0 32,0 32,32'));
  });

  it('gives a corner that two bodies share the colour of the first', () => {
    const { surfaces } = only(meshesOf([quadrantAt(0, 0, [TRIANGLE], [SQUARE])]));
    const { positions, colors, indices } = surfaces[0]!.faces;
    expect(pairs(positions)).toEqual(path('0,0 32,0 32,32 0,32'));
    expect(indices).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3]);
    expect(bytes(colors!, 2)).toEqual(bytes(colors!, 0));
    expect(bytes(colors!, 3)).not.toEqual(bytes(colors!, 0));
  });

  it('places the physics quadrants of one debug quadrant relative to its origin', () => {
    const { position, surfaces } = only(meshesOf([quadrantAt(5, 0, [TRIANGLE])], 1));
    expect(position).toEqual({ x: 16, y: 16 });
    expect(pairs(surfaces[0]!.faces.positions)[0]).toEqual({ x: 160, y: 0 });
  });

  it('draws the physics quadrants of a debug quadrant by column, then by row', () => {
    const quadrants = [
      quadrantAt(1, 0, [TRIANGLE]),
      quadrantAt(0, 1, [TRIANGLE]),
      quadrantAt(0, 0, [TRIANGLE]),
    ];
    const { surfaces } = only(meshesOf(quadrants, 1));
    expect(surfaces.map(({ faces }) => pairs(faces.positions)[0])).toEqual(path('0,0 0,32 32,0'));
  });

  it('gives each debug quadrant a mesh, with the colours of its own seed', () => {
    const meshes = meshesOf([quadrantAt(0, 0, [TRIANGLE]), quadrantAt(1, 0, [TRIANGLE])]);
    const colours = meshes.map(({ surfaces }) => bytes(surfaces[0]!.faces.colors!, 0));
    expect(colours).toEqual([
      [0, 144, 174, 107],
      [0, 156, 171, 107],
    ]);
  });

  it('draws the first 128 physics quadrants, the most that one mesh holds', () => {
    const quadrants = Array.from({ length: 256 }, (_, i) => quadrantAt(Math.floor(i / 16), i % 16, [SQUARE]));
    const { surfaces } = only(meshesOf(quadrants.reverse(), 1));
    const corners = surfaces.map(({ faces }) => pairs(faces.positions)[0]!);
    expect(corners).toHaveLength(128);
    expect([corners[0], corners.at(-1)]).toEqual(path('0,0 224,480'));
  });

  it('orders the debug quadrants by the first cell in each, solid or not', () => {
    const quadrants = [quadrantAt(15, 0, [SQUARE]), quadrantAt(16, 0, [SQUARE])];
    const cells = [cellAt(20, 0), cellAt(15, 0), cellAt(16, 0)];
    expect(meshesOf(quadrants, 1, cells).map(({ position }) => position.x)).toEqual([528, 16]);
  });

  it('counts the debug quadrant where the physics quadrant of a cell starts', () => {
    // Cell 16 lies in debug quadrant 1, and its physics quadrant starts at cell 15, in debug quadrant 0.
    const quadrants = [quadrantAt(3, 0, [SQUARE])];
    expect(only(meshesOf(quadrants, 5, [cellAt(16, 0)])).position.x).toBe(16);
  });

  it('lightens the edges', () => {
    const { surfaces } = only(meshesOf([quadrantAt(0, 0, [TRIANGLE])]));
    const face = bytes(surfaces[0]!.faces.colors!, 0);
    const line = bytes(surfaces[0]!.lines.colors!, 0);
    expect(line[0]).toBe(51);
    expect(line[3]).toBe(face[3]);
  });

  it.each([
    ['no quadrant', []],
    ['no body', [quadrantAt(0, 0)]],
  ])('gives no mesh for %s', (_name, quadrants) => {
    expect(meshesOf(quadrants)).toEqual([]);
  });
});
