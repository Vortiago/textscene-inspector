import * as THREE from 'three';
import { snapped } from '../../../godot/math/math.js';
import {
  DIRECTIONAL_SHADOW_CASTER_CULL_REACH,
  centredSplitExtent,
  directionalShadowSlice,
  directionalShadowSnapStep,
  directionalShadowTexelSize,
  texelPaddedRadius,
  type DirectionalShadowSlice,
} from '../../../godot/rendering/lights/directionalShadow.js';
import { softShadowExpand } from '../../../godot/rendering/lights/directionalSoftShadow.js';
import type { DirectionalShadowDeclaration } from './declaration.js';

/** A camera with a depth range, whose world and projection matrices are current. */
export type ViewingCamera = THREE.Camera & {
  near: number;
  far: number;
  isOrthographicCamera?: boolean;
};

/**
 * A bare `THREE.Camera` has no depth range.
 * @perFrame
 */
export function isViewingCamera(camera: THREE.Camera): camera is ViewingCamera {
  const candidate = camera as Partial<ViewingCamera>;
  return typeof candidate.near === 'number' && typeof candidate.far === 'number';
}

export interface DirectionalShadowFitInput {
  camera: ViewingCamera;
  /** Where three puts the shadow camera: the light's world position. */
  lightPosition: THREE.Vector3;
  /** What the shadow camera looks at: the light target's world position. */
  targetPosition: THREE.Vector3;
  /** The shadow camera's `up`, which three's `lookAt` rolls the box by. */
  up: THREE.Vector3;
  declaration: DirectionalShadowDeclaration;
  shadowMapSize: number;
}

/** The shadow camera's frustum relative to the light, where `near` and `far` are depths along -Z. */
export interface DirectionalShadowBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  /** The declared depth bias in world units, for this box's depth, with Godot's sign. */
  depthBias: number;
  /** The declared normal bias in world units, for this box's texel size. */
  normalBias: number;
  /** Godot's `range_begin` (`renderer_scene_cull.cpp:2349`): the box's light side along the light's +Z. */
  rangeBegin: number;
  /** Godot's `farplane` (`renderer_scene_cull.cpp:2340`): the depth from `rangeBegin` to the far side. */
  zRange: number;
}

/** The light's axes, as three's `lookAt` builds them. +Z points back towards the light. */
export class LightAxes {
  readonly x = new THREE.Vector3();
  readonly y = new THREE.Vector3();
  readonly z = new THREE.Vector3();
}

const NDC_CORNERS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

const CORNER_COUNT = 2 * NDC_CORNERS.length;

/** Scratch for the fit on every render, valid until the next box is fitted. No fitted box keeps one. */
const scratchCorners = Array.from({ length: CORNER_COUNT }, () => new THREE.Vector3());
const scratchOnNearPlane = new THREE.Vector3();
const scratchOnFarPlane = new THREE.Vector3();
const scratchMean = new THREE.Vector3();
const scratchSphere = new THREE.Sphere();
const scratchBasis = new THREE.Matrix4();

/**
 * The camera depths the light's shadow covers (`renderer_scene_cull.cpp:2143-2149`).
 * @perFrame
 */
export function viewSlice(
  input: Pick<DirectionalShadowFitInput, 'camera' | 'declaration'>
): DirectionalShadowSlice {
  const { camera, declaration } = input;
  return directionalShadowSlice(
    camera.near,
    camera.far,
    declaration.maxDistance,
    camera.isOrthographicCamera === true
  );
}

/** Fits each split's box on the light's axes. */
export class DirectionalShadowBoxFitter {
  /** @perFrame */
  constructor(
    private readonly input: DirectionalShadowFitInput,
    private readonly axes = new LightAxes()
  ) {
    // Match three's LightShadow.updateMatrices, including its choice of roll.
    scratchBasis.lookAt(input.lightPosition, input.targetPosition, input.up);
    scratchBasis.extractBasis(axes.x, axes.y, axes.z);
  }

  /**
   * A box over a depth range of the view, or null for no finite box, as a non-invertible camera gives.
   * @perFrame
   */
  fit(depths: DirectionalShadowSlice, casters?: THREE.Frustum): DirectionalShadowBox | null {
    return fitBox(this.input, this.axes, depths, casters);
  }
}

/** @perFrame */
function fitBox(
  input: DirectionalShadowFitInput,
  axes: LightAxes,
  depths: DirectionalShadowSlice,
  casters?: THREE.Frustum
): DirectionalShadowBox | null {
  const { camera, declaration, shadowMapSize } = input;
  const { center: centre, radius } = paddedSphere(
    writeCameraSliceCorners(camera, depths.near, depths.far, scratchCorners),
    shadowMapSize
  );

  const centreX = axes.x.dot(centre);
  const centreY = axes.y.dot(centre);
  const centreZ = axes.z.dot(centre);
  // `renderer_scene_cull.cpp:2284`, `:2327`
  const zFar = centreZ - radius;
  const zNear = centreZ + radius + declaration.pancakeSize;
  const expansion = softShadowExpand(declaration.softShadowAngle, zNear - zFar);
  if (casters) fitCasterPlanes(casters, axes, scratchCorners, expansion);
  const halfWidth = radius + expansion;
  const step = directionalShadowSnapStep(halfWidth, shadowMapSize);
  const xMin = snapped(centreX - halfWidth, step);
  const xMax = snapped(centreX + halfWidth, step);
  const yMin = snapped(centreY - halfWidth, step);
  const yMax = snapped(centreY + halfWidth, step);

  const eyeX = axes.x.dot(input.lightPosition);
  const eyeY = axes.y.dot(input.lightPosition);
  const eyeZ = axes.z.dot(input.lightPosition);
  const box: DirectionalShadowBox = {
    left: xMin - eyeX,
    right: xMax - eyeX,
    bottom: yMin - eyeY,
    top: yMax - eyeY,
    near: eyeZ - zNear,
    far: eyeZ - zFar,
    // light_storage.cpp:723
    depthBias: -declaration.depthBias * (zNear - zFar),
    normalBias: declaration.normalBias * directionalShadowTexelSize(radius, shadowMapSize),
    rangeBegin: zNear,
    zRange: zNear - zFar,
  };
  return isFiniteBox(box) ? box : null;
}

/**
 * Take the extrema before padding or snapping the camera (renderer_scene_cull.cpp:2233-2260,2289-2323).
 * @perFrame
 */
function fitCasterPlanes(
  target: THREE.Frustum,
  axes: LightAxes,
  corners: THREE.Vector3[],
  expand: number
): void {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < corners.length; i++) {
    const corner = corners[i]!;
    const x = axes.x.dot(corner);
    const y = axes.y.dot(corner);
    const z = axes.z.dot(corner);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }
  // three's frustum normals point inwards. Godot's point outwards.
  const planes = target.planes;
  planes[0]!.set(axes.x, maxX + expand).normal.negate();
  planes[1]!.set(axes.x, expand - minX);
  planes[2]!.set(axes.y, maxY + expand).normal.negate();
  planes[3]!.set(axes.y, expand - minY);
  planes[4]!.set(axes.z, maxZ + DIRECTIONAL_SHADOW_CASTER_CULL_REACH).normal.negate();
  planes[5]!.set(axes.z, -minZ);
}

/** Field by field, so the check builds no array on every render. */
function isFiniteBox(box: DirectionalShadowBox): boolean {
  return (
    Number.isFinite(box.left) &&
    Number.isFinite(box.right) &&
    Number.isFinite(box.top) &&
    Number.isFinite(box.bottom) &&
    Number.isFinite(box.near) &&
    Number.isFinite(box.far) &&
    Number.isFinite(box.depthBias) &&
    Number.isFinite(box.normalBias) &&
    Number.isFinite(box.rangeBegin) &&
    Number.isFinite(box.zRange)
  );
}

/**
 * The slice corners' sphere (`renderer_scene_cull.cpp:2268-2282`), padded by one texel.
 * @perFrame
 */
function paddedSphere(corners: THREE.Vector3[], shadowMapSize: number): THREE.Sphere {
  const sphere = meanCentredSphere(corners);
  sphere.radius = texelPaddedRadius(sphere.radius, shadowMapSize);
  return sphere;
}

/**
 * Writes the eight view corners between two depths into `corners` (`renderer_scene_cull.cpp:2206`).
 * @perFrame
 */
function writeCameraSliceCorners(
  camera: THREE.Camera,
  nearDepth: number,
  farDepth: number,
  corners: THREE.Vector3[]
): THREE.Vector3[] {
  // Undo the lens offset only for the split. The tighter light cull takes the actual viewing frustum.
  const m = camera.projectionMatrix.elements;
  const orthogonal = m[11] === 0;
  const extent = orthogonal ? 1 : centredSplitExtent(m[0]!, m[8]!);
  const centreX = orthogonal ? m[12]! : -m[8]!;
  const centreY = orthogonal ? m[13]! : -m[9]!;
  for (let ray = 0; ray < NDC_CORNERS.length; ray++) {
    const x = centreX + NDC_CORNERS[ray]![0] * extent;
    const y = centreY + NDC_CORNERS[ray]![1] * extent;
    scratchOnNearPlane.set(x, y, -1).applyMatrix4(camera.projectionMatrixInverse);
    scratchOnFarPlane.set(x, y, 1).applyMatrix4(camera.projectionMatrixInverse);
    writeCornerAtDepth(camera, nearDepth, corners[2 * ray]!);
    writeCornerAtDepth(camera, farDepth, corners[2 * ray + 1]!);
  }
  return corners;
}

/** Cuts the ray through the two scratch plane points at `depth`, in world space. */
function writeCornerAtDepth(camera: THREE.Camera, depth: number, corner: THREE.Vector3): void {
  pointAtDepth(scratchOnNearPlane, scratchOnFarPlane, depth, corner).applyMatrix4(camera.matrixWorld);
}

/**
 * The sphere round the points' mean (`renderer_scene_cull.cpp:2268-2280`).
 * @perFrame
 */
function meanCentredSphere(points: THREE.Vector3[]): THREE.Sphere {
  scratchMean.set(0, 0, 0);
  for (let index = 0; index < points.length; index++) scratchMean.add(points[index]!);
  return scratchSphere.setFromPoints(points, scratchMean.divideScalar(points.length));
}

/** Writes into `target` the point on the view-space line through `a` and `b` at `depth` along -Z. */
function pointAtDepth(
  a: THREE.Vector3,
  b: THREE.Vector3,
  depth: number,
  target: THREE.Vector3
): THREE.Vector3 {
  const t = (-depth - a.z) / (b.z - a.z);
  return target.copy(a).lerp(b, t);
}
