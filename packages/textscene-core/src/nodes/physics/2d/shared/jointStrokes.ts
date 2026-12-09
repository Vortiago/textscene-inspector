/**
 * The editor marker of the 2D joints: the lines `PinJoint2D`, `GrooveJoint2D` and `DampedSpringJoint2D`
 * draw in their `NOTIFICATION_DRAW`, in Godot canvas pixels. The `frame` and `offset` lists are the
 * two looks Godot draws them in, which `JointMarker` holds.
 */

import type { Line2 } from '../../../../r3f/gizmo/thickLines';
import { PIN_JOINT_2D_BAR_HALF_LENGTH } from '../../../../godot/scene/pinJoint2d.js';

export interface JointStrokes {
  frame: Line2[];
  offset: Line2[];
}

const line = (fx: number, fy: number, tx: number, ty: number): Line2 => ({
  from: { x: fx, y: fy },
  to: { x: tx, y: ty },
});

const bar = (y: number) => line(-PIN_JOINT_2D_BAR_HALF_LENGTH, y, PIN_JOINT_2D_BAR_HALF_LENGTH, y);

/** `pin_joint_2d.cpp:45-46`: two lines crossing at the origin. */
export function pinMarker(): JointStrokes {
  return {
    frame: [bar(0), line(0, -PIN_JOINT_2D_BAR_HALF_LENGTH, 0, PIN_JOINT_2D_BAR_HALF_LENGTH)],
    offset: [],
  };
}

/** A bar at the origin and at `length`, and the line between. */
const axis = (length: number): Line2[] => [bar(0), bar(length), line(0, 0, 0, length)];

/** `damped_spring_joint_2d.cpp:46-48`. */
export function dampedSpringMarker(length: number): JointStrokes {
  return { frame: axis(length), offset: [] };
}

/** `groove_joint_2d.cpp:46-49`: the spring marker, and a bar at `initialOffset`. */
export function grooveMarker(length: number, initialOffset: number): JointStrokes {
  return { frame: axis(length), offset: [bar(initialOffset)] };
}
