import * as THREE from 'three';
import { CAPTURE_NEAR, FACE_NORMALS } from '../../godot/rendering/environment/reflectionProbe.js';
import type { Vector3 } from '../../godot/math/vector.js';

/** What a capture's renders draw differently from the scene's own. */
export interface ProbeCapture {
  /** No environment: no sky, no ambient light and no fog (`render_forward_clustered.cpp:1819-1821`). */
  readonly isInterior: boolean;
  /** Whether the lights cast their shadows (`render_forward_clustered.cpp:1627-1630`). */
  readonly hasShadows: boolean;
  /** Whether the probe updates ALWAYS, so Godot draws its faces in every frame. */
  readonly isRealTime: boolean;
  /** The probe's `mesh_lod_threshold`, in place of the viewport's (renderer_scene_cull.cpp:3689). */
  readonly meshLodThreshold: number;
}

/**
 * Each face's up, beside its view direction in `FACE_NORMALS`. They match three's cube cameras, so
 * a face lands in its own face of a cube render target.
 */
const FACE_UPS: readonly THREE.Vector3[] = [
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, -1, 0),
];

/** Scratch for one frame or one face's pose, overwritten by each. */
const eye = new THREE.Vector3();
const target = new THREE.Vector3();
const position = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const scale = new THREE.Vector3();
const local = new THREE.Matrix4();

/** The probe's frame: its world transform without the scale, which the probe disables (`reflection_probe.cpp:304-308`). */
export function probeFrame(probeWorld: THREE.Matrix4): THREE.Matrix4 {
  probeWorld.decompose(position, rotation, scale);
  return new THREE.Matrix4().compose(position, rotation, scale.set(1, 1, 1));
}

/**
 * The cameras of a capture from `originOffset` in the probe's frame, each 90 degrees square from
 * Godot's near plane to its own far plane.
 * @perFrame
 */
export function captureCameras(
  probeWorld: THREE.Matrix4,
  originOffset: Vector3,
  farPlanes: readonly number[]
): THREE.PerspectiveCamera[] {
  const frame = probeFrame(probeWorld);
  eye.set(originOffset.x, originOffset.y, originOffset.z);
  const cameras: THREE.PerspectiveCamera[] = [];
  for (let face = 0; face < FACE_NORMALS.length; face++)
    cameras.push(faceCamera(frame, face, farPlanes[face]!));
  return cameras;
}

/** @perFrame */
function faceCamera(frame: THREE.Matrix4, face: number, farPlane: number): THREE.PerspectiveCamera {
  const normal = FACE_NORMALS[face]!;
  const camera = new THREE.PerspectiveCamera(90, 1, CAPTURE_NEAR, farPlane);
  target.set(eye.x + normal.x, eye.y + normal.y, eye.z + normal.z);
  local.identity().lookAt(eye, target, FACE_UPS[face]!).setPosition(eye);
  camera.matrixWorld.multiplyMatrices(frame, local);
  camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  // The render would otherwise compose the matrix again from the pose, losing the exact frame.
  camera.matrixAutoUpdate = false;
  camera.matrixWorldAutoUpdate = false;
  return camera;
}
