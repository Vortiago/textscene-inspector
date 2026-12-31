import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseSpringBoneCollisionCapsule3D } from './parser';

const springBoneCollisionCapsule3DRegistration: NodeTypeRegistration = {
  typeName: 'SpringBoneCollisionCapsule3D',
  parser: parseSpringBoneCollisionCapsule3D,
  readsRepeatedWrites: true,
};

nodeRegistry.register(springBoneCollisionCapsule3DRegistration);
