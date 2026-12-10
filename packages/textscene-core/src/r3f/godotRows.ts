import type * as THREE from 'three';

/**
 * Renders `scene` with `camera`'s clip y turned, so GL row 0 holds the top row, as Vulkan's does in
 * Godot. Its multisampled edges then cover Godot's sample locations, which sit by rows.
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
  const projection = camera.projectionMatrix.elements;
  for (let column = 0; column < 4; column++) projection[column * 4 + 1] = -projection[column * 4 + 1]!;
  const inverse = camera.projectionMatrixInverse.elements;
  for (let row = 0; row < 4; row++) inverse[4 + row] = -inverse[4 + row]!;
}
