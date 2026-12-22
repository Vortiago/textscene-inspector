import * as THREE from 'three';
import { ProjectedObjects } from './projectedObjects.js';
import { cameraFrustum } from './cameraFrustum.js';
import { setNodeObject } from './nodeObject.js';

/** An object three draws through a material: a mesh, points or lines. */
export type DrawnObject = THREE.Mesh | THREE.Points | THREE.Line;

/** One draw of an object: its material, and its draw group, null for an object of one material. */
export interface Surface {
  readonly object: DrawnObject;
  readonly material: THREE.Material;
  readonly group: THREE.GeometryGroup | null;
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
    for (let i = 0; i < projected.objects.length; i++) collectObjectSurfaces(projected.objects[i]!);
  } else {
    cameraFrustum(camera, frustum);
    // eslint-disable-next-line frame/no-scene-traversal -- Standalone shader users supply no camera list.
    scene.traverseVisible(collectSurfaces);
  }
  return walk.surfaces;
}

/** @perFrame */
const isDrawnObject = (object: THREE.Object3D): object is DrawnObject => {
  const { isMesh, isPoints, isLine } = object as Partial<THREE.Mesh & THREE.Points & THREE.Line>;
  return isMesh === true || isPoints === true || isLine === true;
};

/** @perFrame */
function collectSurfaces(child: THREE.Object3D): void {
  if (!isDrawnObject(child) || !child.layers.test(walk.camera!.layers)) return;
  if (child.frustumCulled && !frustum.intersectsObject(child)) return;
  collectObjectSurfaces(child);
}

/** @perFrame */
function collectObjectSurfaces(object: DrawnObject): void {
  const { geometry, material } = object;
  if (!Array.isArray(material)) {
    if (isShown(material)) walk.surfaces.push({ object, material, group: null });
    return;
  }
  const { groups } = geometry;
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]!;
    const surface = material[group.materialIndex ?? 0];
    if (surface && isShown(surface)) walk.surfaces.push({ object, material: surface, group });
  }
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
  const { object, material, group } = surface;
  // three's hooks and draw take a null group for an object of one material, typed as a group.
  const hookGroup = group as unknown as THREE.Group;
  setNodeObject(renderer, object, drawn);
  isOutsideListHook = true;
  try {
    object.onBeforeRender(renderer, scene, camera, object.geometry, material, hookGroup);
  } finally {
    isOutsideListHook = false;
  }
  object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
  object.normalMatrix.getNormalMatrix(object.modelViewMatrix);
  drawn.onBeforeRender(renderer, scene, camera, object.geometry, object, hookGroup);
  renderer.renderBufferDirect(camera, scene, object.geometry, drawn, object, group as THREE.GeometryGroup);
  object.onAfterRender(renderer, scene, camera, object.geometry, material, hookGroup);
}
