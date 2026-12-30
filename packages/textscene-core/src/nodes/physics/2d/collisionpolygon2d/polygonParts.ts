import { colorHue, colorSaturation, colorValue, hsvToRgb } from '../../../../godot/math/color';
import { decomposeManyPolygonsInConvex } from '../../../../godot/math/convexDecomposition';
import { GeometryWork } from '../../../../godot/math/geometryWork';
import type { Rgba } from '../../../../godot/math/math';
import type { Vector2 } from '../../../../godot/math/vector';
import {
  COLLISION_POLYGON_2D_FIRST_COLOR,
  COLLISION_POLYGON_2D_HUE_STEP,
  COLLISION_POLYGON_2D_PIECE_ALPHA,
  CollisionPolygon2DBuildMode,
} from '../../../../godot/scene/collisionPolygon2d';
import { COLLISION_POLYGON_2D_ONE_WAY_LINE_WIDTH } from '../../../../godot/scene/oneWayArrow';
import { warnOnce } from '../../../../utils/warnOnce';
import { vector2Elements } from '../../../../resources/shapes/packedArray';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { oneWayArrow } from '../shared/oneWayArrow';
import type { ShapePart } from '../../../../r3f/shapeDrawing/shapeLayers';
import type { CollisionPolygon2DProperties } from './types';

/** About a second of work. A polygon that takes more draws its outline alone. */
const STEPS_AT_MOST = 2 ** 27;

type DrawnProperties = Pick<CollisionPolygon2DProperties, 'polygon' | 'build_mode' | 'one_way_collision'>;

// collision_polygon_2d.cpp:126
export function polygonParts({ polygon, build_mode, one_way_collision }: DrawnProperties): ShapePart[] {
  const points = vector2Elements(polygon);
  const isSolid = build_mode === CollisionPolygon2DBuildMode.BUILD_SOLIDS;
  const parts: ShapePart[] = [];
  if (points.length > 2) parts.push(...(isSolid ? pieceParts(polygon, points) : []), outlinePart(points));
  if (one_way_collision) parts.push(ONE_WAY_PART);
  return parts;
}

const ONE_WAY_PART: ShapePart = {
  drawing: oneWayArrow(COLLISION_POLYGON_2D_ONE_WAY_LINE_WIDTH),
  colour: { ...DEFAULT_COLLISION_DEBUG_COLOR, a: 1 },
};

function outlinePart(points: readonly Vector2[]): ShapePart {
  return {
    drawing: [{ kind: 'hairline', points: [...points, points[0]!], role: 'shape' }],
    colour: DEFAULT_COLLISION_DEBUG_COLOR,
  };
}

function pieceParts(polygon: Float32Array, points: readonly Vector2[]): ShapePart[] {
  const work = new GeometryWork({ oneRun: STEPS_AT_MOST, allRuns: STEPS_AT_MOST });
  const pieces = work.tryRun(() => decomposeManyPolygonsInConvex([points], []));
  if (!pieces) {
    const reason = `the convex pieces of ${points.length} points take too long to find`;
    warnOnce(polygon, 'refused pieces', `[CollisionPolygon2D] Drawing the outline alone: ${reason}`);
    return [];
  }
  let colour = COLLISION_POLYGON_2D_FIRST_COLOR;
  return pieces.map((piece) => {
    colour = nextPieceColour(colour);
    return { drawing: [{ kind: 'fill', points: piece, role: 'shape' }], colour };
  });
}

function nextPieceColour(colour: Rgba): Rgba {
  const hue = (colorHue(colour) + COLLISION_POLYGON_2D_HUE_STEP) % 1;
  return {
    ...hsvToRgb(hue, colorSaturation(colour), colorValue(colour)),
    a: COLLISION_POLYGON_2D_PIECE_ALPHA,
  };
}
