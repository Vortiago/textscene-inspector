import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  copyTransform2DInto,
  TRANSFORM2D_IDENTITY,
  type MutableTransform2D,
} from '../../godot/math/transform2d';
import type { Vector2 } from '../../godot/math/vector';
import { canvasDataTransformInto } from './canvasTransforms';

/** Written only by `frameOnScreen`: how each scene was last framed. */
const screenOf = perObject((_scene: THREE.Object3D) => ({
  camera: null as THREE.Camera | null,
  width: 0,
  height: 0,
}));

/**
 * Tells the items of `scene` which camera and target the next frame draws them with.
 * @canonical Tell canvas items the camera and target of the next frame
 * @perFrame
 */
export function frameOnScreen(scene: THREE.Object3D, camera: THREE.Camera, targetSize: Vector2): void {
  camera.updateMatrixWorld();
  const screen = screenOf(scene);
  screen.camera = camera;
  screen.width = targetSize.x;
  screen.height = targetSize.y;
}

/**
 * The transform from `canvas`, or from the world with none, to the target pixels of `scene`.
 * @canonical The transform from a canvas to its target pixels
 * @perFrame
 */
export function screenTransformInto(
  out: MutableTransform2D,
  scene: THREE.Object3D,
  canvas: THREE.Object3D | null
): MutableTransform2D {
  const screen = screenOf(scene);
  if (!screen.camera) return copyTransform2DInto(out, TRANSFORM2D_IDENTITY);
  return canvasDataTransformInto(out, screen.camera, canvas, screen);
}
