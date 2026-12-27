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
export class DirectionalShadowBox {
  static readonly size = 10;

  constructor(readonly values: Float64Array) {}

  get left(): number {
    return this.values[0]!;
  }
  get right(): number {
    return this.values[1]!;
  }
  get top(): number {
    return this.values[2]!;
  }
  get bottom(): number {
    return this.values[3]!;
  }
  get near(): number {
    return this.values[4]!;
  }
  get far(): number {
    return this.values[5]!;
  }
  /** Both biases use world units. The depth bias takes Godot's sign. */
  get depthBias(): number {
    return this.values[6]!;
  }
  get normalBias(): number {
    return this.values[7]!;
  }
  /** renderer_scene_cull.cpp:2349 */
  get rangeBegin(): number {
    return this.values[8]!;
  }
  /** renderer_scene_cull.cpp:2340 */
  get zRange(): number {
    return this.values[9]!;
  }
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
const scratchMean = new THREE.Vector3();
const scratchSphere = new THREE.Sphere();
const scratchBasis = new THREE.Matrix4();

/**
 * The camera depths the light's shadow covers (`renderer_scene_cull.cpp:2143-2149`).
 * @perFrame
 */
export function viewSlice(
  input: Pick<DirectionalShadowFitInput, 'camera' | 'declaration'>,
  target: DirectionalShadowSlice
): DirectionalShadowSlice {
  const { camera, declaration } = input;
  return directionalShadowSlice(
    camera.near,
    camera.far,
    declaration.maxDistance,
    camera.isOrthographicCamera === true,
    target
  );
}

/** Fits each split's box on the light's axes. */
export class DirectionalShadowBoxFitter {
  readonly axes = new LightAxes();
  private readonly rays = Array.from({ length: CORNER_COUNT }, () => new THREE.Vector3());

  constructor(readonly input: DirectionalShadowFitInput) {
    this.prepare();
  }

  /** @perFrame */
  prepare(): void {
    const { input, axes } = this;
    // Match three's LightShadow.updateMatrices, including its choice of roll.
    scratchBasis.lookAt(input.lightPosition, input.targetPosition, input.up);
    scratchBasis.extractBasis(axes.x, axes.y, axes.z);
    readCameraRays(input.camera, this.rays);
  }

  /**
   * A box over a depth range of the view, or null for no finite box, as a non-invertible camera gives.
   * @perFrame
   */
  fit(
    depths: DirectionalShadowSlice,
    box: DirectionalShadowBox,
    casters?: THREE.Frustum
  ): DirectionalShadowBox | null {
    sliceCorners(this.input.camera, this.rays, depths, scratchCorners);
    return fitBox(this.input, this.axes, scratchCorners, box, casters);
  }
}

/** @perFrame */
function fitBox(
  input: DirectionalShadowFitInput,
  axes: LightAxes,
  corners: THREE.Vector3[],
  box: DirectionalShadowBox,
  casters?: THREE.Frustum
): DirectionalShadowBox | null {
  const { declaration, shadowMapSize } = input;
  const { center: centre, radius } = paddedSphere(corners, shadowMapSize);

  const centreX = axes.x.dot(centre);
  const centreY = axes.y.dot(centre);
  const centreZ = axes.z.dot(centre);
  // `renderer_scene_cull.cpp:2284`, `:2327`
  const zFar = centreZ - radius;
  const zNear = centreZ + radius + declaration.pancakeSize;
  const expansion = softShadowExpand(declaration.softShadowAngle, zNear - zFar);
  if (casters) fitCasterPlanes(casters, axes, corners, expansion);
  const halfWidth = radius + expansion;
  const step = directionalShadowSnapStep(halfWidth, shadowMapSize);
  const xMin = snapped(centreX - halfWidth, step);
  const xMax = snapped(centreX + halfWidth, step);
  const yMin = snapped(centreY - halfWidth, step);
  const yMax = snapped(centreY + halfWidth, step);

  const eyeX = axes.x.dot(input.lightPosition);
  const eyeY = axes.y.dot(input.lightPosition);
  const eyeZ = axes.z.dot(input.lightPosition);
  const { values } = box;
  values[0] = xMin - eyeX;
  values[1] = xMax - eyeX;
  values[2] = yMax - eyeY;
  values[3] = yMin - eyeY;
  values[4] = eyeZ - zNear;
  values[5] = eyeZ - zFar;
  // light_storage.cpp:723
  values[6] = -declaration.depthBias * (zNear - zFar);
  values[7] = declaration.normalBias * directionalShadowTexelSize(radius, shadowMapSize);
  values[8] = zNear;
  values[9] = zNear - zFar;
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

function isFiniteBox(box: DirectionalShadowBox): boolean {
  const { values } = box;
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
  return true;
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
 * Each split cuts the same four rays at different depths.
 * @perFrame
 */
function readCameraRays(camera: THREE.Camera, rays: THREE.Vector3[]): void {
  // Undo the lens offset only for the split. The tighter light cull takes the actual viewing frustum.
  const m = camera.projectionMatrix.elements;
  const orthogonal = m[11] === 0;
  const extent = orthogonal ? 1 : centredSplitExtent(m[0]!, m[8]!);
  const centreX = orthogonal ? m[12]! : -m[8]!;
  const centreY = orthogonal ? m[13]! : -m[9]!;
  for (let ray = 0; ray < NDC_CORNERS.length; ray++) {
    const x = centreX + NDC_CORNERS[ray]![0] * extent;
    const y = centreY + NDC_CORNERS[ray]![1] * extent;
    rays[2 * ray]!.set(x, y, -1).applyMatrix4(camera.projectionMatrixInverse);
    rays[2 * ray + 1]!.set(x, y, 1).applyMatrix4(camera.projectionMatrixInverse);
  }
}

/**
 * renderer_scene_cull.cpp:2206
 * @perFrame
 */
function sliceCorners(
  camera: THREE.Camera,
  rays: THREE.Vector3[],
  depths: DirectionalShadowSlice,
  corners: THREE.Vector3[]
): void {
  for (let index = 0; index < rays.length; index += 2) {
    const near = rays[index]!;
    const far = rays[index + 1]!;
    const span = far.z - near.z;
    const start = (-depths.near - near.z) / span;
    const end = (-depths.far - near.z) / span;
    corners[index]!.copy(near).lerp(far, start).applyMatrix4(camera.matrixWorld);
    corners[index + 1]!.copy(near).lerp(far, end).applyMatrix4(camera.matrixWorld);
  }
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
