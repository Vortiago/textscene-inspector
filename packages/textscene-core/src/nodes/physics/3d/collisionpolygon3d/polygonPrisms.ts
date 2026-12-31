import { perObject } from '@textscene/utils/perObject';
import type { Vector2 } from '../../../../godot/math/vector';
import { convexPieces } from '../../shared/convexPieces';

/** Written only by `polygonPrisms`, by depth. An entry goes with its polygon. */
const heldPrisms = perObject((_polygon: Float32Array) => new Map<number, Float32Array[]>());

/** The points of the convex shape that Godot builds for each convex piece of a polygon of `scene`. */
// collision_polygon_3d.cpp:40-77
export function polygonPrisms(polygon: Float32Array, depth: number, scene: object): Float32Array[] {
  const byDepth = heldPrisms(polygon);
  let prisms = byDepth.get(depth);
  if (!prisms) byDepth.set(depth, (prisms = cutPrisms(polygon, depth, scene)));
  return prisms;
}

const cutPrisms = (polygon: Float32Array, depth: number, scene: object) =>
  convexPieces(polygon, scene, '[CollisionPolygon3D] Drawing nothing').map((piece) =>
    prism(piece, depth / 2)
  );

const prism = (piece: readonly Vector2[], halfDepth: number) =>
  Float32Array.from(piece.flatMap(({ x, y }) => [x, y, halfDepth, x, y, -halfDepth]));
