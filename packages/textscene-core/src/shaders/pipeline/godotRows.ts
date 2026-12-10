import * as THREE from 'three';

/**
 * GL row 0 holds the top row, as Vulkan's does, so multisampled edges cover Godot's sample locations.
 * @perFrame
 */
export function renderInGodotRows(
  gl: THREE.WebGLRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera
): void {
  turnClipRows(camera);
  try {
    gl.render(scene, camera);
  } finally {
    turnClipRows(camera);
  }
}

/**
 * Negates the clip y of `camera`'s projection and its inverse: its own inverse, so a second call undoes it.
 * @perFrame
 */
function turnClipRows(camera: THREE.Camera): void {
  turnRows(camera.projectionMatrix);
  const inverse = camera.projectionMatrixInverse.elements;
  for (let row = 0; row < 4; row++) inverse[4 + row] = -inverse[4 + row]!;
}

/** Negates the clip y row of `projection`. @perFrame */
function turnRows(projection: THREE.Matrix4): void {
  const elements = projection.elements;
  for (let column = 0; column < 4; column++) elements[column * 4 + 1] = -elements[column * 4 + 1]!;
}

/** Whether `camera` draws Godot's rows: its clip y is turned, as `renderInGodotRows` turns it. @perFrame */
export function drawsGodotRows(camera: THREE.Camera): boolean {
  return camera.projectionMatrix.elements[5]! < 0;
}

/**
 * `camera`'s projection outside `renderInGodotRows`, which Godot's passes take as the camera's own.
 * @perFrame
 */
export function uprightProjection(camera: THREE.Camera, out: THREE.Matrix4): THREE.Matrix4 {
  out.copy(camera.projectionMatrix);
  if (drawsGodotRows(camera)) turnRows(out);
  return out;
}

/** `camera`, or a stand-in with its upright projection, for code that counts rows from the top through it. */
export function uprightCamera<C extends THREE.Camera>(camera: C): C {
  if (!drawsGodotRows(camera)) return camera;
  const upright = Object.create(camera) as C;
  upright.projectionMatrix = uprightProjection(camera, new THREE.Matrix4());
  upright.projectionMatrixInverse = upright.projectionMatrix.clone().invert();
  return upright;
}
