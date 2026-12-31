import { perObject } from '@textscene/utils/perObject';
import type { Vector2 } from '../../../../godot/math/vector';
import { convexPieces } from '../../shared/convexPieces';

type ConvexPieces = ReturnType<typeof convexPieces>;

/** Written only by `polygonPrisms`, by depth. An entry goes with its pieces. */
const heldPrisms = perObject((_pieces: ConvexPieces) => new Map<number, Float32Array[]>());

/** The points of the convex shape that Godot builds for each convex piece of a polygon of `scene`. */
// collision_polygon_3d.cpp:40-77
export function polygonPrisms(polygon: Float32Array, depth: number, scene: object): Float32Array[] {
  const pieces = convexPieces(polygon, scene, '[CollisionPolygon3D] Drawing nothing');
  const byDepth = heldPrisms(pieces);
  let prisms = byDepth.get(depth);
  if (!prisms) byDepth.set(depth, (prisms = pieces.map((piece) => prism(piece, depth / 2))));
  return prisms;
}

const prism = (piece: readonly Vector2[], halfDepth: number) =>
  Float32Array.from(piece.flatMap(({ x, y }) => [x, y, halfDepth, x, y, -halfDepth]));
