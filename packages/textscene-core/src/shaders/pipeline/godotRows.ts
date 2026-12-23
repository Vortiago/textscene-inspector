import * as THREE from 'three';
import { matrixResult } from './matrixResult.js';

/**
 * GL row 0 holds the top row, as Vulkan's does, so multisampled edges cover Godot's sample locations.
 * @perFrame
 */
export function renderInGodotRows(
  gl: THREE.WebGLRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera
): void {
  if (isTurnedForRender(camera)) return gl.render(scene, camera);
  turnedCameras.push(camera);
  turnClipRows(camera);
  try {
    gl.render(scene, camera);
  } finally {
    turnClipRows(camera);
    turnedCameras.pop();
  }
}

/** Written only by `renderInGodotRows`, during its render: a 2D frame's camera also turns clip y. */
const turnedCameras: THREE.Camera[] = [];

/** Whether `camera` is turned for a render, or took its lens from a camera that is. @perFrame */
function isTurnedForRender(camera: THREE.Camera): boolean {
  if (!drawsGodotRows(camera)) return false;
  for (let index = 0; index < turnedCameras.length; index++)
    if (hasLensOf(turnedCameras[index]!, camera)) return true;
  return false;
}

/**
 * A jittered sample's stand-in inherits from the camera, and three's mirrors copy its projection.
 * @perFrame
 */
function hasLensOf(source: THREE.Camera, camera: THREE.Camera): boolean {
  return (
    camera === source || Object.prototype.isPrototypeOf.call(source, camera) || hasClipYOf(source, camera)
  );
}

/** @perFrame */
function hasClipYOf(source: THREE.Camera, camera: THREE.Camera): boolean {
  const a = source.projectionMatrix.elements;
  const b = camera.projectionMatrix.elements;
  return a[1] === b[1] && a[5] === b[5] && a[9] === b[9] && a[13] === b[13];
}

/** Written only by `installGodotRowFaces`. An entry goes with its renderer. */
const installedRenderers = new WeakSet<THREE.WebGLRenderer>();

/** Three's background plane writes clip positions directly, so its rows and faces never turn. */
const CLIP_PLANE_MATERIAL = 'BackgroundMaterial';

type BufferDraw = THREE.WebGLRenderer['renderBufferDirect'];
type MaterialState = THREE.WebGLState['setMaterial'];

/** A renderer's own draw and material state, which the installed ones call. */
interface RowFaces {
  readonly draw: BufferDraw;
  /** Written by `turnStateFaces`, for the state three made last. */
  setMaterial: MaterialState;
  /** Written only by `drawWithRowFaces`, for the draw in progress. */
  isTurned: boolean;
}

/**
 * Turned clip y reverses each winding, and a peer three takes no patch, so the renderer's methods turn faces.
 * @notPerFrame a renderer installs its row faces once
 */
export function installGodotRowFaces(renderer: THREE.WebGLRenderer): void {
  if (installedRenderers.has(renderer)) return;
  installedRenderers.add(renderer);
  const faces: RowFaces = {
    draw: renderer.renderBufferDirect.bind(renderer),
    setMaterial: renderer.state.setMaterial,
    isTurned: false,
  };
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) =>
    drawWithRowFaces(faces, camera, scene, geometry, material, object, group);
  turnStateFaces(renderer.state, faces);
  // A restore makes a new state after three's own listener ran. A headless renderer has no canvas.
  renderer.domElement?.addEventListener('webglcontextrestored', () => turnStateFaces(renderer.state, faces));
}

/** @notPerFrame once per state three makes */
function turnStateFaces(state: THREE.WebGLState, faces: RowFaces): void {
  faces.setMaterial = state.setMaterial.bind(state);
  state.setMaterial = (material, frontFaceCW, clippingPlanes) =>
    faces.setMaterial(material, frontFaceCW !== faces.isTurned, clippingPlanes);
}

/** @perFrame */
function drawWithRowFaces(
  faces: RowFaces,
  camera: THREE.Camera,
  scene: THREE.Scene,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  object: THREE.Object3D,
  group: THREE.GeometryGroup
): void {
  const isOuterTurned = faces.isTurned;
  faces.isTurned = isTurnedForRender(camera) && material.name !== CLIP_PLANE_MATERIAL;
  try {
    faces.draw(camera, scene, geometry, material, object, group);
  } finally {
    faces.isTurned = isOuterTurned;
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

/**
 * `camera`, or a stand-in with its upright projection, for code that counts rows from the top through it.
 * @perFrame
 */
export function uprightCamera<C extends THREE.Camera>(camera: C): C {
  if (!drawsGodotRows(camera)) return camera;
  return uprightOf(camera, camera.projectionMatrix) as C;
}

// Only the lens is different. The camera remains the source of the live pose and clipping planes.
const uprightOf = matrixResult((_projection: THREE.Matrix4, camera) => {
  const upright = Object.create(camera) as THREE.Camera;
  upright.projectionMatrix = uprightProjection(camera, new THREE.Matrix4());
  upright.projectionMatrixInverse = upright.projectionMatrix.clone().invert();
  return upright;
});
