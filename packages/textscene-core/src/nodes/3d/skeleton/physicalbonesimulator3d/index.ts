import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';

const physicalBoneSimulator3DRegistration: NodeTypeRegistration = {
  typeName: 'PhysicalBoneSimulator3D',
  parser: parseSkeletonModifier3D,
};

nodeRegistry.register(physicalBoneSimulator3DRegistration);
