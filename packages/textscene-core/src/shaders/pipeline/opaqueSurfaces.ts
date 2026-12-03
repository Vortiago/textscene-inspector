import * as THREE from 'three';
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

/**
 * Every visible surface of `scene` in `camera`'s layers and frustum that `isDrawn` keeps, in scene order.
 *
 * @canonical The surfaces of a scene that a camera sees
 */
export function visibleSurfaces(
  scene: THREE.Scene,
  camera: THREE.Camera,
  isDrawn: (material: THREE.Material) => boolean
): Surface[] {
  cameraFrustum(camera, frustum);
  const surfaces: Surface[] = [];
  scene.traverseVisible((child) => {
    if (!isDrawnObject(child) || !child.layers.test(camera.layers)) return;
    if (child.frustumCulled && !frustum.intersectsObject(child)) return;
    surfaces.push(...objectSurfaces(child, (material) => material.visible && isDrawn(material)));
  });
  return surfaces;
}

const isDrawnObject = (object: THREE.Object3D): object is DrawnObject => {
  const { isMesh, isPoints, isLine } = object as Partial<THREE.Mesh & THREE.Points & THREE.Line>;
  return isMesh === true || isPoints === true || isLine === true;
};

function objectSurfaces(object: DrawnObject, isDrawn: (material: THREE.Material) => boolean): Surface[] {
  const { geometry, material } = object;
  if (!Array.isArray(material)) return isDrawn(material) ? [{ object, material, group: null }] : [];
  return geometry.groups.flatMap((group) => {
    const surface = material[group.materialIndex ?? 0];
    return surface && isDrawn(surface) ? [{ object, material: surface, group }] : [];
  });
}

/**
 * Draws `surface` with `drawn` between the hooks three runs around a draw (`WebGLRenderer.js:2168`).
 *
 * @canonical A draw of one surface outside three's render list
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
  object.onBeforeRender(renderer, scene, camera, object.geometry, material, hookGroup);
  object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
  object.normalMatrix.getNormalMatrix(object.modelViewMatrix);
  drawn.onBeforeRender(renderer, scene, camera, object.geometry, object, hookGroup);
  renderer.renderBufferDirect(camera, scene, object.geometry, drawn, object, group as THREE.GeometryGroup);
  object.onAfterRender(renderer, scene, camera, object.geometry, material, hookGroup);
}
