import type { RefObject } from 'react';
import type * as THREE from 'three';
import { BillboardMode } from '../../godot/rendering/materials/billboardMode';
import { useInstanceDraw } from '../visibilityRange/geometryInstance';
import type { Vec3Tuple } from '../nodeTransform';
import { useBillboard } from './useBillboard';
import { useFixedSize } from './useFixedSize';

interface OwnMaterialFlags {
  billboard: number;
  fixed_size: boolean;
}

/** A sprite without a frame still needs the pose its material would give it (sprite_3d.cpp:299). */
export function useOwnMaterialPose(
  ref: RefObject<THREE.Object3D | null>,
  flags: OwnMaterialFlags,
  authoredScale: Vec3Tuple
): void {
  const drawsOwnMaterial = useInstanceDraw().override === undefined;
  const billboard = drawsOwnMaterial ? flags.billboard : BillboardMode.BILLBOARD_DISABLED;
  const isFixedSize = drawsOwnMaterial && flags.fixed_size;
  // Fixed size first: the billboard freezes the world matrix, so a scale set after it lands a frame late.
  useFixedSize(ref, isFixedSize, authoredScale);
  useBillboard(ref, billboard);
}
