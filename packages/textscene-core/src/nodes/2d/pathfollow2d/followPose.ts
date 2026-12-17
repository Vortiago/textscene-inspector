import type { Vector2 } from '../../../godot/math/vector';
import type { Curve2DSample, Curve2DSampler } from '../../../resources/curves/curve2d';
import type { PathFollow2DProperties } from './types';

/** The position and rotation `PathFollow2D::_update_transform` writes (path_2d.cpp:303-331). */
export interface FollowPose2D {
  position: Vector2;
  rotation: number;
}

/** The follower's pose at its progress on `sampler`, or null with no curve to follow. */
export function followPose(
  sampler: Curve2DSampler | null,
  props: PathFollow2DProperties
): FollowPose2D | null {
  if (!sampler || sampler.length <= 0) return null;
  // Unwrapped `progress` alone: it is set before parenting (packed_scene.cpp:492, :541, path_2d.cpp:472).
  const sample = sampler.sampleAt(props.progress ?? 0);
  return props.rotates ? turnedToTangent(sample, props) : offsetOnAxes(sample, props);
}

/** The branch of `_update_transform` that turns to the tangent and offsets along it (path_2d.cpp:321-325). */
function turnedToTangent(sample: Curve2DSample, props: PathFollow2DProperties): FollowPose2D {
  const cos = Math.cos(sample.angle);
  const sin = Math.sin(sample.angle);
  const x = sample.x + cos * props.h_offset - sin * props.v_offset;
  const y = sample.y + sin * props.h_offset + cos * props.v_offset;
  return { position: { x, y }, rotation: sample.angle };
}

/** The branch that keeps the rotation and offsets on the axes (path_2d.cpp:326-330). */
function offsetOnAxes(sample: Curve2DSample, props: PathFollow2DProperties): FollowPose2D {
  return {
    position: { x: sample.x + props.h_offset, y: sample.y + props.v_offset },
    rotation: props.rotation,
  };
}
