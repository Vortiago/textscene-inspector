import { degToRad } from '../../packages/textscene-core/src/godot/math/math.ts';
import { EDITOR_CAMERA_DIRECTION, EDITOR_CAMERA_DISTANCE, EDITOR_FOV, FRAME_MARGIN } from './run.mjs';

/** @canonical The `--camera` and `--look-at` that repeat the pose `--frame` gives `bounds` at the default `--fov`. */
export function framedCamera(bounds, { width, height }) {
  const lookAt = bounds.position.map((corner, axis) => corner + bounds.size[axis] / 2);
  const fitTangent = Math.tan(degToRad(EDITOR_FOV / 2)) * Math.min(1, width / height);
  const span = Math.max(...bounds.size);
  const distance = span > 0 ? (span / 2 / fitTangent) * FRAME_MARGIN : EDITOR_CAMERA_DISTANCE;
  return { camera: lookAt.map((focus, axis) => focus + EDITOR_CAMERA_DIRECTION[axis] * distance), lookAt };
}
