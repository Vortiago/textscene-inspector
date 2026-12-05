/**
 * Fits a Camera3D's three camera to the aspect of the viewport it renders, as Godot rebuilds the
 * projection from `fov`, `size`, `keep_aspect` and `frustum_offset` for each viewport
 * (`camera_3d.cpp:268-283`).
 */
import type * as THREE from 'three';
import {
  frustumForAspect,
  getFovy,
  inverse,
  orthogonalForAspect,
  perspective,
  type Matrix,
} from '../../godot/math/projection.js';
import { radToDeg } from '../../godot/math/math.js';
import { Camera3DKeepAspect, Camera3DProjectionType } from '../../godot/scene/camera3d.js';
import type { EnumValue } from '../../godot/classdb/enumNames.js';

/** The Camera3D properties that the projection takes, before the viewport aspect. */
export interface CameraLens {
  projection: EnumValue<typeof Camera3DProjectionType>;
  fov: number;
  size: number;
  keepAspect: EnumValue<typeof Camera3DKeepAspect>;
  frustumOffset: { x: number; y: number };
}

interface LensFit {
  lens: CameraLens;
  aspect: number | null;
}

/**
 * A three camera identified by its own flags, not `instanceof`, so detection survives a second
 * copy of three, such as the test renderer's.
 */
export type CameraLike = THREE.Camera & {
  isPerspectiveCamera?: boolean;
  isOrthographicCamera?: boolean;
};

type FittableCamera = CameraLike & { userData: { lensFit?: LensFit } };

/** Records the lens that `fitToAspect` reads. The aspect of an earlier fit stays. */
export function setLens(camera: THREE.Camera, lens: CameraLens): void {
  const fittable = camera as FittableCamera;
  fittable.userData.lensFit = { lens, aspect: fittable.userData.lensFit?.aspect ?? null };
}

/** Rebuilds the projection for `aspect`. A camera with no lens is not a Camera3D, so it stays. */
export function fitToAspect(camera: THREE.Camera, aspect: number): void {
  const fittable = camera as FittableCamera;
  const fit = fittable.userData.lensFit;
  if (!fit) return;
  fit.aspect = aspect;
  if (fittable.isOrthographicCamera) fitOrthographic(camera as THREE.OrthographicCamera, fit.lens, aspect);
  if (fittable.isPerspectiveCamera) fitPerspective(camera as THREE.PerspectiveCamera, fit.lens, aspect);
  // After the perspective fit, which sets the aspect the frustum's width reads.
  if (fit.lens.projection === Camera3DProjectionType.FRUSTUM) {
    fitFrustum(camera as THREE.PerspectiveCamera, fit.lens, aspect);
  }
  // Godot's real_t matrix, not three's double one: a position rebuilt from far depth reads the last bits.
  const projection = lensProjection(fit.lens, aspect, camera as THREE.PerspectiveCamera);
  camera.projectionMatrix.fromArray(projection);
  camera.projectionMatrixInverse.fromArray(inverse(projection));
}

/** `RendererSceneCull::_render_camera` (`renderer_scene_cull.cpp:2626-2654`) builds the projection. */
function lensProjection(
  lens: CameraLens,
  aspect: number,
  { near, far }: { near: number; far: number }
): Matrix {
  const f = Math.fround;
  const isFlipped = lens.keepAspect === Camera3DKeepAspect.KEEP_WIDTH;
  const [realAspect, realNear, realFar] = [f(aspect), f(near), f(far)];
  if (lens.projection === Camera3DProjectionType.ORTHOGONAL) {
    return orthogonalForAspect(f(lens.size), realAspect, realNear, realFar, isFlipped);
  }
  if (lens.projection === Camera3DProjectionType.FRUSTUM) {
    const offset = { x: f(lens.frustumOffset.x), y: f(lens.frustumOffset.y) };
    return frustumForAspect(f(lens.size), realAspect, offset, realNear, realFar, isFlipped);
  }
  return perspective(f(lens.fov), realAspect, realNear, realFar, isFlipped);
}

/** The aspect of the last fit, or null for a camera never fitted. */
export function fittedAspect(camera: THREE.Camera): number | null {
  return (camera as FittableCamera).userData.lensFit?.aspect ?? null;
}

/** `Projection::set_orthogonal` (`projection.cpp:356-362`): `size` is the full kept extent. */
function fitOrthographic(camera: THREE.OrthographicCamera, lens: CameraLens, aspect: number): void {
  const width = lens.keepAspect === Camera3DKeepAspect.KEEP_WIDTH ? lens.size : lens.size * aspect;
  camera.left = -width / 2;
  camera.right = width / 2;
  camera.top = width / aspect / 2;
  camera.bottom = -width / aspect / 2;
  camera.updateProjectionMatrix();
}

/** three's fov is vertical. Under KEEP_WIDTH Godot's is horizontal (`projection.cpp:252-255`). */
function fitPerspective(camera: THREE.PerspectiveCamera, lens: CameraLens, aspect: number): void {
  camera.fov = lens.keepAspect === Camera3DKeepAspect.KEEP_WIDTH ? getFovy(lens.fov, 1 / aspect) : lens.fov;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

/** `Projection::set_frustum` (`projection.cpp:396-402`). three's view offset holds `frustum_offset`. */
function fitFrustum(camera: THREE.PerspectiveCamera, lens: CameraLens, aspect: number): void {
  const isWidthKept = lens.keepAspect === Camera3DKeepAspect.KEEP_WIDTH;
  const height = isWidthKept ? lens.size / aspect : lens.size;
  const width = height * aspect;
  camera.fov = radToDeg(2 * Math.atan(height / 2 / camera.near));
  camera.setViewOffset(width, height, lens.frustumOffset.x, -lens.frustumOffset.y, width, height);
}
