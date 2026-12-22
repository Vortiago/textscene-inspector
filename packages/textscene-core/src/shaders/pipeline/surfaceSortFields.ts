import * as THREE from 'three';
import type { DrawnObject, Surface } from './opaqueSurfaces.js';

/** Scratch, written only by `fillSortFields` and `depthOf`. */
const viewProjection = new THREE.Matrix4();
const clip = new THREE.Vector4();

/**
 * Writes the variant and depth of each surface, for a walk that sorts its surfaces as three's list does.
 * @perFrame
 */
export function fillSortFields(surfaces: readonly Surface[], camera: THREE.Camera): void {
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  for (let index = 0; index < surfaces.length; index++) {
    const surface = surfaces[index]!;
    const z = depthOf(surface.object);
    surface.materialVariant = variantOf(surface.object);
    // Reversed depth turns the clip depth over, so three negates it (r187 `WebGLRenderLists.js:126`).
    surface.z = camera.reversedDepth ? -z : z;
  }
}

/** @perFrame */
function variantOf(object: DrawnObject): number {
  const { isInstancedMesh, isSkinnedMesh } = object as Partial<THREE.InstancedMesh & THREE.SkinnedMesh>;
  return (isInstancedMesh === true ? 2 : 0) + (isSkinnedMesh === true ? 1 : 0);
}

/** @perFrame */
function depthOf(object: DrawnObject): number {
  const { center } = boundingSphereOf(object);
  clip.set(center.x, center.y, center.z, 1);
  return clip.applyMatrix4(object.matrixWorld).applyMatrix4(viewProjection).z;
}

/**
 * The object's own sphere where it has one, as an instanced or skinned mesh does, else its geometry's.
 * @perFrame
 */
function boundingSphereOf(object: DrawnObject): THREE.Sphere {
  const own = object as Partial<Pick<THREE.InstancedMesh, 'boundingSphere' | 'computeBoundingSphere'>>;
  if (own.boundingSphere === undefined) {
    const { geometry } = object;
    if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
    return geometry.boundingSphere!;
  }
  if (own.boundingSphere === null) own.computeBoundingSphere!();
  return own.boundingSphere!;
}
