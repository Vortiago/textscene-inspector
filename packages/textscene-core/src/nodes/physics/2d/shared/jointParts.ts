import type { Vector2 } from '../../../../godot/math/vector';
import {
  GROOVE_JOINT_2D_OFFSET_COLOR,
  GROOVE_JOINT_2D_OFFSET_LINE_WIDTH,
  JOINT_2D_BAR_HALF_LENGTH,
  JOINT_2D_COLOR,
  JOINT_2D_LINE_WIDTH,
} from '../../../../godot/scene/joint2d';
import { lineCommand } from '../../../../resources/shapes/shape2d/drawing';
import type { ShapePart } from './shapeLayers';

const ORIGIN: Vector2 = { x: 0, y: 0 };

const barAt = (y: number, width: number) =>
  lineCommand({ x: -JOINT_2D_BAR_HALF_LENGTH, y }, { x: JOINT_2D_BAR_HALF_LENGTH, y }, width);

const upright = (from: number, to: number) =>
  lineCommand({ ...ORIGIN, y: from }, { ...ORIGIN, y: to }, JOINT_2D_LINE_WIDTH);

// pin_joint_2d.cpp:46
export const PIN_PARTS: ShapePart[] = [
  {
    drawing: [barAt(0, JOINT_2D_LINE_WIDTH), upright(-JOINT_2D_BAR_HALF_LENGTH, JOINT_2D_BAR_HALF_LENGTH)],
    colour: JOINT_2D_COLOR,
  },
];

// damped_spring_joint_2d.cpp:46
export function dampedSpringParts({ length }: { length: number }): ShapePart[] {
  const drawing = [barAt(0, JOINT_2D_LINE_WIDTH), barAt(length, JOINT_2D_LINE_WIDTH), upright(0, length)];
  return [{ drawing, colour: JOINT_2D_COLOR }];
}

// groove_joint_2d.cpp:46
export function grooveParts(joint: { length: number; initial_offset: number }): ShapePart[] {
  const offsetBar = barAt(joint.initial_offset, GROOVE_JOINT_2D_OFFSET_LINE_WIDTH);
  return [...dampedSpringParts(joint), { drawing: [offsetBar], colour: GROOVE_JOINT_2D_OFFSET_COLOR }];
}
