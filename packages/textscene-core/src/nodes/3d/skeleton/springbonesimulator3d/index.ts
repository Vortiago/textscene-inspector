import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';

const springBoneSimulator3DRegistration: NodeTypeRegistration = {
  typeName: 'SpringBoneSimulator3D',
  parser: parseSkeletonModifier3D,
};

nodeRegistry.register(springBoneSimulator3DRegistration);
