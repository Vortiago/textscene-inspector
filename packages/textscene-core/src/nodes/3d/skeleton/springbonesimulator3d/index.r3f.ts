import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes';
import type { TscnNode } from '../../../../parser/types';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier';
import { readPoseAtModifier } from '../shared/poseAtModifier';
import { registerSkeletonModifier } from '../shared/registerSkeletonModifier';
import type { SpringBoneCollision3DProperties } from '../springbonecollision3d/types';

const mayStandOnBone = ({ type, instance, properties }: TscnNode): boolean => {
  // The heading of an instance holds no value of the scene it instances.
  if (instance) return true;
  if (!descendsFromClass(type, 'SpringBoneCollision3D')) return false;
  const { boneName, bone } = properties as SpringBoneCollision3DProperties;
  return boneName !== '' || bone >= 0;
};

// A reader makes a glTF clip pose its bones in script each frame, so it runs only for a collider that reads.
const readSpringBoneSimulator: PoseModifierReader = (node, world) =>
  node.children.some(mayStandOnBone) ? readPoseAtModifier(node, world) : null;
readSpringBoneSimulator.readsOnly = true;

// The spring drive of the bones is a gap (ADR-0045). The seat of a collider on its bone is not.
registerSkeletonModifier('SpringBoneSimulator3D', readSpringBoneSimulator, 'pending');
