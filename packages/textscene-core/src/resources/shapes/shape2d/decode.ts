/**
 * The Shape2D kind: the drawing a collision gizmo makes for any Shape2D, from any origin.
 * `set_shape` takes a `Ref<Shape2D>`, so a resource of another class draws nothing.
 */

import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import type { Rect2 } from '../../../godot/math/rect2';
import type { ResourceKind } from '../../reading';
import { decodeCapsuleShape2D } from '../capsuleshape2d/decode';
import { decodeCircleShape2D } from '../circleshape2d/decode';
import { decodeConcavePolygonShape2D } from '../concavepolygonshape2d/decode';
import { decodeConvexPolygonShape2D } from '../convexpolygonshape2d/decode';
import { decodeRectangleShape2D } from '../rectangleshape2d/decode';
import { decodeSegmentShape2D } from '../segmentshape2d/decode';
import { decodeSeparationRayShape2D } from '../separationrayshape2d/decode';
import { decodeWorldBoundaryShape2D } from '../worldboundaryshape2d/decode';
import type { ShapeDrawing } from './drawing';
import {
  capsuleDrawing,
  circleDrawing,
  concavePolygonDrawing,
  convexPolygonDrawing,
  rectangleDrawing,
  segmentDrawing,
  separationRayDrawing,
  worldBoundaryDrawing,
} from './drawings';

import { boundsOf, centredRect, separationRayRect, worldBoundaryLines } from './rects';

type Properties = Readonly<Record<string, string>>;

export interface MeasuredShape2D {
  drawing: ShapeDrawing;
  /** Its `get_rect`. */
  rect: Rect2;
}

interface Shape2DClass {
  drawing(properties: Properties): ShapeDrawing;
  measured(properties: Properties): MeasuredShape2D;
}

function shapeClass<Shape>(
  decode: (properties: Properties) => Shape,
  drawingOf: (shape: Shape) => ShapeDrawing,
  rectOf: (shape: Shape) => Rect2
): Shape2DClass {
  return {
    drawing: (properties) => drawingOf(decode(properties)),
    measured: (properties) => {
      // Decoded once: each decode warns of a malformed value.
      const shape = decode(properties);
      return { drawing: drawingOf(shape), rect: rectOf(shape) };
    },
  };
}

const CLASSES: Readonly<Record<string, Shape2DClass>> = {
  RectangleShape2D: shapeClass(decodeRectangleShape2D, rectangleDrawing, ({ size }) => centredRect(size)),
  CircleShape2D: shapeClass(decodeCircleShape2D, circleDrawing, ({ radius }) =>
    centredRect({ x: radius * 2, y: radius * 2 })
  ),
  CapsuleShape2D: shapeClass(decodeCapsuleShape2D, capsuleDrawing, ({ radius, height }) =>
    centredRect({ x: radius * 2, y: height })
  ),
  SegmentShape2D: shapeClass(decodeSegmentShape2D, segmentDrawing, ({ a, b }) => boundsOf([a, b])),
  ConvexPolygonShape2D: shapeClass(decodeConvexPolygonShape2D, convexPolygonDrawing, ({ points }) =>
    boundsOf(points)
  ),
  ConcavePolygonShape2D: shapeClass(decodeConcavePolygonShape2D, concavePolygonDrawing, ({ segments }) =>
    boundsOf(segments)
  ),
  WorldBoundaryShape2D: shapeClass(decodeWorldBoundaryShape2D, worldBoundaryDrawing, (boundary) =>
    boundsOf(worldBoundaryLines(boundary).flat())
  ),
  SeparationRayShape2D: shapeClass(decodeSeparationRayShape2D, separationRayDrawing, separationRayRect),
};

export const SHAPE_2D: ResourceKind<ShapeDrawing> = {
  name: 'Shape2D',
  accepts: (type) => descendsFromClass(type, 'Shape2D'),
  // A Shape2D class of a plugin has no `draw()` here, so it draws nothing.
  decode: ({ type, properties }) => CLASSES[type]?.drawing(properties) ?? [],
};

/** A Shape2D with its `get_rect`, or null for the abstract class, which no scene can hold. */
export const MEASURED_SHAPE_2D: ResourceKind<MeasuredShape2D> = {
  ...SHAPE_2D,
  decode: ({ type, properties }) => CLASSES[type]?.measured(properties) ?? null,
};
