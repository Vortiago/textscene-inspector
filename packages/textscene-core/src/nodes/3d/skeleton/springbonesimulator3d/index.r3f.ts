import type { TscnNode } from '../../../../parser/types';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier';
import { readPoseAtModifier } from '../shared/poseAtModifier';
import { registerSkeletonModifier } from '../shared/registerSkeletonModifier';
import { namesBone } from '../springbonecollision3d/namesBone';

// The heading of an instance holds no value of the scene it instances.
const mayStandOnBone = (node: TscnNode): boolean => !!node.instance || namesBone(node);

// A reader makes a glTF clip pose its bones in script each frame, so it runs only where a collider may read.
const readSpringBoneSimulator: PoseModifierReader = (node, world) =>
  node.children.some(mayStandOnBone) ? readPoseAtModifier(node, world) : null;
readSpringBoneSimulator.readsOnly = true;

// The spring drive of the bones is a gap (ADR-0045). The seat of a collider on its bone is not.
registerSkeletonModifier('SpringBoneSimulator3D', readSpringBoneSimulator, 'pending');
