/**
 * How much of the screen an omni or spot light's range covers, as Godot measures it to choose the
 * light's shadow slot (`servers/rendering/renderer_scene_cull.cpp:3405-3467`): the diameter the range
 * projects onto the camera's near plane, over the sum of that plane's half extents.
 */

import * as THREE from 'three';
import { CMP_EPSILON, isZeroApprox } from '../../../godot/math/math.js';
import { uprightProjection } from '../../pipeline/godotRows.js';
import type { ViewingCamera } from '../directional/fitDirectionalShadowBox.js';

type CoverageTarget = { coverage: number };

// omni and spot overwrite both endpoints per light. measure projects them in place.
const scratchNear = new THREE.Vector3();
const scratchFar = new THREE.Vector3();
// ShadowCoverage.set overwrites these vectors for each perspective camera and keeps only the plane.
const scratchBack = new THREE.Vector3();
const scratchForward = new THREE.Vector3();
const scratchCoplanar = new THREE.Vector3();
// viewportHalfExtentSum overwrites the projection for each camera.
const scratchProjection = new THREE.Matrix4();
// intersectSegment overwrites this for each projected endpoint.
const scratchSegment = new THREE.Vector3();

/** The lights in one fit share the same near plane and viewport. */
export class ShadowCoverage {
  private readonly right = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly plane = new THREE.Plane();
  private near = 0;
  private orthogonal = false;
  private extentSum = 0;

  /** @perFrame */
  set(camera: ViewingCamera): this {
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.near = camera.near;
    this.orthogonal = camera.isOrthographicCamera === true;
    this.extentSum = viewportHalfExtentSum(camera);
    if (!this.orthogonal) {
      this.eye.setFromMatrixPosition(camera.matrixWorld);
      // renderer_scene_cull.cpp:3411
      const back = scratchBack.setFromMatrixColumn(camera.matrixWorld, 2);
      this.plane.setFromNormalAndCoplanarPoint(
        scratchForward.copy(back).negate(),
        scratchCoplanar.copy(this.eye).addScaledVector(back, -camera.near)
      );
    }
    return this;
  }

  /** @perFrame */
  omni(position: THREE.Vector3, range: number, target: CoverageTarget): void {
    scratchNear.copy(position);
    scratchFar.copy(position).addScaledVector(this.right, range);
    this.measure(target);
  }

  /** @perFrame */
  spot(
    position: THREE.Vector3,
    direction: THREE.Vector3,
    range: number,
    angle: number,
    target: CoverageTarget
  ): void {
    const base = scratchNear.copy(position).addScaledVector(direction, range * Math.cos(angle));
    scratchFar.copy(base).addScaledVector(this.right, range * Math.sin(angle));
    this.measure(target);
  }

  /** @perFrame */
  private measure(target: CoverageTarget): void {
    if (!this.orthogonal) {
      mapOntoNearPlane(scratchNear, this.eye, this.plane, this.near);
      mapOntoNearPlane(scratchFar, this.eye, this.plane, this.near);
    }
    target.coverage = (scratchNear.distanceTo(scratchFar) * 2) / this.extentSum;
  }
}

/**
 * `renderer_scene_cull.cpp:3426-3435`. A point nearer than the near plane takes `-zn` as its world z,
 * which Godot calls a small hack to keep the size constant. A segment from the eye that misses the
 * plane leaves the point where it is.
 */
function mapOntoNearPlane(
  point: THREE.Vector3,
  eye: THREE.Vector3,
  nearPlane: THREE.Plane,
  zNear: number
): void {
  if (nearPlane.distanceToPoint(point) < 0) point.z = -zNear;
  intersectSegment(nearPlane, eye, point, point);
}

/**
 * `Plane::intersects_segment` (`core/math/plane.cpp:118-136`), which accepts a hit up to
 * `CMP_EPSILON` past either end. three's `Plane.intersectLine` accepts none past them. A hit goes
 * into `target`, which may be `end`, and a miss leaves `target` as it is.
 */
function intersectSegment(
  plane: THREE.Plane,
  begin: THREE.Vector3,
  end: THREE.Vector3,
  target: THREE.Vector3
): void {
  const segment = scratchSegment.copy(begin).sub(end);
  const den = plane.normal.dot(segment);
  if (isZeroApprox(den)) return;
  // three's plane keeps `normal · p + constant = 0`, so Godot's `d` is `-constant`.
  const dist = (plane.normal.dot(begin) + plane.constant) / den;
  if (dist < -CMP_EPSILON || dist > 1 + CMP_EPSILON) return;
  target.copy(begin).addScaledVector(segment, -dist);
}

/**
 * The sum of the near plane's half width and height, from `Projection::get_viewport_half_extents`
 * (`core/math/projection.cpp:418-425`). three's `elements` are column-major, so Godot's
 * `columns[c][r]` is `elements[c * 4 + r]`.
 */
function viewportHalfExtentSum(camera: ViewingCamera): number {
  const m = uprightProjection(camera, scratchProjection).elements;
  const w = -camera.near * m[11]! + m[15]!;
  return w / m[0]! + w / m[5]!;
}
