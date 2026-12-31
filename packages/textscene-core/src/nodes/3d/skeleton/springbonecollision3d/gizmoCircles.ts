import { SPRING_BONE_GIZMO_CIRCLE_STEPS as STEPS } from '../../../../godot/editors/gizmoPlugins.js';
import { vector3Add, vector3Scaled, VECTOR3_ZERO, type Vector3 } from '../../../../godot/math/vector.js';

const STEP_ANGLE = (2 * Math.PI) / STEPS;

/** A unit circle by its points at no turn and at a quarter turn. */
interface Circle {
  start: Vector3;
  quarter: Vector3;
}

export const YZ_CIRCLE_FROM_UP: Circle = { start: { x: 0, y: 1, z: 0 }, quarter: { x: 0, y: 0, z: 1 } };
export const YZ_CIRCLE_FROM_FORWARD: Circle = {
  start: { x: 0, y: 0, z: -1 },
  quarter: { x: 0, y: 1, z: 0 },
};
export const XY_CIRCLE_FROM_RIGHT: Circle = { start: { x: 1, y: 0, z: 0 }, quarter: { x: 0, y: -1, z: 0 } };
export const XZ_CIRCLE_FROM_FORWARD: Circle = {
  start: { x: 0, y: 0, z: -1 },
  quarter: { x: -1, y: 0, z: 0 },
};

type Halves = readonly [first: Vector3, second: Vector3];

/** @canonical The segments of a spring bone gizmo circle, as pairs of points, each half turn about its own centre. */
export function circleSegments(
  circle: Circle,
  radius: number,
  [first, second]: Halves = [VECTOR3_ZERO, VECTOR3_ZERO]
): Vector3[] {
  return Array.from({ length: STEPS }, (_, step) => {
    const centre = step < STEPS / 2 ? first : second;
    return [step, (step + 1) % STEPS].map((end) => vector3Add(centre, pointOf(circle, radius, end)));
  }).flat();
}

function pointOf({ start, quarter }: Circle, radius: number, step: number): Vector3 {
  const angle = step * STEP_ANGLE;
  return vector3Scaled(
    vector3Add(vector3Scaled(start, Math.cos(angle)), vector3Scaled(quarter, Math.sin(angle))),
    radius
  );
}
