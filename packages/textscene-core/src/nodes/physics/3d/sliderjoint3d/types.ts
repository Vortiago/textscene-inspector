/** SliderJoint3D property surface. A key stays `undefined` when unauthored, so the consumer applies Godot's default. */

import type { Joint3DProperties } from '../joint3d/types';
import {
  SLIDER_JOINT_3D_DEFAULT_LINEAR_UPPER,
  SLIDER_JOINT_3D_DEFAULT_LINEAR_LOWER,
  SLIDER_JOINT_3D_DEFAULT_ANGULAR_LIMIT,
} from '../../../../godot/scene/sliderJoint3d.js';

export interface SliderJoint3DProperties extends Joint3DProperties {
  /** The upper end of the travel along X in metres. Godot default `1`. */
  'linear_limit/upper_distance'?: number;
  /** The lower end of the travel along X in metres. Godot default `-1`. */
  'linear_limit/lower_distance'?: number;
  /** The upper rotation limit around X in radians. Godot default `0`. */
  'angular_limit/upper_angle'?: number;
  /** The lower rotation limit around X in radians. Godot default `0`. */
  'angular_limit/lower_angle'?: number;
}

/** The limits the gizmo draws: each authored key, else Godot's default. */
export function drawnLimits(properties: SliderJoint3DProperties) {
  return {
    linearLower: properties['linear_limit/lower_distance'] ?? SLIDER_JOINT_3D_DEFAULT_LINEAR_LOWER,
    linearUpper: properties['linear_limit/upper_distance'] ?? SLIDER_JOINT_3D_DEFAULT_LINEAR_UPPER,
    angularLower: properties['angular_limit/lower_angle'] ?? SLIDER_JOINT_3D_DEFAULT_ANGULAR_LIMIT,
    angularUpper: properties['angular_limit/upper_angle'] ?? SLIDER_JOINT_3D_DEFAULT_ANGULAR_LIMIT,
  };
}
