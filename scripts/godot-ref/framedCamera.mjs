import { degToRad } from '../../packages/textscene-core/src/godot/math/math.ts';
import { EDITOR_CAMERA_DIRECTION, EDITOR_FOV, FRAME_MARGIN } from './run.mjs';

/** The `--camera` and `--look-at` that repeat the pose `--frame` gives `bounds` in a picture of this size. */
export function framedCamera(bounds, { width, height }) {
  const lookAt = bounds.position.map((corner, axis) => corner + bounds.size[axis] / 2);
  const fitTangent = Math.tan(degToRad(EDITOR_FOV / 2)) * Math.min(1, width / height);
  const distance = (Math.max(...bounds.size) / 2 / fitTangent) * FRAME_MARGIN;
  return { camera: lookAt.map((focus, axis) => focus + EDITOR_CAMERA_DIRECTION[axis] * distance), lookAt };
}
