import { liveClassOf } from '../../../../resources/liveNode.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { parentPathOf } from '../../../../utils/nodePath.js';
import { isSkeleton3D } from '../../../3d/skeleton3d/isSkeleton3D.js';
import type { Skeleton3DProperties } from '../../../3d/skeleton3d/types.js';
import type { SkeletonModifier3DProperties } from '../../../3d/skeleton/skeletonmodifier3d/types.js';

/** The simulator a PhysicalBone3D binds to, and the skeleton that simulator modifies. */
export interface BoneSimulation {
  /** The bone's parent: a PhysicalBoneSimulator3D, or the Skeleton3D whose own simulator it reaches. */
  parent: LiveLink;
  skeleton: LiveLink;
  /** `SkeletonModifier3D::process_modification`, `skeleton_modifier_3d.cpp:119-121` */
  isActive: boolean;
}

/** Null where the bone reaches no skeleton. */
export function boneSimulationOf(tree: LiveTree, path: string): BoneSimulation | null {
  // `PhysicalBone3D::_update_simulator_path`, `physical_bone_3d.cpp:1040-1068`
  const parentPath = parentPathOf(path);
  const parent = parentPath ? tree.at(parentPath) : null;
  if (!parent) return null;
  if (isSkeleton3D(parent.step)) {
    const { animatePhysicalBones } = parent.step.node.properties as Skeleton3DProperties;
    return { parent, skeleton: parent, isActive: animatePhysicalBones };
  }
  if (liveClassOf(parent.step.node) !== 'PhysicalBoneSimulator3D') return null;
  const skeletonPath = parentPathOf(parent.path);
  const skeleton = skeletonPath ? tree.at(skeletonPath) : null;
  if (!skeleton || !isSkeleton3D(skeleton.step)) return null;
  const { active } = parent.step.node.properties as SkeletonModifier3DProperties;
  return { parent, skeleton, isActive: active };
}
