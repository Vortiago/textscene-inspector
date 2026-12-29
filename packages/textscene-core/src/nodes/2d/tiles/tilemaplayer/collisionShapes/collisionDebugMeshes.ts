import {
  colorHue,
  colorSaturation,
  colorValue,
  hsvToRgb,
  lightened,
} from '../../../../../godot/math/color.js';
import { murmur3OneFloat } from '../../../../../godot/math/hashFuncs.js';
import type { Rgba } from '../../../../../godot/math/math.js';
import { GodotRandomPCG } from '../../../../../godot/math/randomPcg.js';
import { storedVector2 } from '../../../../../godot/math/real.js';
import { vector2Add, vector2Sub, type Vector2 } from '../../../../../godot/math/vector.js';
import { MAX_MESH_SURFACES } from '../../../../../godot/rendering/rendering.js';
import { quantizeVertexColor } from '../../../../../godot/rendering/vertexColorQuantize.js';
import {
  COLLISION_SHAPE_EDGE_LIGHTENING,
  COLLISION_SHAPE_HUE_VARIATION,
  COLLISION_SHAPE_VALUE_VARIATION,
  TILE_MAP_DEBUG_QUADRANT_SIZE,
} from '../../../../../godot/scene/tileMapLayer.js';
import type { CanvasSurfaceArrays } from '../../../../../r3f/canvasMesh/canvasSurface';
import { groupedByQuadrant } from '../../../../../resources/tileset/groupedByQuadrant';
import { mapToLocalPx } from '../../../../../resources/tileset/tilePlacement';
import type { TileGrid } from '../../../../../resources/tileset/types';
import type { PlacedCell } from '../../shared/tileData';
import type { ConvexPiece, TileCollisionQuadrant } from './tileCollisionBodies';

/** Its faces and its lines. */
const SURFACES_OF_A_QUADRANT = 2;

/** The faces of a physics quadrant's bodies, and the edges that draw over them. */
interface CollisionSurfaces {
  readonly faces: CanvasSurfaceArrays;
  readonly lines: CanvasSurfaceArrays;
}

/** What one debug quadrant draws: a canvas item of its own. */
export interface CollisionDebugMesh {
  /** In the frame of the layer. */
  readonly position: Vector2;
  readonly surfaces: readonly CollisionSurfaces[];
}

// tile_map_layer.cpp:1081
export function collisionDebugMeshes(
  grid: TileGrid,
  cells: readonly PlacedCell[],
  quadrants: readonly TileCollisionQuadrant[],
  physicsQuadrantSize: number,
  color: Rgba
): CollisionDebugMesh[] {
  const solid = quadrants.filter(({ bodies }) => bodies.length > 0);
  if (solid.length === 0) return [];
  const firstCellOf = ({ coords }: TileCollisionQuadrant) => ({
    x: coords.x * physicsQuadrantSize,
    y: coords.y * physicsQuadrantSize,
  });
  const solidQuadrants = new Map(
    groupedByQuadrant(solid, firstCellOf, TILE_MAP_DEBUG_QUADRANT_SIZE).map(({ coords, items }) => [
      quadrantKey(coords),
      items,
    ])
  );
  return debugQuadrants(cells, physicsQuadrantSize).flatMap((coords) => {
    const items = solidQuadrants.get(quadrantKey(coords));
    if (!items) return [];
    const firstCell = {
      x: coords.x * TILE_MAP_DEBUG_QUADRANT_SIZE,
      y: coords.y * TILE_MAP_DEBUG_QUADRANT_SIZE,
    };
    const position = storedVector2(mapToLocalPx(grid, firstCell));
    const random = new GodotRandomPCG(murmur3OneFloat(coords.y, murmur3OneFloat(coords.x)));
    const drawn = items.sort(byColumnThenRow).slice(0, MAX_MESH_SURFACES / SURFACES_OF_A_QUADRANT);
    const surfaces = drawn.map(({ origin, bodies }) => {
      const offset = vector2Sub(origin, position);
      return bodySurfaces(bodies, offset, () => variationOf(color, random));
    });
    return [{ position, surfaces }];
  });
}

const quadrantKey = ({ x, y }: Vector2): string => `${x},${y}`;

/** In the order the layer makes them, which its cells give whether they are solid or not. */
// tile_map_layer.cpp:97
function debugQuadrants(cells: readonly PlacedCell[], physicsQuadrantSize: number): Vector2[] {
  const firstCell = (cell: number) => Math.floor(cell / physicsQuadrantSize) * physicsQuadrantSize;
  const places = cells.flatMap(({ coords }) => [coords, { x: firstCell(coords.x), y: firstCell(coords.y) }]);
  return groupedByQuadrant(places, (place) => place, TILE_MAP_DEBUG_QUADRANT_SIZE).map(
    ({ coords }) => coords
  );
}

const byColumnThenRow = (a: TileCollisionQuadrant, b: TileCollisionQuadrant): number =>
  a.coords.x - b.coords.x || a.coords.y - b.coords.y;

function variationOf(color: Rgba, random: GodotRandomPCG): Rgba {
  // C++ leaves the order of the two draws open. The official build draws the value first.
  const valueStep = random.randomDouble(-1, 1) * COLLISION_SHAPE_VALUE_VARIATION;
  const hueStep = random.randomDouble(-1, 1) * COLLISION_SHAPE_HUE_VARIATION;
  const varied = hsvToRgb(colorHue(color) + hueStep, colorSaturation(color), colorValue(color) + valueStep);
  return { ...varied, a: color.a };
}

function bodySurfaces(
  bodies: TileCollisionQuadrant['bodies'],
  offset: Vector2,
  nextColor: () => Rgba
): CollisionSurfaces {
  const faces = new FaceArrays();
  const lines = new VertexArrays();
  for (const pieces of bodies) {
    const color = nextColor();
    const faceColor = quantizeVertexColor(color);
    const lineColor = quantizeVertexColor(lightened(color, COLLISION_SHAPE_EDGE_LIGHTENING));
    for (const piece of pieces) {
      const outline = piece.map((corner) => vector2Add(corner, offset));
      addEdges(lines, outline, lineColor);
      faces.addFan(outline, faceColor);
    }
  }
  return { faces: faces.toSurfaceArrays(), lines: lines.toSurfaceArrays() };
}

function addEdges(lines: VertexArrays, outline: ConvexPiece, color: Rgba): void {
  let previous = outline[outline.length - 1]!;
  for (const corner of outline) {
    lines.add(previous, color);
    lines.add(corner, color);
    previous = corner;
  }
}

class VertexArrays {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  add({ x, y }: Vector2, { r, g, b, a }: Rgba): void {
    this.positions.push(x, y);
    this.colors.push(r, g, b, a);
  }

  toSurfaceArrays(): CanvasSurfaceArrays {
    return { positions: new Float32Array(this.positions), colors: new Float32Array(this.colors) };
  }
}

/** Triangles that share their corners. A shared corner keeps the colour of the piece that added it. */
class FaceArrays {
  private readonly vertices = new VertexArrays();
  private readonly indices: number[] = [];
  private readonly vertexIndices = new Map<string, number>();

  addFan(outline: ConvexPiece, color: Rgba): void {
    const corners = outline.map((corner) => this.vertexOf(corner, color));
    for (let i = 1; i < corners.length - 1; i++) {
      this.indices.push(corners[0]!, corners[i]!, corners[i + 1]!);
    }
  }

  private vertexOf(corner: Vector2, color: Rgba): number {
    const key = `${corner.x},${corner.y}`;
    let index = this.vertexIndices.get(key);
    if (index === undefined) {
      index = this.vertexIndices.size;
      this.vertexIndices.set(key, index);
      this.vertices.add(corner, color);
    }
    return index;
  }

  toSurfaceArrays(): CanvasSurfaceArrays {
    return { ...this.vertices.toSurfaceArrays(), indices: this.indices };
  }
}
