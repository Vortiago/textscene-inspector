import * as THREE from 'three';
import { ProjectedObjects } from './projectedObjects.js';
import { cameraFrustum } from './cameraFrustum.js';
import { setNodeObject } from './nodeObject.js';
import type { SurfaceRepeat } from './repeats/surfaceRepeat.js';

/** An object three draws through a material: a mesh, points or lines. */
export type DrawnObject = THREE.Mesh | THREE.Points | THREE.Line;

/** One draw of an object. A run's first surface draws the run's instanced geometry. */
export interface Surface {
  readonly object: DrawnObject;
  readonly material: THREE.Material;
  readonly group: THREE.GeometryGroup | null;
  geometry: THREE.BufferGeometry;
  repeat?: SurfaceRepeat | null;
  /** three's `groupOrder`: the nearest Group's render order (r187 `WebGLRenderer.js:1872-1882`). */
  readonly groupOrder: number;
  readonly renderOrder: number;
  /** three's `materialVariant` (r187 `WebGLRenderLists.js:73`), zero until `fillSortFields`. */
  materialVariant: number;
  /** three's `z` (r187 `WebGLRenderer.js:1935-1952`), zero until `fillSortFields`. */
  z: number;
}

/** Scratch for one walk: three renders one scene at a time. */
const frustum = new THREE.Frustum();

/** What the walk in progress reads and writes. Written only by `visibleSurfaces`, which sets all of it. */
const walk = {
  camera: null as THREE.Camera | null,
  isDrawn: ((_material: THREE.Material, _arg: unknown) => false) as (
    material: THREE.Material,
    arg: unknown
  ) => boolean,
  arg: undefined as unknown,
  surfaces: [] as Surface[],
};

/**
 * `isDrawn` takes `arg` as its second argument, so a caller passes a function kept at module level.
 *
 * @canonical The surfaces of a scene that a camera sees
 * @perFrame
 */
export function visibleSurfaces<Arg = undefined>(
  scene: THREE.Scene,
  camera: THREE.Camera,
  isDrawn: (material: THREE.Material, arg: Arg) => boolean,
  arg?: Arg
): Surface[] {
  walk.camera = camera;
  walk.isDrawn = isDrawn as typeof walk.isDrawn;
  walk.arg = arg;
  walk.surfaces = [];
  const projected = ProjectedObjects.forView(scene, camera);
  if (projected) {
    for (let i = 0; i < projected.objects.length; i++) {
      collectObjectSurfaces(projected.objects[i]!, projected.orders[i]!);
    }
  } else {
    cameraFrustum(camera, frustum);
    walkVisible(scene, 0);
  }
  return walk.surfaces;
}

/** @perFrame */
const isDrawnObject = (object: THREE.Object3D): object is DrawnObject => {
  const { isMesh, isPoints, isLine } = object as Partial<THREE.Mesh & THREE.Points & THREE.Line>;
  return isMesh === true || isPoints === true || isLine === true;
};

/**
 * `traverseVisible` with the group order three carries down its own walk (r187 `WebGLRenderer.js:1872-1882`).
 * @perFrame
 */
function walkVisible(object: THREE.Object3D, groupOrder: number): void {
  if (!object.visible) return;
  const isGroupSeen = (object as THREE.Group).isGroup && object.layers.test(walk.camera!.layers);
  const order = isGroupSeen ? object.renderOrder : groupOrder;
  collectSurfaces(object, order);
  const { children } = object;
  for (let index = 0; index < children.length; index++) walkVisible(children[index]!, order);
}

/** @perFrame */
function collectSurfaces(child: THREE.Object3D, groupOrder: number): void {
  if (!isDrawnObject(child) || !child.layers.test(walk.camera!.layers)) return;
  if (child.frustumCulled && !frustum.intersectsObject(child)) return;
  collectObjectSurfaces(child, groupOrder);
}

/** @perFrame */
function collectObjectSurfaces(object: DrawnObject, groupOrder: number): void {
  const { geometry, material } = object;
  if (!Array.isArray(material)) {
    if (isShown(material)) pushSurface(object, material, null, groupOrder);
    return;
  }
  const { groups } = geometry;
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]!;
    const surface = material[group.materialIndex ?? 0];
    if (surface && isShown(surface)) pushSurface(object, surface, group, groupOrder);
  }
}

/** @perFrame */
function pushSurface(
  object: DrawnObject,
  material: THREE.Material,
  group: THREE.GeometryGroup | null,
  groupOrder: number
): void {
  const { geometry, renderOrder } = object;
  walk.surfaces.push({
    object,
    material,
    group,
    geometry,
    groupOrder,
    renderOrder,
    materialVariant: 0,
    z: 0,
  });
}

/** @perFrame */
function isShown(material: THREE.Material): boolean {
  return material.visible && walk.isDrawn(material, walk.arg);
}

/** Written only by `drawSurface`, true over its surface's before-hook. */
let isOutsideListHook = false;

/**
 * Whether the surface hook in progress belongs to a draw outside three's render list, such as a prepass.
 * @perFrame
 */
export function drawsOutsideList(): boolean {
  return isOutsideListHook;
}

/**
 * Draws `surface` with `drawn` between the hooks three runs around a draw (`WebGLRenderer.js:2168`).
 *
 * @canonical A draw of one surface outside three's render list
 * @perFrame
 */
export function drawSurface(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surface: Surface,
  drawn: THREE.Material
): void {
  const { object, material, group, geometry } = surface;
  // three's hooks and draw take a null group for an object of one material, typed as a group.
  const hookGroup = group as unknown as THREE.Group;
  setNodeObject(renderer, object, drawn);
  isOutsideListHook = true;
  try {
    object.onBeforeRender(renderer, scene, camera, geometry, material, hookGroup);
  } finally {
    isOutsideListHook = false;
  }
  object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
  object.normalMatrix.getNormalMatrix(object.modelViewMatrix);
  drawn.onBeforeRender(renderer, scene, camera, geometry, object, hookGroup);
  renderer.renderBufferDirect(camera, scene, geometry, drawn, object, group as THREE.GeometryGroup);
  object.onAfterRender(renderer, scene, camera, geometry, material, hookGroup);
}
