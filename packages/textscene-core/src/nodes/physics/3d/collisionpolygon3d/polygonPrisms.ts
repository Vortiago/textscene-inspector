import { perObject } from '@textscene/utils/perObject';
import type { Vector2 } from '../../../../godot/math/vector';
import { convexPieces } from '../../shared/convexPieces';
import type { CollisionPolygon3DProperties } from './types';

/** The points of the convex shape that Godot builds for each convex piece of the polygon of a node. */
// collision_polygon_3d.cpp:40-77
export const polygonPrisms = perObject(
  ({ polygon, depth }: Pick<CollisionPolygon3DProperties, 'polygon' | 'depth'>) =>
    convexPieces(polygon, '[CollisionPolygon3D] Drawing nothing').map((piece) => prism(piece, depth / 2))
);

const prism = (piece: readonly Vector2[], halfDepth: number) =>
  Float32Array.from(piece.flatMap(({ x, y }) => [x, y, halfDepth, x, y, -halfDepth]));
