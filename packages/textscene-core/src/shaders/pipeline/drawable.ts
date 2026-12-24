import type * as THREE from 'three';
import { standInHostOf } from './drawPlace.js';

/** The objects three draws with a geometry and a material: a mesh, a line or points. */
export type Drawable = THREE.Mesh | THREE.Line | THREE.Points;

export type SkinDraw = THREE.Object3D & {
  godotSkeleton?: THREE.Skeleton | null;
};

/**
 * @canonical The skeleton of a skinned draw, including native points and lines
 * @perFrame
 */
export function drawSkeleton(object: SkinDraw): THREE.Skeleton | null {
  const draw = (standInHostOf(object) ?? object) as SkinDraw & Partial<THREE.SkinnedMesh>;
  return (draw.isSkinnedMesh ? draw.skeleton : draw.godotSkeleton) ?? null;
}

/**
 * @canonical Whether an object is a mesh
 * @perFrame
 */
export function isMesh(object: THREE.Object3D): object is THREE.Mesh {
  return (object as THREE.Mesh).isMesh === true;
}

/**
 * Whether `object` is a mesh, a line or points. Line segments and a line loop are lines.
 *
 * @canonical Whether an object is a mesh, a line or points
 * @perFrame
 */
export function isDrawable(object: THREE.Object3D): object is Drawable {
  const { isMesh, isLine, isPoints } = object as Partial<Record<'isMesh' | 'isLine' | 'isPoints', boolean>>;
  return isMesh === true || isLine === true || isPoints === true;
}

/**
 * An instanced, batched or skinned mesh's box covers its instances or pose; built on the first ask.
 *
 * @canonical The local bounding box of a drawable, its instances included
 * @perFrame
 */
export function drawableLocalBox(drawable: Drawable): THREE.Box3 {
  const boxed = drawable as Drawable & { boundingBox?: THREE.Box3 | null; computeBoundingBox?: () => void };
  if (boxed.boundingBox !== undefined) {
    if (boxed.boundingBox === null) boxed.computeBoundingBox!();
    return boxed.boundingBox!;
  }
  if (drawable.geometry.boundingBox === null) drawable.geometry.computeBoundingBox();
  return drawable.geometry.boundingBox!;
}
