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
import { storedReal, storedVector2 } from '../../../../../godot/math/real.js';
import type { Vector2 } from '../../../../../godot/math/vector.js';
import { quantizeVertexColor } from '../../../../../godot/rendering/vertexColorQuantize.js';
import type { CanvasSurfaceArrays } from '../../../../../r3f/canvasMesh/canvasSurface';
import { mapToLocalPx } from '../../../../../resources/tileset/tilePlacement';
import type { TileGrid } from '../../../../../resources/tileset/types';
import type { ConvexPiece, TileCollisionQuadrant } from './tileCollisionBodies';

/** Cells along an axis of a debug quadrant, whatever the size of the physics quadrants. */
// tile_map_layer.cpp:61
const DEBUG_QUADRANT_SIZE = 16;

const HUE_VARIATION = 0.05;
const VALUE_VARIATION = 0.1;
const EDGE_LIGHTENING = 0.2;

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
  quadrants: readonly TileCollisionQuadrant[],
  physicsQuadrantSize: number,
  color: Rgba
): CollisionDebugMesh[] {
  return debugQuadrantsOf(quadrants, physicsQuadrantSize).map(({ coords, physicsQuadrants }) => {
    const firstCell = { x: coords.x * DEBUG_QUADRANT_SIZE, y: coords.y * DEBUG_QUADRANT_SIZE };
    const position = storedVector2(mapToLocalPx(grid, firstCell));
    const random = new GodotRandomPCG(murmur3OneFloat(coords.y, murmur3OneFloat(coords.x)));
    const surfaces = physicsQuadrants.map(({ origin, bodies }) => {
      const offset = storedVector2({ x: origin.x - position.x, y: origin.y - position.y });
      return bodySurfaces(bodies, offset, () => variationOf(color, random));
    });
    return { position, surfaces };
  });
}

interface DebugQuadrant {
  coords: Vector2;
  physicsQuadrants: TileCollisionQuadrant[];
}

/** The debug quadrants that draw a body, each with its physics quadrants by column, then by row. */
function debugQuadrantsOf(
  quadrants: readonly TileCollisionQuadrant[],
  physicsQuadrantSize: number
): DebugQuadrant[] {
  const debugQuadrants = new Map<string, DebugQuadrant>();
  for (const quadrant of quadrants) {
    if (quadrant.bodies.length === 0) continue;
    const coords = {
      x: Math.floor((quadrant.coords.x * physicsQuadrantSize) / DEBUG_QUADRANT_SIZE),
      y: Math.floor((quadrant.coords.y * physicsQuadrantSize) / DEBUG_QUADRANT_SIZE),
    };
    const key = `${coords.x},${coords.y}`;
    const debugQuadrant = debugQuadrants.get(key);
    if (debugQuadrant) debugQuadrant.physicsQuadrants.push(quadrant);
    else debugQuadrants.set(key, { coords, physicsQuadrants: [quadrant] });
  }
  for (const { physicsQuadrants } of debugQuadrants.values()) {
    physicsQuadrants.sort((a, b) => a.coords.x - b.coords.x || a.coords.y - b.coords.y);
  }
  return [...debugQuadrants.values()];
}

function variationOf(color: Rgba, random: GodotRandomPCG): Rgba {
  // C++ leaves the order of the two draws open. The official build draws the value first.
  const valueStep = random.randomDouble(-1, 1) * VALUE_VARIATION;
  const hueStep = random.randomDouble(-1, 1) * HUE_VARIATION;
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
    const lineColor = quantizeVertexColor(lightened(color, EDGE_LIGHTENING));
    for (const piece of pieces) {
      const outline = piece.map(({ x, y }) => ({ x: storedReal(x + offset.x), y: storedReal(y + offset.y) }));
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
