/** SpringArm3D property surface. `spring_length` stays `undefined` when unauthored, so the consumer applies Godot's default. */

import type { Node3DProperties } from '../../../base/node3d/types';

export interface SpringArm3DProperties extends Node3DProperties {
  /** Length of the arm in metres, with no clamp. Godot default 1. */
  spring_length?: number;
}
