/**
 * The THREE.Skeleton a scene Skeleton3D's skin gives a mesh. A skinned mesh draws detached from its
 * skeleton, so each bone carries the skin matrix of its bind in its world matrix, in mesh space,
 * and an identity inverse: three then skins a vertex by the weighted sum of those matrices, as
 * `skeleton.glsl:248-291` does. An AnimationPlayer that writes bone poses to the Skeleton3D moves
 * the skin in place, through the matrices of the bones, and builds nothing again.
 */

import { maxOf } from '../../godot/math/extremes.js';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Transform3D } from '../../godot/math/transform3d.js';
import type { BoundSkin } from '../../nodes/3d/skeleton3d/skeletonBindings.js';
import type { BoneSample } from '../../nodes/3d/skeleton3d/poseSample.js';
import { useAnimatedBonePoses } from '../contexts/AnimatedBonePosesContext.js';
import { setMatrixFromTransform3D } from '../nodeTreeTransforms.js';
import { sameData } from '../../utils/sameData.js';
import { useByValue } from '../hooks/useByValue.js';
import { surfaceBoneCounts, surfaceSkinBounds } from '../../resources/meshes/godotSurface.js';
import { useDisposeOnRelease } from '../useDisposeOnRelease.js';
import type { SurfacedPart } from './meshContent.js';

/**
 * A bone of a skin with no bind at all. The bone buffer Godot allocates for it stays zero
 * (`mesh_storage.cpp:2358`), and a zero matrix collapses the vertex.
 */
const MISSING_BONE_MATRIX = new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);

/** A point or line in another part can use a higher joint than the triangles do. */
function boneCountOf(parts: readonly SurfacedPart[]): number {
  let count = 0;
  for (const part of parts) {
    const counts = surfaceBoneCounts(part.geometry);
    if (counts) count = Math.max(count, maxOf(counts));
  }
  return count;
}

/**
 * Whether Godot draws nothing of the mesh: every surface addresses more bones than the skin binds.
 * `mesh_get_aabb` skips such a surface (`mesh_storage.cpp:729-730`), so an instance whose surfaces
 * are all skipped has no bounds, and `_update_instance` never places it (`renderer_scene_cull.cpp:1679`).
 * A skin with no bind keeps the mesh's own bounds (`mesh_storage.cpp:716`), and its vertices collapse.
 */
export function isOutgrownBySkin(geometry: THREE.BufferGeometry | undefined, bindCount: number): boolean {
  if (!geometry || bindCount === 0) return false;
  const stored = surfaceSkinBounds(geometry);
  return (
    surfaceBoneCounts(geometry)?.every((count, i) => (stored?.[i]?.bones.length ?? count) > bindCount) ??
    false
  );
}

function writeBoneMatrix(target: THREE.Matrix4, skinMatrix: Transform3D | undefined): void {
  if (skinMatrix) setMatrixFromTransform3D(target, skinMatrix);
  else target.copy(MISSING_BONE_MATRIX);
}

function boneOf(skinMatrix: Transform3D | undefined): THREE.Bone {
  const bone = new THREE.Bone();
  // Never in a scene graph, so nothing recomputes the world matrix written here.
  bone.matrixAutoUpdate = false;
  bone.matrixWorldAutoUpdate = false;
  writeBoneMatrix(bone.matrixWorld, skinMatrix);
  return bone;
}

/**
 * A skeleton whose bones move only when `writeSkin` says so: `update` leaves them, so the renderer
 * neither multiplies every bone nor uploads the bone texture again each frame.
 */
class SkinSkeleton extends THREE.Skeleton {
  constructor(bones: THREE.Bone[]) {
    super(
      bones,
      bones.map(() => new THREE.Matrix4())
    );
    super.update();
  }

  override update(): void {}

  /** Moves each bone to its matrix of `skinMatrices` and fills the bone matrices from them, in place. */
  writeSkin(skinMatrices: readonly Transform3D[]): void {
    this.bones.forEach((bone, i) => writeBoneMatrix(bone.matrixWorld, skinMatrices[i]));
    super.update();
  }
}

function sameMatrices(a: readonly Transform3D[] | undefined, b: readonly Transform3D[] | undefined): boolean {
  return sameData(a, b);
}

/** @canonical One animated skeleton for the parts of a mesh, or null if no part binds a bone */
export function useSkinSkeleton(
  parts: readonly SurfacedPart[],
  skin: BoundSkin | undefined
): THREE.Skeleton | null {
  const isBound = skin !== undefined;
  const count = useMemo(() => (isBound ? boneCountOf(parts) : 0), [parts, isBound]);
  return useBoneSkeleton(count, skin);
}

/** @canonical An animated skeleton of the first `count` bones of a skin, or null for none */
export function useBoneSkeleton(count: number, skin: BoundSkin | undefined): THREE.Skeleton | null {
  // By value, so a re-parse that builds the same skin again does not rebuild the skeleton.
  const stableMatrices = useByValue(skin?.matrices, sameMatrices);
  const skeleton = useMemo(() => {
    if (!count || !stableMatrices) return null;
    const bones = Array.from({ length: count }, (_unused, i) => boneOf(stableMatrices[i]));
    return new SkinSkeleton(bones);
  }, [count, stableMatrices]);
  useDisposeOnRelease(skeleton);
  useAnimatedPose(skeleton, skin);
  return skeleton;
}

/**
 * Follows the poses written to the Skeleton3D of `skin`, starting on the ones already written, and
 * writes the file pose back where they are released.
 */
function useAnimatedPose(skeleton: SkinSkeleton | null, skin: BoundSkin | undefined): void {
  const poses = useAnimatedBonePoses();
  useEffect(() => {
    if (!skeleton || !skin) return;
    const follow = (pose: BoneSample | null) => skeleton.writeSkin(skin.matricesUnder(pose));
    return poses.subscribe(skin.skeletonPath, follow);
  }, [skeleton, skin, poses]);
}
