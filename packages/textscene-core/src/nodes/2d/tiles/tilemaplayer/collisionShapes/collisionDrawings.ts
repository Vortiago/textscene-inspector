import type { Rgba } from '../../../../../godot/math/math.js';
import type { Vector2 } from '../../../../../godot/math/vector.js';
import {
  canvasSurfaceGeometry,
  type CanvasSurface,
  type CanvasSurfaceArrays,
} from '../../../../../r3f/canvasMesh/canvasSurface';
import { markDrawnPrimitive, type SurfacePrimitive } from '../../../../../resources/meshes/godotSurface';
import type { TileSetModel } from '../../../../../resources/tileset/types';
import { warnOnce } from '../../../../../utils/warnOnce';
import type { PlacedCell } from '../../shared/tileData';
import { collisionDebugMeshes } from './collisionDebugMeshes';
import { tileCollisionQuadrants } from './tileCollisionBodies';

/** What one canvas item of the shapes draws. */
export interface CollisionDrawing {
  /** In the frame of the layer. */
  readonly position: Vector2;
  readonly surfaces: readonly CanvasSurface[];
}

export interface CollisionDrawings {
  readonly drawings: readonly CollisionDrawing[];
  dispose(): void;
}

export interface CollisionLayer {
  readonly name: string;
  readonly model: TileSetModel;
  readonly cells: readonly PlacedCell[];
  readonly physicsQuadrantSize: number;
}

/** The merged collision shapes of the layer's cells, as the canvas items Godot draws them in. */
export function collisionDrawings(
  { name, model, cells, physicsQuadrantSize }: CollisionLayer,
  color: Rgba
): CollisionDrawings {
  const quadrants = tileCollisionQuadrants(model, cells, physicsQuadrantSize);
  const refusedBodies = quadrants.reduce((count, quadrant) => count + quadrant.refusedBodies, 0);
  if (refusedBodies > 0) warnOnce(cells, 'refused bodies', refusalOf(name, refusedBodies));
  const meshes = collisionDebugMeshes(model, cells, quadrants, physicsQuadrantSize, color);
  const drawings = meshes.map(({ position, surfaces }) => ({
    position,
    surfaces: surfaces.flatMap(({ faces, lines }) => [
      surfaceOf(faces, 'triangles'),
      surfaceOf(lines, 'lines'),
    ]),
  }));
  return {
    drawings,
    dispose: () => drawings.forEach(({ surfaces }) => surfaces.forEach(({ geometry }) => geometry.dispose())),
  };
}

const refusalOf = (layer: string, bodies: number): string =>
  `Tile layer "${layer}" draws no collision shapes for ${bodies} of its physics bodies: their polygons take too many steps to merge.`;

function surfaceOf(arrays: CanvasSurfaceArrays, primitive: SurfacePrimitive): CanvasSurface {
  const geometry = canvasSurfaceGeometry(arrays);
  markDrawnPrimitive(geometry, primitive);
  return { geometry, isUntextured: true };
}
