import type { Vector2 } from '../../../../godot/math/vector';
import { convexPieces } from '../../shared/convexPieces';

/** The points of the convex shape that Godot builds for each convex piece of `polygon`. */
// collision_polygon_3d.cpp:40-77
export function polygonPrisms(polygon: Float32Array, depth: number): Float32Array[] {
  return convexPieces(polygon, '[CollisionPolygon3D] Drawing nothing').map((piece) =>
    prism(piece, depth / 2)
  );
}

const prism = (piece: readonly Vector2[], halfDepth: number) =>
  Float32Array.from(piece.flatMap(({ x, y }) => [x, y, halfDepth, x, y, -halfDepth]));
